import { BrowserWindow, WebContentsView, ipcMain } from 'electron'
import { freemem } from 'os'
import { join } from 'path'
import { getDatabase } from '../db'
import { assignVideo } from '../services/assignments'
import { ingestStatus, finalizeStudent, finalizeAll, getResumeSeconds } from './tracking'
import { CH } from '../../shared/channels'
import { gridLayout } from '../../shared/playerLayout'
import { browserManager } from '../browser/browserManager'
import { findChromePath, resolveProfileDir } from '../browser/chrome'
import type {
  PlayerCommand,
  PlayerInit,
  PlayerStatus,
  PlayerWindowState,
  ViewMode,
  PlayerStateName
} from '../../shared/types'

interface Entry {
  studentId: number
  name: string
  email: string
  view: WebContentsView
  webContentsId: number
  status: PlayerStatus
}

// Fallback until the shell reports its real measured height.
const DEFAULT_CHROME_HEIGHT = 84

/**
 * Owns the separate "Player" window, one isolated WebContentsView per active
 * student, and the two-way command/status bridge between the admin UI and each
 * student's YouTube player.
 */
class PlayerManager {
  private playerWindow: BrowserWindow | null = null
  private adminWindow: BrowserWindow | null = null
  private origin = ''
  private playerPreload = ''
  private shellPreload = ''

  private entries = new Map<number, Entry>()
  private order: number[] = [] // studentIds in creation order (for grid layout)
  private bySender = new Map<number, number>() // webContents.id -> studentId

  private viewMode: ViewMode = 'tabs'
  private activeStudentId: number | null = null
  private audioFocusStudentId: number | null = null
  private chromeHeight = DEFAULT_CHROME_HEIGHT
  private warning: string | null = null

  /** Wire up IPC. Call once at startup. */
  init(opts: { origin: string; playerPreload: string; shellPreload: string }): void {
    this.origin = opts.origin
    this.playerPreload = opts.playerPreload
    this.shellPreload = opts.shellPreload

    // A student view asks who it is + what to load.
    ipcMain.handle(CH.PLAYER_GET_INIT, (event): PlayerInit => {
      const studentId = this.bySender.get(event.sender.id)
      if (studentId == null) throw new Error('Unknown player view')
      return this.buildInit(studentId)
    })

    // A student view reports status.
    ipcMain.on(CH.PLAYER_STATUS, (event, partial: Partial<PlayerStatus>) => {
      this.onStatus(event.sender.id, partial)
    })

    // The shell reports its measured chrome height.
    ipcMain.on(CH.SHELL_CHROME_HEIGHT, (_event, height: number) => {
      if (typeof height === 'number' && height > 0 && height !== this.chromeHeight) {
        this.chromeHeight = height
        this.layout()
      }
    })

    // The shell asks main to change view mode / active tab / fullscreen / close,
    // or to open a student's video in their own Chrome profile.
    ipcMain.handle(
      CH.SHELL_ACTION,
      (_event, payload: { action: string; [k: string]: unknown }): { ok: boolean; error?: string } | void => {
        switch (payload.action) {
          case 'setViewMode':
            this.setViewMode(payload.mode as ViewMode)
            break
          case 'setActive':
            this.setActiveStudent(payload.studentId as number)
            break
          case 'toggleFullscreen':
            this.toggleFullscreen()
            break
          case 'close':
            this.closeWindow()
            break
          case 'openInChrome':
            try {
              browserManager.launch(payload.studentId as number)
              return { ok: true }
            } catch (e) {
              return { ok: false, error: (e as Error).message }
            }
          case 'openAllInChrome': {
            const r = browserManager.launchActive()
            return {
              ok: r.launched > 0,
              error:
                r.launched > 0
                  ? r.skipped > 0
                    ? `Opened ${r.launched}, skipped ${r.skipped} (no Chrome profile mapped)`
                    : undefined
                  : 'No students could be opened — map Chrome profiles in Settings → Lab browsers.'
            }
          }
        }
      }
    )
  }

  setAdminWindow(win: BrowserWindow): void {
    this.adminWindow = win
  }

  // --- window lifecycle --------------------------------------------------

  openWindow(): void {
    if (this.playerWindow && !this.playerWindow.isDestroyed()) {
      this.playerWindow.focus()
      return
    }

    const win = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 800,
      minHeight: 500,
      title: 'Class Video Control — Players',
      backgroundColor: '#0b1120',
      autoHideMenuBar: true,
      webPreferences: {
        preload: this.shellPreload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.playerWindow = win
    this.viewMode = 'tabs'
    this.audioFocusStudentId = null
    this.chromeHeight = DEFAULT_CHROME_HEIGHT

    win.loadURL(`${this.origin}/shell.html`)
    win.on('resize', () => this.layout())
    win.on('enter-full-screen', () => this.broadcastState())
    win.on('leave-full-screen', () => this.broadcastState())
    win.on('closed', () => this.handleWindowClosed())

    win.webContents.on('did-finish-load', () => this.broadcastState())

    // Create a view for every active student.
    const students = getDatabase()
      .prepare('SELECT id, full_name, email FROM students WHERE is_active = 1 ORDER BY full_name COLLATE NOCASE')
      .all<{ id: number; full_name: string; email: string }>()

    this.entries.clear()
    this.order = []
    this.bySender.clear()
    for (const s of students) this.createView(s.id, s.full_name, s.email)
    this.activeStudentId = this.order[0] ?? null

    // Warn if opening this many video tabs risks exhausting RAM. Each Chromium
    // view costs roughly ~180 MB; warn if that would use >75% of free memory.
    const estBytes = students.length * 180 * 1024 * 1024
    this.warning =
      students.length >= 6 && estBytes > freemem() * 0.75
        ? `${students.length} player tabs may use a lot of memory on this PC. If playback stutters, use Tabs view or reduce active students.`
        : null

    this.layout()
    this.broadcastState()
  }

  closeWindow(): void {
    if (this.playerWindow && !this.playerWindow.isDestroyed()) this.playerWindow.close()
  }

  private handleWindowClosed(): void {
    finalizeAll() // persist + close all tracking sessions
    this.entries.clear()
    this.order = []
    this.bySender.clear()
    this.activeStudentId = null
    this.warning = null
    this.playerWindow = null
    this.broadcastState()
  }

  private createView(studentId: number, name: string, email: string): void {
    const view = new WebContentsView({
      webPreferences: {
        preload: this.playerPreload,
        partition: `persist:student-${studentId}`,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        autoplayPolicy: 'no-user-gesture-required'
      }
    })
    this.playerWindow!.contentView.addChildView(view)

    const entry: Entry = {
      studentId,
      name,
      email,
      view,
      webContentsId: view.webContents.id,
      status: {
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
    this.entries.set(studentId, entry)
    this.order.push(studentId)
    this.bySender.set(view.webContents.id, studentId)

    // Never crash the app if a tab dies; surface an error + offer reload.
    view.webContents.on('render-process-gone', () => {
      entry.status = {
        ...entry.status,
        state: 'error',
        error: { code: -1, message: 'The player tab stopped. Click Reload to restart it.' },
        updatedAt: Date.now()
      }
      this.sendStatusToAdmin(entry.status)
      this.broadcastState()
    })

    view.webContents.loadURL(`${this.origin}/player.html?sid=${studentId}`)
  }

  // --- layout ------------------------------------------------------------

  private layout(): void {
    const win = this.playerWindow
    if (!win || win.isDestroyed()) return
    const { width: W, height: H } = win.getContentBounds()
    const stageY = this.chromeHeight
    const stageW = Math.max(0, W)
    const stageH = Math.max(0, H - stageY)

    if (this.viewMode === 'tabs') {
      for (const id of this.order) {
        const entry = this.entries.get(id)!
        if (id === this.activeStudentId) {
          entry.view.setVisible(true)
          entry.view.setBounds({ x: 0, y: stageY, width: stageW, height: stageH })
        } else {
          entry.view.setVisible(false)
        }
      }
    } else {
      const rects = gridLayout(this.order.length, stageW, stageH, 8)
      this.order.forEach((id, i) => {
        const entry = this.entries.get(id)!
        const r = rects[i]
        entry.view.setVisible(true)
        entry.view.setBounds({ x: r.x, y: stageY + r.y, width: r.width, height: r.height })
      })
    }
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode
    this.layout()
    this.broadcastState()
  }

  setActiveStudent(studentId: number): void {
    if (!this.entries.has(studentId)) return
    this.activeStudentId = studentId
    if (this.viewMode === 'tabs') this.layout()
    this.broadcastState()
  }

  toggleFullscreen(): void {
    const win = this.playerWindow
    if (!win || win.isDestroyed()) return
    win.setFullScreen(!win.isFullScreen())
    setTimeout(() => this.layout(), 60)
  }

  // --- commands ----------------------------------------------------------

  private sendCommand(studentId: number, command: PlayerCommand): void {
    const entry = this.entries.get(studentId)
    if (!entry) return
    // Reload is handled on the main side so it works even after a crash.
    if (command.type === 'reload') {
      entry.view.webContents.reload()
      return
    }
    entry.view.webContents.send(CH.PLAYER_COMMAND, command)
  }

  command(studentId: number, command: PlayerCommand): void {
    this.sendCommand(studentId, command)
  }

  commandAll(command: PlayerCommand): void {
    for (const id of this.order) this.sendCommand(id, command)
  }

  commandGroup(groupId: number, command: PlayerCommand): void {
    const ids = getDatabase()
      .prepare('SELECT id FROM students WHERE is_active = 1 AND group_id = ?')
      .all<{ id: number }>(groupId)
      .map((r) => r.id)
    for (const id of ids) if (this.entries.has(id)) this.sendCommand(id, command)
  }

  /** Change a student's assigned video (by DB video id) and update the view. */
  changeVideo(studentId: number, videoDbId: number): void {
    const db = getDatabase()
    const video = db
      .prepare('SELECT youtube_id, kind, playlist_id FROM videos WHERE id = ?')
      .get<{ youtube_id: string; kind: string; playlist_id: string | null }>(videoDbId)
    if (!video) throw new Error('Video not found')

    // Close the tracking session for whatever they were watching first.
    finalizeStudent(studentId)

    // Persist the assignment so tracking + resume know about it.
    assignVideo(videoDbId, { kind: 'students', studentIds: [studentId] })

    if (video.kind === 'playlist') {
      this.sendCommand(studentId, {
        type: 'loadPlaylist',
        playlistId: video.playlist_id ?? video.youtube_id,
        autoplay: false
      })
    } else {
      this.sendCommand(studentId, { type: 'loadVideo', videoId: video.youtube_id, autoplay: false })
    }
  }

  setAudioFocus(studentId: number | null): void {
    this.audioFocusStudentId = studentId
    for (const id of this.order) {
      if (studentId === null || id === studentId) this.sendCommand(id, { type: 'unmute' })
      else this.sendCommand(id, { type: 'mute' })
    }
    this.broadcastState()
  }

  // --- status / state ----------------------------------------------------

  private onStatus(senderId: number, partial: Partial<PlayerStatus>): void {
    const studentId = this.bySender.get(senderId)
    if (studentId == null) return
    const entry = this.entries.get(studentId)
    if (!entry) return

    const prevState = entry.status.state
    entry.status = {
      studentId,
      state: (partial.state as PlayerStateName) ?? entry.status.state,
      position: partial.position ?? 0,
      duration: partial.duration ?? 0,
      volume: partial.volume ?? entry.status.volume,
      muted: partial.muted ?? entry.status.muted,
      videoId: partial.videoId ?? null,
      error: partial.error ?? null,
      updatedAt: Date.now()
    }

    // Feed the tracker (counts watch time, ranges, events, completion).
    ingestStatus(entry.status)

    this.sendStatusToAdmin(entry.status)
    // Only refresh the (heavier) window state when the state name changes,
    // not on every per-second position tick.
    if (prevState !== entry.status.state) this.broadcastState()
  }

  private sendStatusToAdmin(status: PlayerStatus): void {
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.webContents.send(CH.ADMIN_PLAYER_STATUS, status)
    }
  }

  getStatuses(): PlayerStatus[] {
    return this.order.map((id) => this.entries.get(id)!.status)
  }

  getState(): PlayerWindowState {
    const win = this.playerWindow
    return {
      open: !!win && !win.isDestroyed(),
      viewMode: this.viewMode,
      activeStudentId: this.activeStudentId,
      fullscreen: !!win && !win.isDestroyed() && win.isFullScreen(),
      audioFocusStudentId: this.audioFocusStudentId,
      warning: this.warning,
      chromeFound: findChromePath() !== null,
      students: this.order.map((id) => {
        const e = this.entries.get(id)!
        return {
          studentId: id,
          name: e.name,
          email: e.email,
          state: e.status.state,
          videoId: e.status.videoId,
          hasChromeProfile: resolveProfileDir(e.email) !== null
        }
      })
    }
  }

  private broadcastState(): void {
    const state = this.getState()
    if (this.playerWindow && !this.playerWindow.isDestroyed()) {
      this.playerWindow.webContents.send(CH.SHELL_STATE, state)
    }
    if (this.adminWindow && !this.adminWindow.isDestroyed()) {
      this.adminWindow.webContents.send(CH.ADMIN_WINDOW_STATE, state)
    }
  }

  private buildInit(studentId: number): PlayerInit {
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
    const volRow = db
      .prepare("SELECT value FROM settings WHERE key = 'default_volume'")
      .get<{ value: string }>()
    const volume = Math.max(0, Math.min(100, Number(volRow?.value ?? 100)))
    const muted = this.audioFocusStudentId !== null && this.audioFocusStudentId !== studentId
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
      muted,
      resumeSeconds
    }
  }
}

export const playerManager = new PlayerManager()
