import { spawn } from 'child_process'
import { randomBytes } from 'crypto'
import type { BrowserWindow } from 'electron'
import type { Request, Response } from 'express'
import { getDatabase } from '../db'
import { assignVideo } from '../services/assignments'
import { getBoolSetting, getIntSetting, getSetting, setSetting } from '../services/settings'
import { ingestStatus, finalizeStudent, getResumeSeconds } from '../player/tracking'
import { logger } from '../logger'
import { findChromePath, resolveProfileDir, profileLabel, readProfileMap } from './chrome'
import type {
  BrowserInit,
  BrowserSessionView,
  LabBrowserState,
  PlayerCommand,
  PlayerStateName,
  PlayerStatus
} from '../../shared/types'

interface Session {
  studentId: number
  res: Response // the open SSE response we push commands through
  status: PlayerStatus
  lastSeen: number
}

const OFFLINE_AFTER_MS = 30_000

/**
 * Lab-browser mode: the admin opens each student's assigned video in that
 * student's own Chrome profile on one shared PC. The page (browser.html) talks
 * back to this manager over the local player server, so playback control and
 * watch-time tracking keep working exactly like the embedded player.
 */
class BrowserManager {
  private adminWindow: BrowserWindow | null = null
  private origin = ''
  private token = ''
  private sessions = new Map<number, Session>()
  private sweepTimer: NodeJS.Timeout | null = null

  init(opts: { adminWindow: BrowserWindow; origin: string }): void {
    this.adminWindow = opts.adminWindow
    this.origin = opts.origin
    this.token = randomBytes(24).toString('hex')
    if (!this.sweepTimer) {
      this.sweepTimer = setInterval(() => this.sweepOffline(), 5000)
      this.sweepTimer.unref?.()
    }
  }

  /** The per-run secret the browser pages must present on every request. */
  checkToken(t: unknown): boolean {
    return typeof t === 'string' && t.length > 0 && t === this.token
  }

  /** Exposed for the self-test only (CVC_SMOKE=8). */
  getToken(): string {
    return this.token
  }

  /** How "Open in Chrome" behaves: our managed player, or the real YouTube page. */
  private openMode(): 'managed' | 'youtube' {
    return getSetting('browser_open_mode') === 'youtube' ? 'youtube' : 'managed'
  }

  // --- launching Chrome --------------------------------------------------

  launch(studentId: number): void {
    const db = getDatabase()
    const s = db
      .prepare('SELECT full_name, email, is_active FROM students WHERE id = ?')
      .get<{ full_name: string; email: string; is_active: number }>(studentId)
    if (!s) throw new Error('Student not found')

    const chrome = findChromePath()
    if (!chrome) {
      throw new Error(
        'Google Chrome was not found on this PC. Install Chrome, or set its path in Settings → Lab browsers.'
      )
    }

    const profileDir = resolveProfileDir(s.email)
    if (!profileDir) {
      throw new Error(
        `No Chrome profile is mapped to ${s.email}. Map it in Settings → Lab browsers first.`
      )
    }

    // Two open modes (Settings → Lab browsers):
    //  - 'managed'  : our player page, which keeps admin control + watch tracking
    //  - 'youtube'  : the real YouTube page (their Google account), NO control/tracking
    const mode = this.openMode()
    let url: string
    if (mode === 'youtube') {
      const a = db
        .prepare(
          `SELECT v.youtube_id, v.kind, v.playlist_id FROM assignments a
             JOIN videos v ON v.id = a.video_id
            WHERE a.student_id = ? AND a.is_active = 1`
        )
        .get<{ youtube_id: string; kind: string; playlist_id: string | null }>(studentId)
      if (!a?.youtube_id) {
        throw new Error(`No video is assigned to ${s.email}. Assign a video first.`)
      }
      url =
        a.kind === 'playlist'
          ? `https://www.youtube.com/playlist?list=${a.playlist_id ?? a.youtube_id}`
          : `https://www.youtube.com/watch?v=${a.youtube_id}`
    } else {
      url = `${this.origin}/browser.html?sid=${studentId}&token=${this.token}`
    }
    const args = [`--profile-directory=${profileDir}`, '--new-window', url]
    try {
      const child = spawn(chrome, args, { detached: true, stdio: 'ignore' })
      child.on('error', (e) => logger.warn(`[browser] chrome spawn error: ${e.message}`))
      child.unref()
      logger.info(`[browser] launched Chrome (${profileDir}) for ${s.email}`)
    } catch (e) {
      throw new Error(`Could not start Chrome: ${(e as Error).message}`)
    }
    this.broadcast()
  }

  /** Launch a Chrome window for every active student that has a profile mapped. */
  launchActive(): { launched: number; skipped: number } {
    const rows = getDatabase()
      .prepare('SELECT id, email FROM students WHERE is_active = 1')
      .all<{ id: number; email: string }>()
    let launched = 0
    let skipped = 0
    for (const r of rows) {
      try {
        this.launch(r.id)
        launched++
      } catch {
        skipped++
      }
    }
    return { launched, skipped }
  }

  // --- HTTP endpoints (wired from playerServer) --------------------------

  /** GET /api/b/init — the page asks who it is and what to play. */
  buildInit(studentId: number): BrowserInit {
    const db = getDatabase()
    const s = db
      .prepare('SELECT full_name, email FROM students WHERE id = ?')
      .get<{ full_name: string; email: string }>(studentId)
    const a = db
      .prepare(
        `SELECT v.youtube_id, v.kind, v.playlist_id FROM assignments a
           JOIN videos v ON v.id = a.video_id
          WHERE a.student_id = ? AND a.is_active = 1`
      )
      .get<{ youtube_id: string; kind: string; playlist_id: string | null }>(studentId)
    const volume = Math.max(0, Math.min(100, getIntSetting('default_volume', 100)))
    const isPlaylist = a?.kind === 'playlist'
    const videoId = isPlaylist ? null : (a?.youtube_id ?? null)
    const resumeSeconds = videoId ? getResumeSeconds(studentId, videoId) : 0

    return {
      studentId,
      studentName: s?.full_name ?? 'Student',
      email: s?.email ?? '',
      videoId,
      playlistId: isPlaylist ? (a?.playlist_id ?? a?.youtube_id ?? null) : null,
      volume,
      muted: false,
      resumeSeconds,
      lowQuality: getBoolSetting('browser_low_quality', true),
      heartbeatSeconds: Math.max(1, getIntSetting('heartbeat_interval_seconds', 10))
    }
  }

  /** GET /api/b/commands — Server-Sent Events stream the admin pushes into. */
  openStream(studentId: number, _req: Request, res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    })
    res.write(': connected\n\n')

    // Replace any previous stream for this student.
    const prev = this.sessions.get(studentId)
    if (prev && prev.res !== res) {
      try {
        prev.res.end()
      } catch {
        /* ignore */
      }
    }

    this.sessions.set(studentId, {
      studentId,
      res,
      lastSeen: Date.now(),
      status: this.blankStatus(studentId)
    })
    this.broadcast()

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n')
      } catch {
        /* ignore */
      }
    }, 15_000)
    keepAlive.unref?.()

    const close = (): void => {
      clearInterval(keepAlive)
      const cur = this.sessions.get(studentId)
      if (cur && cur.res === res) {
        this.sessions.delete(studentId)
        finalizeStudent(studentId) // persist whatever was watched
        this.broadcast()
      }
    }
    res.on('close', close)
    res.on('error', close)
  }

  /** POST /api/b/status — a heartbeat from the page; feed the tracker. */
  ingest(studentId: number, partial: Record<string, unknown>): void {
    const session = this.sessions.get(studentId)
    const status: PlayerStatus = {
      studentId,
      state: (typeof partial.state === 'string' ? partial.state : 'loading') as PlayerStateName,
      position: typeof partial.position === 'number' ? partial.position : 0,
      duration: typeof partial.duration === 'number' ? partial.duration : 0,
      volume: typeof partial.volume === 'number' ? partial.volume : 100,
      muted: !!partial.muted,
      videoId: typeof partial.videoId === 'string' ? partial.videoId : null,
      error: null,
      updatedAt: Date.now()
    }

    ingestStatus(status, 'browser')

    if (session) {
      session.status = status
      session.lastSeen = Date.now()
    }
    this.broadcast()
  }

  // --- commands ----------------------------------------------------------

  private push(studentId: number, command: PlayerCommand): void {
    const session = this.sessions.get(studentId)
    if (!session) return
    try {
      session.res.write(`data: ${JSON.stringify(command)}\n\n`)
    } catch {
      /* stream broke — the close handler will clean it up */
    }
  }

  command(studentId: number, command: PlayerCommand): void {
    this.push(studentId, command)
  }

  commandAll(command: PlayerCommand): void {
    for (const id of this.sessions.keys()) this.push(id, command)
  }

  commandGroup(groupId: number, command: PlayerCommand): void {
    const ids = getDatabase()
      .prepare('SELECT id FROM students WHERE is_active = 1 AND group_id = ?')
      .all<{ id: number }>(groupId)
      .map((r) => r.id)
    for (const id of ids) this.push(id, command)
  }

  changeVideo(studentId: number, videoDbId: number): void {
    const video = getDatabase()
      .prepare('SELECT youtube_id, kind, playlist_id FROM videos WHERE id = ?')
      .get<{ youtube_id: string; kind: string; playlist_id: string | null }>(videoDbId)
    if (!video) throw new Error('Video not found')
    finalizeStudent(studentId)
    assignVideo(videoDbId, { kind: 'students', studentIds: [studentId] })
    if (video.kind === 'playlist') {
      this.push(studentId, {
        type: 'loadPlaylist',
        playlistId: video.playlist_id ?? video.youtube_id,
        autoplay: false
      })
    } else {
      this.push(studentId, { type: 'loadVideo', videoId: video.youtube_id, autoplay: false })
    }
  }

  // --- profile mapping ---------------------------------------------------

  setProfile(email: string, profileDir: string | null): void {
    const key = email.trim().toLowerCase()
    if (!key) throw new Error('Missing student email')
    const map = readProfileMap()
    if (profileDir) map[key] = profileDir
    else delete map[key]
    setSetting('browser_profile_map', JSON.stringify(map))
    this.broadcast()
  }

  // --- state for the admin UI --------------------------------------------

  getState(): LabBrowserState {
    const rows = getDatabase()
      .prepare(
        `SELECT s.id, s.full_name, s.email,
                (SELECT v.youtube_id FROM assignments a JOIN videos v ON v.id = a.video_id
                  WHERE a.student_id = s.id AND a.is_active = 1) AS youtube_id
           FROM students s
          WHERE s.is_active = 1
          ORDER BY s.full_name COLLATE NOCASE`
      )
      .all<{ id: number; full_name: string; email: string; youtube_id: string | null }>()

    const students: BrowserSessionView[] = rows.map((r) => {
      const session = this.sessions.get(r.id)
      const dir = resolveProfileDir(r.email)
      return {
        studentId: r.id,
        name: r.full_name,
        email: r.email,
        profileDir: dir,
        profileLabel: profileLabel(dir),
        online: !!session,
        state: session?.status.state ?? 'loading',
        position: session?.status.position ?? 0,
        duration: session?.status.duration ?? 0,
        videoId: session?.status.videoId ?? r.youtube_id
      }
    })

    return {
      chromeFound: findChromePath() !== null,
      lowQuality: getBoolSetting('browser_low_quality', true),
      openMode: this.openMode(),
      students
    }
  }

  private blankStatus(studentId: number): PlayerStatus {
    return {
      studentId,
      state: 'loading',
      position: 0,
      duration: 0,
      volume: 100,
      muted: false,
      videoId: null,
      error: null,
      updatedAt: Date.now()
    }
  }

  private sweepOffline(): void {
    const now = Date.now()
    let changed = false
    for (const [id, session] of this.sessions) {
      if (now - session.lastSeen > OFFLINE_AFTER_MS) {
        try {
          session.res.end()
        } catch {
          /* ignore */
        }
        this.sessions.delete(id)
        finalizeStudent(id)
        changed = true
      }
    }
    if (changed) this.broadcast()
  }

  private broadcast(): void {
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.webContents.send('browser:state', this.getState())
    }
  }
}

export const browserManager = new BrowserManager()
