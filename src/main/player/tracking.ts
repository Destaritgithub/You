import { getDatabase } from '../db'
import { getIntSetting, getBoolSetting } from '../services/settings'
import { ensureVideoDbId } from '../services/videos'
import {
  addInterval,
  parseRanges,
  serializeRanges,
  percentWatched,
  type Range
} from '../../shared/ranges'
import type { PlayerStatus, PlayerStateName, PlayerEventType } from '../../shared/types'

export type WatchSource = 'local' | 'remote' | 'browser'

interface TrackState {
  studentId: number
  youtubeId: string
  source: WatchSource
  videoDbId: number
  sessionId: number
  ranges: Range[] // cumulative union (seeded from stored progress)
  baseTotal: number // total_seconds_played already stored before this session
  sessionTotal: number // seconds actually played during this session
  duration: number
  lastPos: number
  wasPlaying: boolean
  lastSampleAt: number // wall-clock ms of last playing sample
  lastSamplePos: number
  prevState: PlayerStateName | null
  lastPersistAt: number
}

const states = new Map<string, TrackState>()
const keyOf = (studentId: number, youtubeId: string, source: WatchSource): string =>
  `${studentId}:${youtubeId}:${source}`

function heartbeatMs(): number {
  return Math.max(1000, getIntSetting('heartbeat_interval_seconds', 10) * 1000)
}

function videoDbIdFor(youtubeId: string): number | null {
  const row = getDatabase()
    .prepare('SELECT id FROM videos WHERE youtube_id = ?')
    .get<{ id: number }>(youtubeId)
  return row?.id ?? null
}

const EVENT_FOR_STATE: Partial<Record<PlayerStateName, PlayerEventType>> = {
  playing: 'play',
  paused: 'pause',
  ended: 'ended',
  buffering: 'buffering',
  error: 'error'
}

function logEvent(
  studentId: number,
  videoDbId: number | null,
  type: PlayerEventType,
  position: number
): void {
  getDatabase()
    .prepare('INSERT INTO events_log (student_id, video_id, type, position) VALUES (?, ?, ?, ?)')
    .run(studentId, videoDbId, type, Math.round(position * 100) / 100)
}

function openState(
  studentId: number,
  youtubeId: string,
  videoDbId: number,
  source: WatchSource,
  status: PlayerStatus
): TrackState {
  const db = getDatabase()
  const existing = db
    .prepare(
      'SELECT watched_ranges, total_seconds_played FROM watch_progress WHERE student_id = ? AND video_id = ?'
    )
    .get<{ watched_ranges: string; total_seconds_played: number }>(studentId, videoDbId)

  const sessionId = Number(
    db
      .prepare(
        'INSERT INTO watch_sessions (student_id, video_id, seconds_played, source) VALUES (?, ?, 0, ?)'
      )
      .run(studentId, videoDbId, source).lastInsertRowid
  )

  const st: TrackState = {
    studentId,
    youtubeId,
    source,
    videoDbId,
    sessionId,
    ranges: existing ? parseRanges(existing.watched_ranges) : [],
    baseTotal: existing?.total_seconds_played ?? 0,
    sessionTotal: 0,
    duration: status.duration || 0,
    lastPos: status.position || 0,
    wasPlaying: false,
    lastSampleAt: 0,
    lastSamplePos: status.position || 0,
    prevState: null,
    lastPersistAt: Date.now()
  }
  states.set(keyOf(studentId, youtubeId, source), st)
  return st
}

function persist(st: TrackState): void {
  const db = getDatabase()
  const pct = percentWatched(st.ranges, st.duration)
  const threshold = getIntSetting('completion_threshold_percent', 90)
  const completed = st.duration > 0 && pct >= threshold ? 1 : 0
  const total = st.baseTotal + st.sessionTotal

  db.prepare(
    `INSERT INTO watch_progress
       (student_id, video_id, watched_ranges, percent_watched, total_seconds_played, last_position, completed, last_source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(student_id, video_id) DO UPDATE SET
       watched_ranges = excluded.watched_ranges,
       percent_watched = excluded.percent_watched,
       total_seconds_played = excluded.total_seconds_played,
       last_position = excluded.last_position,
       completed = excluded.completed,
       last_source = excluded.last_source,
       updated_at = excluded.updated_at`
  ).run(
    st.studentId,
    st.videoDbId,
    serializeRanges(st.ranges),
    Math.round(pct * 100) / 100,
    Math.round(total * 100) / 100,
    Math.round(st.lastPos * 100) / 100,
    completed,
    st.source
  )

  db.prepare('UPDATE watch_sessions SET seconds_played = ? WHERE id = ?').run(
    Math.round(st.sessionTotal * 100) / 100,
    st.sessionId
  )

  st.lastPersistAt = Date.now()
}

function finalize(st: TrackState): void {
  persist(st)
  getDatabase()
    .prepare("UPDATE watch_sessions SET ended_at = datetime('now') WHERE id = ?")
    .run(st.sessionId)
  states.delete(keyOf(st.studentId, st.youtubeId, st.source))
}

/**
 * Feed a live status into the tracker. Counts only real forward playback while
 * the state is "playing"; pauses, buffering and seeks never inflate the totals.
 */
export function ingestStatus(status: PlayerStatus, source: WatchSource = 'local'): void {
  // No video loaded -> close any open sessions for this student.
  if (!status.videoId) {
    finalizeStudent(status.studentId)
    return
  }

  // Create a library row on the fly if needed (e.g. a video reached while a
  // playlist plays) so its watch time still lands in Reports.
  const videoDbId = ensureVideoDbId(status.videoId)
  if (videoDbId == null) return // not a valid video id — skip

  const key = keyOf(status.studentId, status.videoId, source)
  let st = states.get(key)
  if (!st) st = openState(status.studentId, status.videoId, videoDbId, source, status)

  if (status.duration > 0) st.duration = status.duration

  // Log state-change events.
  if (status.state !== st.prevState) {
    const evt = EVENT_FOR_STATE[status.state]
    if (evt) logEvent(st.studentId, st.videoDbId, evt, status.position)
    st.prevState = status.state
  }

  const now = Date.now()
  if (status.state === 'playing') {
    if (st.wasPlaying && st.lastSampleAt > 0) {
      const dtSec = (now - st.lastSampleAt) / 1000
      const dpos = status.position - st.lastSamplePos
      const maxForward = dtSec * 1.5 + 1.5 // tolerate jitter / missed ticks
      if (dpos > 0 && dpos <= maxForward) {
        // Normal playback: this slice was genuinely watched.
        st.ranges = addInterval(st.ranges, st.lastSamplePos, status.position)
        st.sessionTotal += dpos
      } else if (dpos !== 0) {
        // A jump (seek forward/back or a replay) — don't fill the gap.
        logEvent(st.studentId, st.videoDbId, 'seek', status.position)
      }
    }
    st.lastSampleAt = now
    st.lastSamplePos = status.position
    st.wasPlaying = true
  } else {
    // Not playing: stop the clock so pause/buffer time isn't counted.
    st.wasPlaying = false
  }

  st.lastPos = status.position

  if (now - st.lastPersistAt >= heartbeatMs()) persist(st)
}

/** Finalise (persist + close) every open session for one student. */
export function finalizeStudent(studentId: number): void {
  for (const st of [...states.values()]) {
    if (st.studentId === studentId) finalize(st)
  }
}

/** Finalise every open session (window close / app quit). */
export function finalizeAll(): void {
  for (const st of [...states.values()]) finalize(st)
}

/**
 * If the "resume from last position" setting is on, the number of seconds to
 * start a student's assigned video at (0 = start from the beginning).
 */
export function getResumeSeconds(studentId: number, youtubeId: string): number {
  if (!getBoolSetting('resume_from_last_position', false)) return 0
  const videoDbId = videoDbIdFor(youtubeId)
  if (videoDbId == null) return 0
  const row = getDatabase()
    .prepare(
      'SELECT last_position, completed FROM watch_progress WHERE student_id = ? AND video_id = ?'
    )
    .get<{ last_position: number; completed: number }>(studentId, videoDbId)
  if (!row || row.completed) return 0
  return row.last_position > 1 ? row.last_position : 0
}
