import { app, ipcMain, BrowserWindow } from 'electron'
import { getDatabase, getDbPath } from '../db'
import { getPlayerServerInfo } from '../server/playerServer'
import { reqId, reqString, reqBool, reqIdArray, optId, isPlainObject, assert } from '../validation'
import * as groups from '../services/groups'
import * as students from '../services/students'
import * as videos from '../services/videos'
import * as assignments from '../services/assignments'
import { importStudentsPreview, importStudentsCommit } from '../services/import'
import * as reports from '../services/reports'
import * as auth from '../services/auth'
import * as data from '../services/data'
import { updateSetting } from '../services/settings'
import { playerManager } from '../player/playerManager'
import { remoteManager } from '../remote/remoteManager'
import { browserManager } from '../browser/browserManager'
import { listChromeProfiles } from '../browser/chrome'
import type {
  AppInfo,
  PlayerServerInfo,
  Setting,
  GroupInput,
  StudentInput,
  StudentFilter,
  AssignTarget,
  ImportRow,
  PlayerCommand,
  ViewMode,
  ReportFilter,
  ExportFormat,
  RemoteCommandTarget
} from '../../shared/types'

type Handler = (...args: unknown[]) => unknown | Promise<unknown>

/** Register a validated IPC handler. */
function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, (_event, ...args) => fn(...args))
}

function validateGroupInput(raw: unknown): GroupInput {
  assert(isPlainObject(raw), 'Invalid group data')
  return { name: raw.name as string, description: raw.description as string | null }
}

function validateStudentInput(raw: unknown): StudentInput {
  assert(isPlainObject(raw), 'Invalid student data')
  return {
    full_name: raw.full_name as string,
    email: raw.email as string,
    phone: (raw.phone ?? null) as string | null,
    group_id: (raw.group_id ?? null) as number | null,
    notes: (raw.notes ?? null) as string | null,
    is_active: raw.is_active as boolean | undefined
  }
}

function validateStudentFilter(raw: unknown): StudentFilter {
  if (raw === undefined || raw === null) return {}
  assert(isPlainObject(raw), 'Invalid filter')
  const filter: StudentFilter = {}
  if (typeof raw.search === 'string') filter.search = raw.search
  if (raw.groupId === 'none') filter.groupId = 'none'
  else if (typeof raw.groupId === 'number') filter.groupId = reqId(raw.groupId, 'groupId')
  if (typeof raw.activeOnly === 'boolean') filter.activeOnly = raw.activeOnly
  return filter
}

function validateAssignTarget(raw: unknown): AssignTarget {
  assert(isPlainObject(raw), 'Invalid target')
  if (raw.kind === 'all') return { kind: 'all' }
  if (raw.kind === 'group') return { kind: 'group', groupId: reqId(raw.groupId, 'groupId') }
  if (raw.kind === 'students') return { kind: 'students', studentIds: reqIdArray(raw.studentIds) }
  throw new Error('Invalid assignment target')
}

function validateCommand(raw: unknown): PlayerCommand {
  assert(isPlainObject(raw), 'Invalid command')
  switch (raw.type) {
    case 'play':
    case 'pause':
    case 'restart':
    case 'mute':
    case 'unmute':
    case 'reload':
      return { type: raw.type }
    case 'seek': {
      assert(typeof raw.seconds === 'number' && raw.seconds >= 0, 'seconds must be >= 0')
      return { type: 'seek', seconds: raw.seconds }
    }
    case 'setVolume': {
      assert(typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 100, 'volume 0-100')
      return { type: 'setVolume', volume: raw.volume }
    }
    case 'loadVideo': {
      return { type: 'loadVideo', videoId: reqString(raw.videoId, 'videoId', 20), autoplay: !!raw.autoplay }
    }
    case 'loadPlaylist': {
      return {
        type: 'loadPlaylist',
        playlistId: reqString(raw.playlistId, 'playlistId', 64),
        autoplay: !!raw.autoplay
      }
    }
    default:
      throw new Error('Unknown command')
  }
}

function validateViewMode(raw: unknown): ViewMode {
  assert(raw === 'tabs' || raw === 'grid', 'Invalid view mode')
  return raw
}

function validateRemoteTarget(raw: unknown): RemoteCommandTarget {
  assert(isPlainObject(raw), 'Invalid target')
  if (raw.kind === 'all') return { kind: 'all' }
  if (raw.kind === 'group') return { kind: 'group', groupId: reqId(raw.groupId, 'groupId') }
  if (raw.kind === 'student') return { kind: 'student', email: reqString(raw.email, 'email', 254) }
  throw new Error('Invalid remote target')
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
function validateReportFilter(raw: unknown): ReportFilter {
  if (raw === undefined || raw === null) return {}
  assert(isPlainObject(raw), 'Invalid filter')
  const f: ReportFilter = {}
  if (typeof raw.from === 'string' && DATE_RE.test(raw.from)) f.from = raw.from
  if (typeof raw.to === 'string' && DATE_RE.test(raw.to)) f.to = raw.to
  if (typeof raw.groupId === 'number') f.groupId = reqId(raw.groupId, 'groupId')
  if (typeof raw.videoId === 'number') f.videoId = reqId(raw.videoId, 'videoId')
  return f
}

export function registerIpcHandlers(): void {
  // --- app / system ---
  handle('app:getInfo', (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
    dbPath: getDbPath()
  }))
  handle('player:getServerInfo', (): PlayerServerInfo => {
    const info = getPlayerServerInfo()
    if (!info) throw new Error('Player server not started')
    return info
  })
  handle('settings:getAll', (): Setting[] =>
    getDatabase().prepare('SELECT key, value FROM settings ORDER BY key').all<Setting>()
  )
  handle('app:ping', (): string => 'pong')

  // --- groups ---
  handle('groups:list', () => groups.listGroups())
  handle('groups:create', (input) => groups.createGroup(validateGroupInput(input)))
  handle('groups:update', (id, input) =>
    groups.updateGroup(reqId(id), validateGroupInput(input))
  )
  handle('groups:delete', (id) => {
    groups.deleteGroup(reqId(id))
  })

  // --- students ---
  handle('students:list', (filter) => students.listStudents(validateStudentFilter(filter)))
  handle('students:get', (id) => students.getStudent(reqId(id)))
  handle('students:create', (input) => {
    const s = students.createStudent(validateStudentInput(input))
    remoteManager.syncIfConnected()
    return s
  })
  handle('students:update', (id, input) => {
    const s = students.updateStudent(reqId(id), validateStudentInput(input))
    remoteManager.syncIfConnected()
    return s
  })
  handle('students:setActive', (id, active) => {
    students.setStudentActive(reqId(id), reqBool(active, 'active'))
    remoteManager.syncIfConnected()
  })
  handle('students:delete', (id) => {
    students.deleteStudent(reqId(id))
    remoteManager.syncIfConnected()
  })
  handle('students:assignToGroup', (ids, groupId) => {
    students.assignStudentsToGroup(reqIdArray(ids), optId(groupId, 'groupId'))
    remoteManager.syncIfConnected()
  })

  // --- bulk import ---
  handle('students:importPreview', () =>
    importStudentsPreview(BrowserWindow.getFocusedWindow())
  )
  handle('students:importCommit', (rows) => {
    assert(Array.isArray(rows), 'Invalid import rows')
    const res = importStudentsCommit(rows as ImportRow[])
    remoteManager.syncIfConnected()
    return res
  })

  // --- videos ---
  handle('videos:resolve', (url) => videos.resolveYouTube(reqString(url, 'URL', 2000)))
  handle('videos:list', () => videos.listVideos())
  handle('videos:add', (url) => videos.addVideo(reqString(url, 'URL', 2000)))
  handle('videos:delete', (id) => {
    videos.deleteVideo(reqId(id))
  })

  // --- assignments ---
  handle('assignments:assignVideo', (videoId, target) => {
    const r = assignments.assignVideo(reqId(videoId, 'videoId'), validateAssignTarget(target))
    remoteManager.syncIfConnected()
    return r
  })
  handle('assignments:unassignStudent', (studentId) => {
    assignments.unassignStudent(reqId(studentId, 'studentId'))
    remoteManager.syncIfConnected()
  })

  // --- player window / live control ---
  handle('player:openWindow', () => playerManager.openWindow())
  handle('player:closeWindow', () => playerManager.closeWindow())
  handle('player:getWindowState', () => playerManager.getState())
  handle('player:setViewMode', (mode) => playerManager.setViewMode(validateViewMode(mode)))
  handle('player:setActive', (studentId) => playerManager.setActiveStudent(reqId(studentId)))
  handle('player:toggleFullscreen', () => playerManager.toggleFullscreen())
  handle('player:setAudioFocus', (studentId) =>
    playerManager.setAudioFocus(studentId === null ? null : reqId(studentId, 'studentId'))
  )
  handle('player:getStatuses', () => playerManager.getStatuses())

  handle('player:command', (studentId, command) =>
    playerManager.command(reqId(studentId, 'studentId'), validateCommand(command))
  )
  handle('player:commandAll', (command) => playerManager.commandAll(validateCommand(command)))
  handle('player:commandGroup', (groupId, command) =>
    playerManager.commandGroup(reqId(groupId, 'groupId'), validateCommand(command))
  )
  handle('player:changeVideo', (studentId, videoId) =>
    playerManager.changeVideo(reqId(studentId, 'studentId'), reqId(videoId, 'videoId'))
  )

  // --- dashboard & reports ---
  handle('reports:dashboard', () => reports.getDashboard())
  handle('reports:get', (filter) => reports.getReport(validateReportFilter(filter)))
  handle('reports:studentDetail', (studentId) => reports.getStudentDetail(reqId(studentId)))
  handle('reports:export', (filter, format) => {
    assert(format === 'xlsx' || format === 'csv', 'Invalid format')
    return reports.exportReport(
      validateReportFilter(filter),
      format as ExportFormat,
      BrowserWindow.getFocusedWindow()
    )
  })

  // --- auth ---
  handle('auth:getState', () => auth.getAuthState())
  handle('auth:setup', (password) => auth.setupPassword(reqString(password, 'Password', 200)))
  handle('auth:login', (password) => auth.login(reqString(password, 'Password', 200)))
  handle('auth:changePassword', (oldPw, newPw) =>
    auth.changePassword(reqString(oldPw, 'Current password', 200), reqString(newPw, 'New password', 200))
  )

  // --- settings (write) ---
  handle('settings:update', (key, value) => updateSetting(key, value))

  // --- data management ---
  handle('data:clearWatch', () => data.clearWatchData())
  handle('data:clearAll', () => data.clearAllData())
  handle('data:backup', () => data.backupDatabase(BrowserWindow.getFocusedWindow()))
  handle('data:restore', () => data.restoreDatabase(BrowserWindow.getFocusedWindow()))

  // --- remote students (R4) ---
  handle('remote:getState', () => remoteManager.getState())
  handle('remote:connect', () => remoteManager.connect())
  handle('remote:disconnect', () => {
    remoteManager.disconnect()
  })
  handle('remote:syncRoster', () => remoteManager.syncRoster())
  handle('remote:command', (target, command) => {
    remoteManager.command(validateRemoteTarget(target), validateCommand(command))
  })
  handle('remote:changeVideo', (email, videoId) =>
    remoteManager.changeVideo(reqString(email, 'email', 254), reqId(videoId, 'videoId'))
  )

  // --- lab browsers (Chrome per student on one shared PC) ---
  handle('browser:getState', () => browserManager.getState())
  handle('browser:listProfiles', () => listChromeProfiles())
  handle('browser:setProfile', (email, dir) =>
    browserManager.setProfile(
      reqString(email, 'email', 254),
      dir === null || dir === undefined ? null : reqString(dir, 'profile', 200)
    )
  )
  handle('browser:launch', (studentId) => {
    browserManager.launch(reqId(studentId, 'studentId'))
  })
  handle('browser:launchActive', () => browserManager.launchActive())
  handle('browser:command', (studentId, command) => {
    browserManager.command(reqId(studentId, 'studentId'), validateCommand(command))
  })
  handle('browser:commandAll', (command) => {
    browserManager.commandAll(validateCommand(command))
  })
  handle('browser:commandGroup', (groupId, command) => {
    browserManager.commandGroup(reqId(groupId, 'groupId'), validateCommand(command))
  })
  handle('browser:changeVideo', (studentId, videoId) => {
    browserManager.changeVideo(reqId(studentId, 'studentId'), reqId(videoId, 'videoId'))
  })
}
