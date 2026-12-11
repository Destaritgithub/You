import { contextBridge, ipcRenderer } from 'electron'
import { CH } from '../shared/channels'
import type { PlayerCommand, PlayerInit } from '../shared/types'

// Preload for each isolated student video view. It is the only bridge between
// our player.html page (which drives the YouTube IFrame API) and the main
// process. The page never touches ipcRenderer directly.
const cvc = {
  /** Ask the main process who this view is for and what to load. */
  getInit: (): Promise<PlayerInit> => ipcRenderer.invoke(CH.PLAYER_GET_INIT),

  /** Report live status up to the main process (studentId is added by main). */
  postStatus: (status: Record<string, unknown>): void => {
    ipcRenderer.send(CH.PLAYER_STATUS, status)
  },

  /** Subscribe to commands coming down from the admin. */
  onCommand: (cb: (command: PlayerCommand) => void): void => {
    ipcRenderer.removeAllListeners(CH.PLAYER_COMMAND)
    ipcRenderer.on(CH.PLAYER_COMMAND, (_e, command: PlayerCommand) => cb(command))
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('cvc', cvc)
} else {
  // @ts-ignore fallback
  window.cvc = cvc
}
