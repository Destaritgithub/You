import { contextBridge, ipcRenderer } from 'electron'
import { CH } from '../shared/channels'
import type {
  ExposedApi,
  LabBrowserState,
  PlayerStatus,
  PlayerWindowState,
  RemoteConnectionState
} from '../shared/types'

/**
 * Electron wraps a thrown main-process error so the renderer sees a message
 * like: Error invoking remote method 'x': ValidationError: <real message>.
 * Strip that wrapping so the UI can show a clean, human-readable message.
 */
function clean(message: string): string {
  return message
    .replace(/^Error invoking remote method '[^']*':\s*/, '')
    .replace(/^[A-Za-z]*Error:\s*/, '')
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  try {
    return (await ipcRenderer.invoke(channel, ...args)) as T
  } catch (err) {
    throw new Error(clean(err instanceof Error ? err.message : String(err)))
  }
}

// The one and only bridge between the sandboxed renderer and the main process.
const api: ExposedApi = {
  // app / system
  getAppInfo: () => invoke('app:getInfo'),
  getPlayerServerInfo: () => invoke('player:getServerInfo'),
  getSettings: () => invoke('settings:getAll'),
  ping: () => invoke('app:ping'),

  // groups
  listGroups: () => invoke('groups:list'),
  createGroup: (input) => invoke('groups:create', input),
  updateGroup: (id, input) => invoke('groups:update', id, input),
  deleteGroup: (id) => invoke('groups:delete', id),

  // students
  listStudents: (filter) => invoke('students:list', filter),
  getStudent: (id) => invoke('students:get', id),
  createStudent: (input) => invoke('students:create', input),
  updateStudent: (id, input) => invoke('students:update', id, input),
  setStudentActive: (id, active) => invoke('students:setActive', id, active),
  deleteStudent: (id) => invoke('students:delete', id),
  assignStudentsToGroup: (ids, groupId) => invoke('students:assignToGroup', ids, groupId),

  // bulk import
  importStudentsPreview: () => invoke('students:importPreview'),
  importStudentsCommit: (rows) => invoke('students:importCommit', rows),

  // videos
  resolveYouTube: (url) => invoke('videos:resolve', url),
  listVideos: () => invoke('videos:list'),
  addVideo: (url) => invoke('videos:add', url),
  deleteVideo: (id) => invoke('videos:delete', id),

  // assignments
  assignVideo: (videoId, target) => invoke('assignments:assignVideo', videoId, target),
  unassignStudent: (studentId) => invoke('assignments:unassignStudent', studentId),

  // player window / live control
  openPlayerWindow: () => invoke('player:openWindow'),
  closePlayerWindow: () => invoke('player:closeWindow'),
  getPlayerWindowState: () => invoke('player:getWindowState'),
  setViewMode: (mode) => invoke('player:setViewMode', mode),
  setActiveStudent: (studentId) => invoke('player:setActive', studentId),
  togglePlayerFullscreen: () => invoke('player:toggleFullscreen'),
  setAudioFocus: (studentId) => invoke('player:setAudioFocus', studentId),
  playerCommand: (studentId, command) => invoke('player:command', studentId, command),
  playerCommandAll: (command) => invoke('player:commandAll', command),
  playerCommandGroup: (groupId, command) => invoke('player:commandGroup', groupId, command),
  playerChangeVideo: (studentId, videoId) => invoke('player:changeVideo', studentId, videoId),
  getPlayerStatuses: () => invoke('player:getStatuses'),

  onPlayerStatus: (cb: (status: PlayerStatus) => void) => {
    const listener = (_e: unknown, status: PlayerStatus): void => cb(status)
    ipcRenderer.on(CH.ADMIN_PLAYER_STATUS, listener)
    return () => ipcRenderer.removeListener(CH.ADMIN_PLAYER_STATUS, listener)
  },
  onPlayerWindowState: (cb: (state: PlayerWindowState) => void) => {
    const listener = (_e: unknown, state: PlayerWindowState): void => cb(state)
    ipcRenderer.on(CH.ADMIN_WINDOW_STATE, listener)
    return () => ipcRenderer.removeListener(CH.ADMIN_WINDOW_STATE, listener)
  },

  // dashboard & reports
  getDashboard: () => invoke('reports:dashboard'),
  getReport: (filter) => invoke('reports:get', filter),
  getStudentDetail: (studentId) => invoke('reports:studentDetail', studentId),
  exportReport: (filter, format) => invoke('reports:export', filter, format),

  // auth
  getAuthState: () => invoke('auth:getState'),
  setupPassword: (password) => invoke('auth:setup', password),
  login: (password) => invoke('auth:login', password),
  changePassword: (oldPassword, newPassword) =>
    invoke('auth:changePassword', oldPassword, newPassword),

  // settings write
  updateSetting: (key, value) => invoke('settings:update', key, value),

  // data management
  clearWatchData: () => invoke('data:clearWatch'),
  clearAllData: () => invoke('data:clearAll'),
  backupDatabase: () => invoke('data:backup'),
  restoreDatabase: () => invoke('data:restore'),

  // remote students (R4)
  remoteGetState: () => invoke('remote:getState'),
  remoteConnect: () => invoke('remote:connect'),
  remoteDisconnect: () => invoke('remote:disconnect'),
  remoteSyncRoster: () => invoke('remote:syncRoster'),
  remoteCommand: (target, command) => invoke('remote:command', target, command),
  remoteChangeVideo: (email, videoId) => invoke('remote:changeVideo', email, videoId),
  onRemoteState: (cb: (state: RemoteConnectionState) => void) => {
    const listener = (_e: unknown, state: RemoteConnectionState): void => cb(state)
    ipcRenderer.on('remote:state', listener)
    return () => ipcRenderer.removeListener('remote:state', listener)
  },
  onRemoteStudentsChanged: (cb: () => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('remote:studentsChanged', listener)
    return () => ipcRenderer.removeListener('remote:studentsChanged', listener)
  },

  // lab browsers (Chrome per student on one shared PC)
  browserGetState: () => invoke('browser:getState'),
  browserListProfiles: () => invoke('browser:listProfiles'),
  browserSetProfile: (email, profileDir) => invoke('browser:setProfile', email, profileDir),
  browserLaunch: (studentId) => invoke('browser:launch', studentId),
  browserLaunchActive: () => invoke('browser:launchActive'),
  browserCommand: (studentId, command) => invoke('browser:command', studentId, command),
  browserCommandAll: (command) => invoke('browser:commandAll', command),
  browserCommandGroup: (groupId, command) => invoke('browser:commandGroup', groupId, command),
  browserChangeVideo: (studentId, videoDbId) => invoke('browser:changeVideo', studentId, videoDbId),
  onBrowserState: (cb: (state: LabBrowserState) => void) => {
    const listener = (_e: unknown, state: LabBrowserState): void => cb(state)
    ipcRenderer.on('browser:state', listener)
    return () => ipcRenderer.removeListener('browser:state', listener)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(error)
  }
} else {
  // @ts-ignore define on window for non-isolated mode
  window.api = api
}
