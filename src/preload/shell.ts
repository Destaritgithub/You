import { contextBridge, ipcRenderer } from 'electron'
import { CH } from '../shared/channels'
import type { PlayerWindowState, ViewMode } from '../shared/types'

// Preload for the player window's chrome (toolbar + tab strip). It renders
// no video itself; it just lets the user switch tabs / view modes and reports
// its measured chrome height back so the main process can place the video
// views beneath it.
const shell = {
  onState: (cb: (state: PlayerWindowState) => void): void => {
    ipcRenderer.removeAllListeners(CH.SHELL_STATE)
    ipcRenderer.on(CH.SHELL_STATE, (_e, state: PlayerWindowState) => cb(state))
  },
  reportChromeHeight: (height: number): void => {
    ipcRenderer.send(CH.SHELL_CHROME_HEIGHT, Math.round(height))
  },
  setViewMode: (mode: ViewMode): Promise<void> =>
    ipcRenderer.invoke(CH.SHELL_ACTION, { action: 'setViewMode', mode }),
  setActive: (studentId: number): Promise<void> =>
    ipcRenderer.invoke(CH.SHELL_ACTION, { action: 'setActive', studentId }),
  toggleFullscreen: (): Promise<void> =>
    ipcRenderer.invoke(CH.SHELL_ACTION, { action: 'toggleFullscreen' }),
  close: (): Promise<void> => ipcRenderer.invoke(CH.SHELL_ACTION, { action: 'close' }),
  // Open one student / every active student in their own Chrome profile.
  openInChrome: (studentId: number): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(CH.SHELL_ACTION, { action: 'openInChrome', studentId }),
  openAllInChrome: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(CH.SHELL_ACTION, { action: 'openAllInChrome' })
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('shell', shell)
} else {
  // @ts-ignore fallback
  window.shell = shell
}
