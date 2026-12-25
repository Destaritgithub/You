// Shared TypeScript types used by both the main process and the renderer.
// Keeping them in one place guarantees the IPC contract stays in sync.

export interface Group {
  id: number
  name: string
  description: string | null
}

export interface Student {
  id: number
  full_name: string
  email: string
  phone: string | null
  group_id: number | null
  notes: string | null
  is_active: number // 0 | 1 (SQLite has no boolean)
  self_registered: number // 0 = added by admin, 1 = self-signed-up remotely
  created_at: string
}

export interface Video {
  id: number
  title: string
  youtube_url: string
  youtube_id: string // a video id, or (for playlists) the playlist id
  duration_seconds: number | null
  thumbnail_url: string | null
  kind: 'video' | 'playlist'
  playlist_id: string | null // set when kind === 'playlist'
  created_at: string
}

export interface Assignment {
  id: number
  student_id: number
  video_id: number
  is_active: number
  assigned_at: string
}

export interface WatchSession {
  id: number
  student_id: number
  video_id: number
  started_at: string
  ended_at: string | null
  seconds_played: number
}

export interface WatchProgress {
  student_id: number
  video_id: number
  watched_ranges: string // JSON array of [start, end] second ranges
  percent_watched: number
  total_seconds_played: number
  last_position: number
  completed: number
  updated_at: string
}

export type PlayerEventType =
  | 'play'
  | 'pause'
  | 'ended'
  | 'error'
  | 'buffering'
  | 'seek'
  | 'assigned'

export interface EventLog {
  id: number
  student_id: number
  video_id: number | null
  type: PlayerEventType
  position: number | null
  created_at: string
}

export interface Setting {
  key: string
  value: string
}

// Information the main process shares with the renderer about the local
// player HTTP server (used in later phases to build player URLs).
export interface PlayerServerInfo {
  origin: string // e.g. http://127.0.0.1:53421
  port: number
}

export interface AppInfo {
  version: string
  platform: string
  userDataPath: string
  dbPath: string
}

// ---------------------------------------------------------------------------
// Phase 2 contract: inputs, enriched rows and results used across IPC.
// ---------------------------------------------------------------------------

/** A student row joined with its group's name, for display in lists. */
export interface StudentWithGroup extends Student {
  group_name: string | null
}

export interface StudentInput {
  full_name: string
  email: string
  phone?: string | null
  group_id?: number | null
  notes?: string | null
  is_active?: boolean
  self_registered?: boolean
}

export interface StudentFilter {
  search?: string
  // number -> a group id; 'none' -> students with no group; undefined -> all
  groupId?: number | 'none'
  activeOnly?: boolean
}

export interface GroupInput {
  name: string
  description?: string | null
}

/** A group plus how many students belong to it. */
export interface GroupWithCount extends Group {
  student_count: number
}

/** Result of validating/resolving a pasted YouTube link. */
export interface YouTubeResolveResult {
  youtube_id: string // video id, or playlist id when kind === 'playlist'
  youtube_url: string
  title: string | null
  thumbnail_url: string | null
  author_name: string | null
  kind: 'video' | 'playlist'
  // Whether metadata could be fetched (online + public). Embeddability is only
  // fully known once the player tries to load it (handled in Phase 3).
  metadataAvailable: boolean
}

/** One parsed row from a bulk-import file, with validation outcome. */
export interface ImportRow {
  row: number // 1-based row number in the source file
  full_name: string
  email: string
  phone: string | null
  group: string | null
  errors: string[]
  duplicateInFile: boolean
  duplicateInDb: boolean
  valid: boolean
}

export interface ImportPreview {
  fileName: string
  rows: ImportRow[]
  totalValid: number
  totalInvalid: number
  totalDuplicate: number
}

export interface ImportResult {
  inserted: number
  skipped: number
  groupsCreated: number
}

/** Who an assignment targets. */
export type AssignTarget =
  | { kind: 'all' }
  | { kind: 'group'; groupId: number }
  | { kind: 'students'; studentIds: number[] }

export interface AssignResult {
  affected: number
}

/** A video row enriched with how many active students have it assigned. */
export interface VideoWithStats extends Video {
  assigned_count: number
}

// ---------------------------------------------------------------------------
// Phase 3 contract: live player control.
// ---------------------------------------------------------------------------

export type PlayerStateName =
  | 'loading' // page loaded, YouTube API not ready yet
  | 'no-video' // active but nothing assigned
  | 'cued' // video loaded, ready to play
  | 'ready' // player ready
  | 'unstarted'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error'

export type ViewMode = 'tabs' | 'grid'

/** Sent by the main process to each student view so it can initialise. */
export interface PlayerInit {
  studentId: number
  studentName: string
  email: string
  videoId: string | null // YouTube id, or null when nothing is assigned
  playlistId: string | null // set when a playlist is assigned (videoId is null)
  volume: number // 0-100
  muted: boolean
  resumeSeconds: number // where to resume (0 = from the start)
}

/** Live status reported by a student view, enriched by the main process. */
export interface PlayerStatus {
  studentId: number
  state: PlayerStateName
  position: number // seconds
  duration: number // seconds
  volume: number
  muted: boolean
  videoId: string | null
  error: { code: number; message: string } | null
  updatedAt: number
}

// ---------------------------------------------------------------------------
// Phase 5 contract: dashboard & reports.
// ---------------------------------------------------------------------------

export interface ReportFilter {
  from?: string // YYYY-MM-DD (inclusive)
  to?: string // YYYY-MM-DD (inclusive)
  groupId?: number
  videoId?: number
}

export interface ReportRow {
  studentId: number
  student_name: string
  email: string
  group_name: string | null
  videoId: number
  video_title: string
  youtube_id: string
  total_seconds_played: number
  percent_watched: number
  completed: number
  last_active: string | null
  assignment_active: number
  source: 'local' | 'remote' | 'browser'
}

export interface DashboardData {
  totalStudents: number
  activeStudents: number
  playingNow: number
  secondsToday: number
  secondsWeek: number
  completionRate: number // 0-100
  completedCount: number
  progressCount: number
  mostWatched: Array<{ videoId: number; title: string; youtube_id: string; seconds: number }>
  watchTimePerStudent: Array<{ studentId: number; name: string; seconds: number }>
  completionPerGroup: Array<{ groupId: number; name: string; completed: number; total: number; rate: number }>
}

export interface WatchSessionRow {
  id: number
  video_title: string
  youtube_id: string
  started_at: string
  ended_at: string | null
  seconds_played: number
}

export interface EventRow {
  id: number
  type: PlayerEventType
  position: number | null
  created_at: string
  video_title: string | null
}

export interface StudentProgressRow {
  video_title: string
  youtube_id: string
  percent_watched: number
  total_seconds_played: number
  completed: number
  last_position: number
  updated_at: string
}

export interface StudentDetail {
  student: StudentWithGroup
  progress: StudentProgressRow[]
  sessions: WatchSessionRow[]
  events: EventRow[]
}

export type ExportFormat = 'xlsx' | 'csv'

export interface AuthState {
  needsSetup: boolean
}

// ---------------------------------------------------------------------------
// R4 contract: remote students (desktop <-> relay server).
// ---------------------------------------------------------------------------

export type RemoteDeviceType = 'phone' | 'tablet' | 'desktop' | 'unknown'

export interface RemoteStudentView {
  email: string
  name: string
  groupId: number | null
  groupName: string | null
  videoId: string | null // assigned YouTube id
  verified: boolean
  online: boolean
  deviceType: RemoteDeviceType
  state: string
  position: number
  duration: number
  visible: boolean
  lastSeen: number | null
}

export interface RemoteConnectionState {
  enabled: boolean
  connected: boolean
  serverUrl: string
  error: string | null
  students: RemoteStudentView[]
}

export type RemoteCommandTarget =
  | { kind: 'all' }
  | { kind: 'group'; groupId: number }
  | { kind: 'student'; email: string }

// ---------------------------------------------------------------------------
// Lab-browser mode: play each student's video in their own Chrome profile on
// one shared PC, while the app keeps control + watch-time tracking over
// localhost. See src/main/browser/*.
// ---------------------------------------------------------------------------

/** A Chrome profile installed on this machine. */
export interface ChromeProfile {
  dir: string // profile directory name, e.g. "Default" or "Profile 1"
  name: string // the display name Chrome shows for the profile
  email: string | null // the Google account on the profile, if known
}

/** Init payload the browser player page fetches over localhost. */
export interface BrowserInit {
  studentId: number
  studentName: string
  email: string
  videoId: string | null
  volume: number
  muted: boolean
  resumeSeconds: number
  playlistId: string | null // set when a playlist is assigned (videoId is null)
  lowQuality: boolean // request the lowest video quality (bandwidth saver)
  heartbeatSeconds: number
}

/** One student's lab-browser session, for the admin control panel. */
export interface BrowserSessionView {
  studentId: number
  name: string
  email: string
  profileDir: string | null // mapped Chrome profile, or null if unmapped
  profileLabel: string | null // human label for the mapped profile
  online: boolean // a Chrome tab is currently connected
  state: PlayerStateName
  position: number
  duration: number
  videoId: string | null
}

/** Snapshot of lab-browser mode for the admin UI. */
export interface LabBrowserState {
  chromeFound: boolean // chrome.exe located on this machine
  lowQuality: boolean // the "force low quality" setting
  // 'managed' = our player page (keeps control + tracking);
  // 'youtube'  = open the real YouTube page (their account; no control/tracking)
  openMode: 'managed' | 'youtube'
  students: BrowserSessionView[]
}

/** A command the admin sends to one or more student views. */
export type PlayerCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'restart' }
  | { type: 'seek'; seconds: number }
  | { type: 'setVolume'; volume: number }
  | { type: 'mute' }
  | { type: 'unmute' }
  | { type: 'loadVideo'; videoId: string; autoplay: boolean }
  | { type: 'loadPlaylist'; playlistId: string; autoplay: boolean }
  | { type: 'reload' }

/** Snapshot of the player window, shared with the admin UI and the chrome. */
export interface PlayerWindowState {
  open: boolean
  viewMode: ViewMode
  activeStudentId: number | null
  fullscreen: boolean
  audioFocusStudentId: number | null
  warning: string | null // e.g. a low-memory warning when many tabs are open
  students: Array<{
    studentId: number
    name: string
    email: string
    state: PlayerStateName
    videoId: string | null
    hasChromeProfile: boolean // true when this student is mapped to a Chrome profile
  }>
  chromeFound: boolean // whether Google Chrome was located on this PC
}

// The typed API exposed on window.api by the preload script.
// It grows in later phases.
export interface ExposedApi {
  // --- app / system ---
  getAppInfo: () => Promise<AppInfo>
  getPlayerServerInfo: () => Promise<PlayerServerInfo>
  getSettings: () => Promise<Setting[]>
  ping: () => Promise<string>

  // --- groups ---
  listGroups: () => Promise<GroupWithCount[]>
  createGroup: (input: GroupInput) => Promise<Group>
  updateGroup: (id: number, input: GroupInput) => Promise<Group>
  deleteGroup: (id: number) => Promise<void>

  // --- students ---
  listStudents: (filter?: StudentFilter) => Promise<StudentWithGroup[]>
  getStudent: (id: number) => Promise<StudentWithGroup | null>
  createStudent: (input: StudentInput) => Promise<Student>
  updateStudent: (id: number, input: StudentInput) => Promise<Student>
  setStudentActive: (id: number, active: boolean) => Promise<void>
  deleteStudent: (id: number) => Promise<void>
  assignStudentsToGroup: (studentIds: number[], groupId: number | null) => Promise<void>

  // --- bulk import ---
  importStudentsPreview: () => Promise<ImportPreview | null> // null if cancelled
  importStudentsCommit: (rows: ImportRow[]) => Promise<ImportResult>

  // --- videos ---
  resolveYouTube: (url: string) => Promise<YouTubeResolveResult>
  listVideos: () => Promise<VideoWithStats[]>
  addVideo: (url: string) => Promise<Video>
  deleteVideo: (id: number) => Promise<void>

  // --- assignments ---
  assignVideo: (videoId: number, target: AssignTarget) => Promise<AssignResult>
  unassignStudent: (studentId: number) => Promise<void>

  // --- player window / live control ---
  openPlayerWindow: () => Promise<void>
  closePlayerWindow: () => Promise<void>
  getPlayerWindowState: () => Promise<PlayerWindowState>
  setViewMode: (mode: ViewMode) => Promise<void>
  setActiveStudent: (studentId: number) => Promise<void>
  togglePlayerFullscreen: () => Promise<void>
  setAudioFocus: (studentId: number | null) => Promise<void>

  // commands (one / everyone / a group)
  playerCommand: (studentId: number, command: PlayerCommand) => Promise<void>
  playerCommandAll: (command: PlayerCommand) => Promise<void>
  playerCommandGroup: (groupId: number, command: PlayerCommand) => Promise<void>
  // change a student's assigned video (DB video id); updates assignment + view
  playerChangeVideo: (studentId: number, videoId: number) => Promise<void>
  getPlayerStatuses: () => Promise<PlayerStatus[]>

  // live event subscriptions (return an unsubscribe function)
  onPlayerStatus: (cb: (status: PlayerStatus) => void) => () => void
  onPlayerWindowState: (cb: (state: PlayerWindowState) => void) => () => void

  // --- dashboard & reports ---
  getDashboard: () => Promise<DashboardData>
  getReport: (filter?: ReportFilter) => Promise<ReportRow[]>
  getStudentDetail: (studentId: number) => Promise<StudentDetail>
  exportReport: (filter: ReportFilter, format: ExportFormat) => Promise<string | null>

  // --- auth ---
  getAuthState: () => Promise<AuthState>
  setupPassword: (password: string) => Promise<void>
  login: (password: string) => Promise<void>
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>

  // --- settings (write) ---
  updateSetting: (key: string, value: string) => Promise<void>

  // --- data management ---
  clearWatchData: () => Promise<void>
  clearAllData: () => Promise<void>
  backupDatabase: () => Promise<string | null>
  restoreDatabase: () => Promise<boolean>

  // --- remote students (R4) ---
  remoteGetState: () => Promise<RemoteConnectionState>
  remoteConnect: () => Promise<RemoteConnectionState>
  remoteDisconnect: () => Promise<void>
  remoteSyncRoster: () => Promise<{ count: number }>
  remoteCommand: (target: RemoteCommandTarget, command: PlayerCommand) => Promise<void>
  remoteChangeVideo: (email: string, videoDbId: number) => Promise<void>
  onRemoteState: (cb: (state: RemoteConnectionState) => void) => () => void
  onRemoteStudentsChanged: (cb: () => void) => () => void

  // --- lab browsers (Chrome per student on one shared PC) ---
  browserGetState: () => Promise<LabBrowserState>
  browserListProfiles: () => Promise<ChromeProfile[]>
  browserSetProfile: (email: string, profileDir: string | null) => Promise<void>
  browserLaunch: (studentId: number) => Promise<void>
  browserLaunchActive: () => Promise<{ launched: number; skipped: number }>
  browserCommand: (studentId: number, command: PlayerCommand) => Promise<void>
  browserCommandAll: (command: PlayerCommand) => Promise<void>
  browserCommandGroup: (groupId: number, command: PlayerCommand) => Promise<void>
  browserChangeVideo: (studentId: number, videoDbId: number) => Promise<void>
  onBrowserState: (cb: (state: LabBrowserState) => void) => () => void
}
