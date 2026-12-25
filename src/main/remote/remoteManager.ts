import type { BrowserWindow } from 'electron'
import { io, type Socket } from 'socket.io-client'
import { getDatabase } from '../db'
import { getSetting, getBoolSetting } from '../services/settings'
import { assignVideo } from '../services/assignments'
import * as students from '../services/students'
import { ingestStatus } from '../player/tracking'
import { logger } from '../logger'
import type {
  PlayerCommand,
  PlayerStateName,
  RemoteCommandTarget,
  RemoteConnectionState,
  RemoteStudentView
} from '../../shared/types'

// Remote states the server reports -> the PlayerStateName the tracker expects.
function mapState(state: string): PlayerStateName {
  switch (state) {
    case 'playing':
    case 'paused':
    case 'buffering':
    case 'ended':
    case 'cued':
    case 'loading':
    case 'error':
      return state
    case 'joined':
      return 'cued'
    default:
      return 'cued'
  }
}

class RemoteManager {
  private socket: Socket | null = null
  private adminWindow: BrowserWindow | null = null
  private connected = false
  private error: string | null = null
  private serverUrl = ''
  private students: RemoteStudentView[] = []
  private emailToId = new Map<string, number>()
  private syncTimer: NodeJS.Timeout | null = null

  setAdminWindow(win: BrowserWindow): void {
    this.adminWindow = win
  }

  getState(): RemoteConnectionState {
    return {
      enabled: getBoolSetting('remote_enabled', false),
      connected: this.connected,
      serverUrl: this.serverUrl || (getSetting('remote_server_url') ?? ''),
      error: this.error,
      students: this.students
    }
  }

  private forward(): void {
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.webContents.send('remote:state', this.getState())
    }
  }

  /** Connect to the relay server with the admin token from settings. */
  async connect(): Promise<RemoteConnectionState> {
    const url = (getSetting('remote_server_url') ?? '').trim().replace(/\/+$/, '')
    const token = getSetting('remote_admin_token') ?? ''
    if (!url) throw new Error('Set the server URL in Settings first')
    if (!token) throw new Error('Set the admin token in Settings first')

    this.disconnect() // drop any existing connection
    this.serverUrl = url
    this.error = null

    // Exchange the shared admin token for an admin JWT.
    let adminJwt: string
    try {
      const res = await fetch(`${url}/api/admin/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token })
      })
      if (!res.ok) throw new Error(`Login failed (${res.status})`)
      adminJwt = (await res.json()).token
    } catch (e) {
      this.error = `Could not reach the server: ${(e as Error).message}`
      this.forward()
      throw new Error(this.error)
    }

    const socket = io(url, {
      auth: { role: 'admin', token: adminJwt },
      transports: ['websocket', 'polling'],
      reconnection: true
    })
    this.socket = socket

    socket.on('connect', () => {
      this.connected = true
      this.error = null
      logger.info('[remote] connected to ' + url)
      this.syncRoster().catch((e) => logger.warn('[remote] roster sync failed: ' + e.message))
      this.forward()
    })
    socket.on('disconnect', () => {
      this.connected = false
      this.forward()
    })
    socket.on('connect_error', (e: Error) => {
      this.connected = false
      this.error = e.message
      this.forward()
    })
    socket.on('state', (msg: { students: RemoteStudentView[] }) => {
      this.students = Array.isArray(msg?.students) ? msg.students : []
      // Self-registered students (signed up on their phone) aren't in the local
      // DB yet — import them so the admin can assign videos and track them.
      this.importNewStudents(this.students)
      this.forward()
    })
    // One event per student heartbeat — feed the shared watch-time tracker.
    socket.on('student:status', (msg: RemoteStatusMsg) => this.ingestRemote(msg))

    return this.getState()
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners()
      this.socket.close()
      this.socket = null
    }
    this.connected = false
    this.forward()
  }

  /** Push the current active roster + assignments to the server. */
  async syncRoster(): Promise<{ count: number }> {
    const url = this.serverUrl || (getSetting('remote_server_url') ?? '')
    const token = getSetting('remote_admin_token') ?? ''
    if (!url || !token) throw new Error('Remote not configured')

    const rows = getDatabase()
      .prepare(
        `SELECT s.id, s.full_name, s.email, s.group_id, g.name AS group_name,
                (SELECT v.youtube_id FROM assignments a JOIN videos v ON v.id = a.video_id
                  WHERE a.student_id = s.id AND a.is_active = 1 AND v.kind = 'video') AS youtube_id
           FROM students s LEFT JOIN groups g ON g.id = s.group_id
          WHERE s.is_active = 1`
      )
      .all<{
        id: number
        full_name: string
        email: string
        group_id: number | null
        group_name: string | null
        youtube_id: string | null
      }>()

    this.emailToId = new Map(rows.map((r) => [r.email.toLowerCase(), r.id]))
    const students = rows.map((r) => ({
      email: r.email,
      name: r.full_name,
      groupId: r.group_id,
      groupName: r.group_name,
      videoId: r.youtube_id ?? null
    }))

    // Need a fresh admin JWT for REST (reuse login).
    const login = await fetch(`${url}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token })
    })
    if (!login.ok) throw new Error(`Login failed (${login.status})`)
    const adminJwt = (await login.json()).token

    const res = await fetch(`${url}/api/admin/roster`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminJwt}` },
      body: JSON.stringify({ students })
    })
    if (!res.ok) throw new Error(`Roster sync failed (${res.status})`)
    return { count: students.length }
  }

  command(target: RemoteCommandTarget, command: PlayerCommand): void {
    if (!this.socket || !this.connected) throw new Error('Not connected to the remote server')
    this.socket.emit('admin:command', { target, command })
  }

  /** Change a remote student's video: update the local assignment, re-sync, load it. */
  async changeVideo(email: string, videoDbId: number): Promise<void> {
    const v = getDatabase()
      .prepare('SELECT youtube_id, kind FROM videos WHERE id = ?')
      .get<{ youtube_id: string; kind: string }>(videoDbId)
    if (!v) throw new Error('Video not found')
    if (v.kind === 'playlist') {
      throw new Error('Playlists are not supported on remote phones yet — assign a single video.')
    }
    const sid = this.studentIdFor(email)
    if (sid) assignVideo(videoDbId, { kind: 'students', studentIds: [sid] })
    await this.syncRoster()
    this.command({ kind: 'student', email }, { type: 'loadVideo', videoId: v.youtube_id, autoplay: false })
  }

  /** Create local student records for any remote emails we don't have yet. */
  private importNewStudents(list: RemoteStudentView[]): void {
    const db = getDatabase()
    let added = false
    for (const s of list) {
      const email = s.email.toLowerCase()
      if (this.emailToId.has(email)) continue
      const row = db.prepare('SELECT id FROM students WHERE email = ?').get<{ id: number }>(email)
      if (row) {
        this.emailToId.set(email, row.id)
        continue
      }
      try {
        const created = students.createStudent({
          full_name: s.name || email.split('@')[0],
          email,
          is_active: true,
          self_registered: true,
          notes: 'Self-registered via Google'
        })
        this.emailToId.set(email, created.id)
        added = true
        logger.info(`[remote] imported self-registered student ${email}`)
      } catch {
        /* duplicate / race — ignore */
      }
    }
    if (added) {
      // Tell the renderer the student list changed, and push the merged roster
      // back up so the server treats them as admin-managed too.
      if (this.adminWindow && !this.adminWindow.isDestroyed()) {
        this.adminWindow.webContents.send('remote:studentsChanged')
      }
      this.syncIfConnected()
    }
  }

  /** Debounced roster push — called after local roster/assignment changes. */
  syncIfConnected(): void {
    if (!this.connected) return
    if (this.syncTimer) return
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null
      this.syncRoster().catch((e) => logger.warn('[remote] auto-sync failed: ' + e.message))
    }, 400)
  }

  private studentIdFor(email: string): number | null {
    const key = email.toLowerCase()
    const cached = this.emailToId.get(key)
    if (cached) return cached
    const row = getDatabase().prepare('SELECT id FROM students WHERE email = ?').get<{ id: number }>(key)
    return row?.id ?? null
  }

  private ingestRemote(msg: RemoteStatusMsg): void {
    const sid = this.studentIdFor(String(msg?.email ?? ''))
    if (!sid) return
    ingestStatus(
      {
        studentId: sid,
        state: mapState(String(msg.state ?? '')),
        position: typeof msg.position === 'number' ? msg.position : 0,
        duration: typeof msg.duration === 'number' ? msg.duration : 0,
        muted: false,
        volume: 100,
        videoId: typeof msg.videoId === 'string' ? msg.videoId : null,
        error: null,
        updatedAt: Date.now()
      },
      'remote'
    )
  }
}

interface RemoteStatusMsg {
  email: string
  state: string
  position: number
  duration: number
  videoId: string | null
}

export const remoteManager = new RemoteManager()
