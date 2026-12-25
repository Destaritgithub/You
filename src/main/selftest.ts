/* eslint-disable no-console */
// A runtime functional self-test for the Phase 2 service layer. Invoked only
// when the app is launched with CVC_SMOKE=2 (against a throwaway database via
// CVC_DB_PATH). It is never part of normal use.

import { ipcMain } from 'electron'
import http from 'http'
import * as groups from './services/groups'
import * as students from './services/students'
import * as videos from './services/videos'
import * as assignments from './services/assignments'
import { getDatabase } from './db'
import { playerManager } from './player/playerManager'
import { browserManager } from './browser/browserManager'
import { getPlayerServerInfo } from './server/playerServer'
import { ingestStatus, finalizeStudent } from './player/tracking'
import * as reports from './services/reports'
import * as auth from './services/auth'
import { clearWatchData, clearAllData } from './services/data'
import { updateSetting, getSetting } from './services/settings'
import { CH } from '../shared/channels'
import type { PlayerStateName } from '../shared/types'

function check(label: string, condition: unknown): void {
  if (!condition) throw new Error(`SELF-TEST FAILED: ${label}`)
  console.log(`  ✓ ${label}`)
}

export async function runSelfTest(): Promise<boolean> {
  try {
    console.log('[selftest] Phase 2 service layer')

    // Groups
    const g1 = groups.createGroup({ name: 'Grade 10 A', description: 'Morning' })
    const g2 = groups.createGroup({ name: 'Grade 10 B' })
    check('created two groups', groups.listGroups().length === 2)
    let dupGroup = false
    try {
      groups.createGroup({ name: 'grade 10 a' }) // case-insensitive unique
    } catch {
      dupGroup = true
    }
    check('rejects duplicate group name', dupGroup)

    // Students
    const s1 = students.createStudent({ full_name: 'Abebe Kebede', email: 'abebe@example.com', group_id: g1.id })
    students.createStudent({ full_name: 'Sara Tesfaye', email: 'sara@example.com', group_id: g2.id })
    students.createStudent({ full_name: 'No Group', email: 'nogroup@example.com' })
    check('created three students', students.listStudents().length === 3)

    let dupEmail = false
    try {
      students.createStudent({ full_name: 'Dup', email: 'ABEBE@example.com' })
    } catch {
      dupEmail = true
    }
    check('rejects duplicate email (case-insensitive)', dupEmail)

    check('search filter works', students.listStudents({ search: 'sara' }).length === 1)
    check('group filter works', students.listStudents({ groupId: g1.id }).length === 1)
    check('no-group filter works', students.listStudents({ groupId: 'none' }).length === 1)

    students.setStudentActive(s1.id, false)
    check('deactivate works', students.listStudents({ activeOnly: true }).length === 2)
    students.setStudentActive(s1.id, true)

    students.assignStudentsToGroup([s1.id], g2.id)
    check('reassign group works', students.listStudents({ groupId: g2.id }).length === 2)

    // Videos (addVideo tolerates offline; metadata may be a fallback title)
    const v = await videos.addVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
    check('added video with correct id', v.youtube_id === 'dQw4w9WgXcQ')
    const vAgain = await videos.addVideo('https://youtu.be/dQw4w9WgXcQ')
    check('dedupes video by id', vAgain.id === v.id && videos.listVideos().length === 1)

    let badUrl = false
    try {
      await videos.resolveYouTube('https://vimeo.com/123')
    } catch {
      badUrl = true
    }
    check('rejects non-YouTube url', badUrl)

    // Assignments: assign to everyone active (3 active now)
    const res = assignments.assignVideo(v.id, { kind: 'all' })
    check('assigned to all active students', res.affected === 3)
    check('video shows assigned_count', videos.listVideos()[0].assigned_count === 3)

    const db = getDatabase()
    const activeAssignments = db
      .prepare('SELECT COUNT(*) AS c FROM assignments WHERE is_active = 1')
      .get<{ c: number }>()
    check('one active assignment per student', activeAssignments?.c === 3)

    const events = db
      .prepare("SELECT COUNT(*) AS c FROM events_log WHERE type = 'assigned'")
      .get<{ c: number }>()
    check('logged assigned events', events?.c === 3)

    // Reassign same students to a group target -> still one active each
    assignments.assignVideo(v.id, { kind: 'group', groupId: g2.id })
    const stillOne = db
      .prepare(
        'SELECT MAX(cnt) AS m FROM (SELECT COUNT(*) AS cnt FROM assignments WHERE is_active = 1 GROUP BY student_id)'
      )
      .get<{ m: number }>()
    check('no student has two active assignments after reassign', stillOne?.m === 1)

    console.log('[selftest] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[selftest] FAILED ❌')
    return false
  }
}

/**
 * Phase 4 tracking self-test. Feeds synthetic status updates straight into the
 * tracker (no real player needed) and checks the stored watch_progress,
 * watch_sessions and events_log. Deterministic.
 */
export function runTrackingSelfTest(): boolean {
  try {
    console.log('[tracking] Phase 4 watch-time tracking')
    const db = getDatabase()

    const a = students.createStudent({ full_name: 'Watcher A', email: 'wa@example.com' })
    const b = students.createStudent({ full_name: 'Watcher B', email: 'wb@example.com' })
    const YT = 'trackTEST01'
    const vid = Number(
      db
        .prepare(
          "INSERT INTO videos (title, youtube_url, youtube_id) VALUES ('T','https://youtu.be/trackTEST01','trackTEST01')"
        )
        .run().lastInsertRowid
    )

    const feed = (studentId: number, state: PlayerStateName, position: number): void =>
      ingestStatus({
        studentId,
        state,
        position,
        duration: 100,
        volume: 100,
        muted: false,
        videoId: YT,
        error: null,
        updatedAt: Date.now()
      })

    // A: contiguous 0..95 -> ~95% -> completed.
    feed(a.id, 'playing', 0)
    for (let t = 1; t <= 95; t++) feed(a.id, 'playing', t)
    feed(a.id, 'paused', 95)
    finalizeStudent(a.id)

    // B: watch 0..10, SEEK to 50, watch 50..60, pause -> 20% coverage, seek logged.
    feed(b.id, 'playing', 0)
    for (let t = 1; t <= 10; t++) feed(b.id, 'playing', t)
    feed(b.id, 'playing', 50) // big jump = seek, not counted
    for (let t = 51; t <= 60; t++) feed(b.id, 'playing', t)
    feed(b.id, 'paused', 60)
    finalizeStudent(b.id)

    const pa = db
      .prepare('SELECT * FROM watch_progress WHERE student_id = ? AND video_id = ?')
      .get<{ percent_watched: number; total_seconds_played: number; completed: number; last_position: number }>(
        a.id,
        vid
      )!
    check('A reached ~95%', Math.abs(pa.percent_watched - 95) < 2)
    check('A total played ~95s', Math.abs(pa.total_seconds_played - 95) < 2)
    check('A marked completed (>=90%)', pa.completed === 1)
    check('A last position 95', Math.round(pa.last_position) === 95)

    const pb = db
      .prepare('SELECT * FROM watch_progress WHERE student_id = ? AND video_id = ?')
      .get<{ percent_watched: number; total_seconds_played: number; completed: number }>(b.id, vid)!
    check('B coverage ~20% (seek not counted)', Math.abs(pb.percent_watched - 20) < 2)
    check('B total played ~20s', Math.abs(pb.total_seconds_played - 20) < 2)
    check('B not completed', pb.completed === 0)

    const seekCount = db
      .prepare("SELECT COUNT(*) AS c FROM events_log WHERE student_id = ? AND type = 'seek'")
      .get<{ c: number }>(b.id)
    check('B seek event logged', (seekCount?.c ?? 0) >= 1)

    const sessA = db
      .prepare('SELECT ended_at, seconds_played FROM watch_sessions WHERE student_id = ?')
      .get<{ ended_at: string | null; seconds_played: number }>(a.id)!
    check('A session finalised (ended_at set)', sessA.ended_at !== null)
    check('A session seconds ~95', Math.abs(sessA.seconds_played - 95) < 2)

    console.log('[tracking] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[tracking] FAILED ❌')
    return false
  }
}

/** Phase 5 reports/dashboard self-test. Seeds progress, then checks aggregates. */
export function runReportsSelfTest(): boolean {
  try {
    console.log('[reports] Phase 5 dashboard & reports')
    const db = getDatabase()

    const g = groups.createGroup({ name: 'Report Group' })
    const a = students.createStudent({ full_name: 'Rep A', email: 'ra@example.com', group_id: g.id })
    const b = students.createStudent({ full_name: 'Rep B', email: 'rb@example.com' })
    const YT = 'repTESTvid1'
    const vid = Number(
      db
        .prepare(
          "INSERT INTO videos (title, youtube_url, youtube_id) VALUES ('Rep Video','https://youtu.be/repTESTvid1','repTESTvid1')"
        )
        .run().lastInsertRowid
    )
    assignments.assignVideo(vid, { kind: 'all' })

    const feed = (studentId: number, state: PlayerStateName, position: number): void =>
      ingestStatus({
        studentId, state, position, duration: 100, volume: 100, muted: false,
        videoId: YT, error: null, updatedAt: Date.now()
      })

    feed(a.id, 'playing', 0)
    for (let t = 1; t <= 95; t++) feed(a.id, 'playing', t) // A completes
    feed(a.id, 'paused', 95)
    finalizeStudent(a.id)

    feed(b.id, 'playing', 0)
    for (let t = 1; t <= 40; t++) feed(b.id, 'playing', t) // B 40%
    feed(b.id, 'paused', 40)
    finalizeStudent(b.id)

    const dash = reports.getDashboard()
    check('dashboard totalStudents = 2', dash.totalStudents === 2)
    check('dashboard progressCount = 2', dash.progressCount === 2)
    check('dashboard completedCount = 1', dash.completedCount === 1)
    check('dashboard completionRate = 50%', Math.round(dash.completionRate) === 50)
    check('dashboard watched today > 0', dash.secondsToday > 0)
    check('most-watched lists the video', dash.mostWatched.some((m) => m.videoId === vid))
    check('watch time per student has 2', dash.watchTimePerStudent.length === 2)
    const grp = dash.completionPerGroup.find((x) => x.groupId === g.id)
    check('group completion 100% (A completed)', !!grp && Math.round(grp.rate) === 100)

    const all = reports.getReport()
    check('report has 2 rows', all.length === 2)
    check('report A completed', all.some((r) => r.studentId === a.id && r.completed === 1))
    check('report B not completed', all.some((r) => r.studentId === b.id && r.completed === 0))

    check('video filter returns 2', reports.getReport({ videoId: vid }).length === 2)
    check('group filter returns 1 (A)', reports.getReport({ groupId: g.id }).length === 1)

    const detail = reports.getStudentDetail(a.id)
    check('A detail has progress', detail.progress.length === 1 && detail.progress[0].completed === 1)
    check('A detail has a session', detail.sessions.length >= 1)
    check('A detail has events', detail.events.length > 0)

    console.log('[reports] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[reports] FAILED ❌')
    return false
  }
}

/** Phase 6 self-test: auth, settings validation, and clear-data operations. */
export function runExtrasSelfTest(): boolean {
  try {
    console.log('[extras] Phase 6 auth / settings / data')
    const db = getDatabase()

    // --- auth (scrypt) ---
    const h = auth.hashPassword('secret1')
    check('hash verifies correct password', auth.verifyPassword('secret1', h))
    check('hash rejects wrong password', !auth.verifyPassword('nope', h))

    check('fresh install needs setup', auth.getAuthState().needsSetup === true)
    auth.setupPassword('teacher1')
    check('after setup, no longer needs setup', auth.getAuthState().needsSetup === false)
    auth.login('teacher1') // should not throw
    let badLogin = false
    try {
      auth.login('wrong')
    } catch {
      badLogin = true
    }
    check('login rejects wrong password', badLogin)
    auth.changePassword('teacher1', 'teacher2')
    let oldFails = false
    try {
      auth.login('teacher1')
    } catch {
      oldFails = true
    }
    check('old password fails after change', oldFails)
    auth.login('teacher2')

    // --- settings validation ---
    updateSetting('default_volume', '55')
    check('valid setting stored', getSetting('default_volume') === '55')
    let badVol = false
    try {
      updateSetting('default_volume', '999')
    } catch {
      badVol = true
    }
    check('out-of-range setting rejected', badVol)
    let badKey = false
    try {
      updateSetting('admin_password_hash', 'hack')
    } catch {
      badKey = true
    }
    check('non-whitelisted setting rejected', badKey)
    let badTheme = false
    try {
      updateSetting('theme', 'blue')
    } catch {
      badTheme = true
    }
    check('invalid enum setting rejected', badTheme)

    // --- clear data ---
    const g = groups.createGroup({ name: 'Extras Group' })
    const s = students.createStudent({ full_name: 'Ext One', email: 'ext@example.com', group_id: g.id })
    const YT = 'extrasVid01'
    const vid = Number(
      db
        .prepare(
          "INSERT INTO videos (title, youtube_url, youtube_id) VALUES ('X','https://youtu.be/extrasVid01','extrasVid01')"
        )
        .run().lastInsertRowid
    )
    assignments.assignVideo(vid, { kind: 'all' })
    ingestStatus({ studentId: s.id, state: 'playing', position: 0, duration: 100, volume: 100, muted: false, videoId: YT, error: null, updatedAt: Date.now() })
    for (let t = 1; t <= 5; t++)
      ingestStatus({ studentId: s.id, state: 'playing', position: t, duration: 100, volume: 100, muted: false, videoId: YT, error: null, updatedAt: Date.now() })
    finalizeStudent(s.id)

    check('seeded watch_progress exists', db.prepare('SELECT COUNT(*) c FROM watch_progress').get<{ c: number }>()!.c > 0)

    clearWatchData()
    const afterWatch = {
      prog: db.prepare('SELECT COUNT(*) c FROM watch_progress').get<{ c: number }>()!.c,
      sess: db.prepare('SELECT COUNT(*) c FROM watch_sessions').get<{ c: number }>()!.c,
      ev: db.prepare('SELECT COUNT(*) c FROM events_log').get<{ c: number }>()!.c,
      students: db.prepare('SELECT COUNT(*) c FROM students').get<{ c: number }>()!.c,
      videos: db.prepare('SELECT COUNT(*) c FROM videos').get<{ c: number }>()!.c
    }
    check('clearWatch empties watch_progress', afterWatch.prog === 0)
    check('clearWatch empties watch_sessions', afterWatch.sess === 0)
    check('clearWatch empties events_log', afterWatch.ev === 0)
    check('clearWatch keeps students', afterWatch.students === 1)
    check('clearWatch keeps videos', afterWatch.videos === 1)

    clearAllData()
    check('clearAll empties students', db.prepare('SELECT COUNT(*) c FROM students').get<{ c: number }>()!.c === 0)
    check('clearAll empties videos', db.prepare('SELECT COUNT(*) c FROM videos').get<{ c: number }>()!.c === 0)
    check('clearAll empties groups', db.prepare('SELECT COUNT(*) c FROM groups').get<{ c: number }>()!.c === 0)
    check('clearAll keeps the admin password', (getSetting('admin_password_hash') ?? '') !== '')

    console.log('[extras] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[extras] FAILED ❌')
    return false
  }
}

/** R4: remote watch-time uses the same ranges logic and is tagged 'remote'. */
export function runRemoteTrackingSelfTest(): boolean {
  try {
    console.log('[remote-tracking] R4 remote watch-time source')
    const db = getDatabase()
    const r = students.createStudent({ full_name: 'Remote Kid', email: 'rk@example.com' })
    const l = students.createStudent({ full_name: 'Local Kid', email: 'lk@example.com' })
    const YT = 'remoteVid01'
    const vid = Number(
      db
        .prepare("INSERT INTO videos (title, youtube_url, youtube_id) VALUES ('RV','https://youtu.be/remoteVid01','remoteVid01')")
        .run().lastInsertRowid
    )
    assignments.assignVideo(vid, { kind: 'all' })

    const feed = (sid: number, state: PlayerStateName, position: number, source: 'local' | 'remote'): void =>
      ingestStatus(
        { studentId: sid, state, position, duration: 100, volume: 100, muted: false, videoId: YT, error: null, updatedAt: Date.now() },
        source
      )

    // Remote student watches 0..20 from a phone.
    feed(r.id, 'playing', 0, 'remote')
    for (let t = 1; t <= 20; t++) feed(r.id, 'playing', t, 'remote')
    feed(r.id, 'paused', 20, 'remote')
    finalizeStudent(r.id)

    // Local student watches 0..10 in a PC tab.
    feed(l.id, 'playing', 0, 'local')
    for (let t = 1; t <= 10; t++) feed(l.id, 'playing', t, 'local')
    feed(l.id, 'paused', 10, 'local')
    finalizeStudent(l.id)

    const pr = db
      .prepare('SELECT percent_watched, total_seconds_played, last_source FROM watch_progress WHERE student_id = ?')
      .get<{ percent_watched: number; total_seconds_played: number; last_source: string }>(r.id)!
    check('remote: ~20% via same ranges logic', Math.abs(pr.percent_watched - 20) < 2)
    check('remote: total ~20s', Math.abs(pr.total_seconds_played - 20) < 2)
    check('remote: last_source = remote', pr.last_source === 'remote')

    const sr = db
      .prepare("SELECT source, seconds_played FROM watch_sessions WHERE student_id = ?")
      .get<{ source: string; seconds_played: number }>(r.id)!
    check('remote: session tagged remote', sr.source === 'remote')

    const pl = db
      .prepare('SELECT last_source FROM watch_progress WHERE student_id = ?')
      .get<{ last_source: string }>(l.id)!
    check('local: last_source = local', pl.last_source === 'local')
    const sl = db
      .prepare('SELECT source FROM watch_sessions WHERE student_id = ?')
      .get<{ source: string }>(l.id)!
    check('local: session tagged local', sl.source === 'local')

    console.log('[remote-tracking] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[remote-tracking] FAILED ❌')
    return false
  }
}

/**
 * Lab-browser mode self-test (CVC_SMOKE=8). Exercises the real HTTP + SSE
 * channel the student's Chrome talks to: token auth, init, a pushed command
 * over SSE, and a status heartbeat that lands in watch_progress tagged
 * 'browser'. No real Chrome needed — we act as the browser page over loopback.
 */
export async function runBrowserSmoke(): Promise<boolean> {
  try {
    console.log('[browser-smoke] lab-browser HTTP/SSE channel')
    const info = getPlayerServerInfo()
    if (!info) throw new Error('player server not started')
    const origin = info.origin
    const token = browserManager.getToken()
    check('server issued a token', token.length > 0)

    const db = getDatabase()
    const s = students.createStudent({ full_name: 'Lab Kid', email: 'lab@example.com' })
    const YT = 'labTESTvid1'
    const vid = Number(
      db
        .prepare(
          "INSERT INTO videos (title, youtube_url, youtube_id) VALUES ('Lab','https://youtu.be/labTESTvid1','labTESTvid1')"
        )
        .run().lastInsertRowid
    )
    assignments.assignVideo(vid, { kind: 'students', studentIds: [s.id] })

    // GET init with the token -> the assigned video comes back.
    const init = await httpJson(`${origin}/api/b/init?sid=${s.id}&token=${token}`)
    check('init returns the assigned video', init.status === 200 && init.json?.videoId === YT)
    check('init carries low-quality flag', typeof init.json?.lowQuality === 'boolean')

    // GET init WITHOUT the token -> rejected.
    const noTok = await httpJson(`${origin}/api/b/init?sid=${s.id}`)
    check('init without token is forbidden', noTok.status === 403)

    // browser.html is served.
    const page = await httpText(`${origin}/browser.html`)
    check('browser.html is served', page.status === 200 && page.body.includes('/api/b/init'))

    // Open the SSE command stream, then push a command and see it arrive.
    const sse = openSse(`${origin}/api/b/commands?sid=${s.id}&token=${token}`)
    await waitForAsync(() => browserManagerHasSession(s.id), 3000)
    check('SSE stream registered a session', browserManagerHasSession(s.id))

    browserManager.command(s.id, { type: 'play' })
    const got = await sse.waitForData(3000)
    check('command pushed over SSE', got.includes('"type":"play"'))

    // Post a few status heartbeats as the playing page would.
    for (let t = 0; t <= 5; t++) {
      await httpPost(`${origin}/api/b/status?sid=${s.id}&token=${token}`, {
        state: 'playing', position: t, duration: 100, volume: 100, muted: false, videoId: YT
      })
    }
    // Closing the stream finalises the session (persists progress).
    sse.close()
    await waitForAsync(() => !browserManagerHasSession(s.id), 3000)

    const prog = db
      .prepare('SELECT total_seconds_played, last_source FROM watch_progress WHERE student_id = ? AND video_id = ?')
      .get<{ total_seconds_played: number; last_source: string }>(s.id, vid)
    check('browser watch time recorded', !!prog && prog.total_seconds_played >= 4)
    check('watch source tagged browser', prog?.last_source === 'browser')

    const sess = db
      .prepare('SELECT source FROM watch_sessions WHERE student_id = ?')
      .get<{ source: string }>(s.id)
    check('session tagged browser', sess?.source === 'browser')

    // --- playlist assignment: init exposes playlistId; a video that comes up
    //     during the playlist is auto-added and tracked. ---
    const p2 = students.createStudent({ full_name: 'Playlist Kid', email: 'pl@example.com' })
    const PL = 'PLselftestPlaylist01'
    const plRow = Number(
      db
        .prepare(
          "INSERT INTO videos (title, youtube_url, youtube_id, kind, playlist_id) VALUES ('Lab PL','https://www.youtube.com/playlist?list=PLselftestPlaylist01','PLselftestPlaylist01','playlist','PLselftestPlaylist01')"
        )
        .run().lastInsertRowid
    )
    assignments.assignVideo(plRow, { kind: 'students', studentIds: [p2.id] })

    const plInit = await httpJson(`${origin}/api/b/init?sid=${p2.id}&token=${token}`)
    check('playlist init exposes playlistId', plInit.json?.playlistId === PL)
    check('playlist init has null videoId', plInit.json?.videoId === null)

    const sse2 = openSse(`${origin}/api/b/commands?sid=${p2.id}&token=${token}`)
    await waitForAsync(() => browserManagerHasSession(p2.id), 3000)
    const PLAYED = 'plVID123456' // 11 chars, NOT in the library yet
    for (let t = 0; t <= 5; t++) {
      await httpPost(`${origin}/api/b/status?sid=${p2.id}&token=${token}`, {
        state: 'playing', position: t, duration: 100, volume: 100, muted: false, videoId: PLAYED
      })
    }
    sse2.close()
    await waitForAsync(() => !browserManagerHasSession(p2.id), 3000)

    const autoVid = db
      .prepare('SELECT id FROM videos WHERE youtube_id = ?')
      .get<{ id: number }>(PLAYED)
    check('playlist video auto-added to library', !!autoVid)
    const plProg = db
      .prepare('SELECT last_source, total_seconds_played FROM watch_progress WHERE student_id = ? AND video_id = ?')
      .get<{ last_source: string; total_seconds_played: number }>(p2.id, autoVid!.id)
    check('playlist video watch time tracked', !!plProg && plProg.total_seconds_played >= 4)
    check('playlist watch source tagged browser', plProg?.last_source === 'browser')

    console.log('[browser-smoke] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[browser-smoke] FAILED ❌')
    return false
  }
}

// --- tiny loopback HTTP helpers for the browser smoke test ---
function httpText(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      })
      .on('error', reject)
  })
}
async function httpJson(url: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const r = await httpText(url)
  let json: Record<string, unknown> | null = null
  try {
    json = JSON.parse(r.body)
  } catch {
    json = null
  }
  return { status: r.status, json }
}
function httpPost(url: string, data: unknown): Promise<number> {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(data)
    const u = new URL(url)
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } },
      (res) => {
        res.on('data', () => {})
        res.on('end', () => resolve(res.statusCode ?? 0))
      }
    )
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}
function openSse(url: string): { waitForData: (ms: number) => Promise<string>; close: () => void } {
  let buffer = ''
  const u = new URL(url)
  const req = http.get({ hostname: u.hostname, port: u.port, path: u.pathname + u.search })
  req.on('response', (res) => res.on('data', (c) => (buffer += c.toString())))
  return {
    waitForData: (ms) =>
      new Promise((resolve) => {
        const t0 = Date.now()
        const iv = setInterval(() => {
          if (buffer.includes('data:') || Date.now() - t0 > ms) {
            clearInterval(iv)
            resolve(buffer)
          }
        }, 100)
      }),
    close: () => req.destroy()
  }
}
function browserManagerHasSession(studentId: number): boolean {
  return browserManager.getState().students.some((s) => s.studentId === studentId && s.online)
}
function waitForAsync(cond: () => boolean, timeoutMs: number): Promise<boolean> {
  return waitFor(cond, timeoutMs)
}

function waitFor(cond: () => boolean, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const iv = setInterval(() => {
      if (cond() || Date.now() - t0 > timeoutMs) {
        clearInterval(iv)
        resolve(cond())
      }
    }, 200)
  })
}

/**
 * Phase 3 integration smoke: opens the real player window with two isolated
 * student views and verifies that status flows all the way back through the
 * IPC bridge (page -> preload -> main). Deterministic: the "loading" status is
 * posted as soon as getInit resolves, so it does not depend on YouTube/network.
 */
export async function runPlayerSmoke(): Promise<boolean> {
  try {
    console.log('[player-smoke] seeding + opening player window')

    // Seed two active students and an assigned video (insert the video row
    // directly to avoid a network call to oEmbed).
    const s1 = students.createStudent({ full_name: 'Player One', email: 'p1@example.com' })
    students.createStudent({ full_name: 'Player Two', email: 'p2@example.com' })
    const db = getDatabase()
    const vid = Number(
      db
        .prepare(
          "INSERT INTO videos (title, youtube_url, youtube_id, thumbnail_url) VALUES ('Test','https://youtu.be/dQw4w9WgXcQ','dQw4w9WgXcQ','https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')"
        )
        .run().lastInsertRowid
    )
    assignments.assignVideo(vid, { kind: 'all' })

    // Count status messages per sender (full round-trip proof).
    const senders = new Set<number>()
    ipcMain.on(CH.PLAYER_STATUS, (event) => senders.add(event.sender.id))

    playerManager.openWindow()

    const gotBoth = await waitFor(() => senders.size >= 2, 12000)
    check('both student views reported status over the bridge', gotBoth)

    const state = playerManager.getState()
    check('window reports open', state.open === true)
    check('two student views created', state.students.length === 2)
    check(
      'views carry the assigned video id',
      state.students.every((s) => s.videoId === 'dQw4w9WgXcQ')
    )

    // Exercise view-mode + routing without throwing.
    playerManager.setViewMode('grid')
    check('switched to grid mode', playerManager.getState().viewMode === 'grid')
    playerManager.setActiveStudent(s1.id)
    playerManager.setAudioFocus(s1.id)
    check('audio focus set', playerManager.getState().audioFocusStudentId === s1.id)
    playerManager.command(s1.id, { type: 'play' }) // must not throw

    playerManager.closeWindow()
    await waitFor(() => playerManager.getState().open === false, 3000)
    check('window closed cleanly', playerManager.getState().open === false)

    console.log('[player-smoke] ALL CHECKS PASSED ✅')
    return true
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    console.error('[player-smoke] FAILED ❌')
    return false
  }
}
