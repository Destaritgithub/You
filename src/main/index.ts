import { app, shell, BrowserWindow } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { initDatabase, closeDatabase } from './db'
import { startPlayerServer, stopPlayerServer } from './server/playerServer'
import { registerIpcHandlers } from './ipc'
import { playerManager } from './player/playerManager'
import { finalizeAll as finalizeTracking } from './player/tracking'
import { remoteManager } from './remote/remoteManager'
import { browserManager } from './browser/browserManager'
import { getBoolSetting, getSetting } from './services/settings'
import { initLogging, logger } from './logger'

// IMPORTANT: this must run before app is ready so videos can start playing
// the moment the admin presses Play, without a click inside each tab.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

let adminWindow: BrowserWindow | null = null

function createAdminWindow(): void {
  // In dev, give the window our icon; packaged builds use the exe's icon.
  const devIcon = join(app.getAppPath(), 'build', 'icon.png')
  adminWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: 'Class Video Control',
    ...(is.dev && existsSync(devIcon) ? { icon: devIcon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // Security: isolate renderer from Node, expose only the preload API.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false // sandbox:false is required so the preload can use require() for the typed bridge
    }
  })

  adminWindow.on('ready-to-show', () => adminWindow?.show())

  // Open external links (e.g. YouTube) in the system browser, never in-app.
  adminWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // electron-vite exposes the dev server URL via this env var in `npm run dev`.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    adminWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    adminWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  initLogging()
  electronApp.setAppUserModelId('com.classvideocontrol.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // Order matters: database and player server must be ready before the UI
  // asks for them over IPC.
  await initDatabase()
  const serverInfo = await startPlayerServer()
  logger.info(`player server at ${serverInfo.origin}`)
  playerManager.init({
    origin: serverInfo.origin,
    playerPreload: join(__dirname, '../preload/player.js'),
    shellPreload: join(__dirname, '../preload/shell.js')
  })
  registerIpcHandlers()

  createAdminWindow()
  if (adminWindow) {
    playerManager.setAdminWindow(adminWindow)
    remoteManager.setAdminWindow(adminWindow)
    browserManager.init({ adminWindow, origin: serverInfo.origin })
  }

  // Auto-connect to the relay server if the admin enabled Remote Students.
  if (getBoolSetting('remote_enabled', false) && getSetting('remote_server_url')) {
    remoteManager.connect().catch((e) => logger.warn(`[remote] auto-connect failed: ${e.message}`))
  }

  // Smoke-test hooks (no effect in normal use):
  //  CVC_SMOKE=1 -> boot fully, log readiness, quit.
  //  CVC_SMOKE=2 -> run the Phase 2 service self-test, quit with pass/fail code.
  if (process.env.CVC_SMOKE === '1') {
    // eslint-disable-next-line no-console
    console.log('SMOKE OK: app booted (db + player server + window)')
    setTimeout(() => app.quit(), 2500)
  } else if (process.env.CVC_SMOKE === '2') {
    const { runSelfTest } = await import('./selftest')
    const ok = await runSelfTest()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  } else if (process.env.CVC_SMOKE === '3') {
    const { runPlayerSmoke } = await import('./selftest')
    const ok = await runPlayerSmoke()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  } else if (process.env.CVC_SMOKE === '4') {
    const { runTrackingSelfTest } = await import('./selftest')
    const ok = runTrackingSelfTest()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  } else if (process.env.CVC_SMOKE === '5') {
    const { runReportsSelfTest } = await import('./selftest')
    const ok = runReportsSelfTest()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  } else if (process.env.CVC_SMOKE === '6') {
    const { runExtrasSelfTest } = await import('./selftest')
    const ok = runExtrasSelfTest()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  } else if (process.env.CVC_SMOKE === '7') {
    const { runRemoteTrackingSelfTest } = await import('./selftest')
    const ok = runRemoteTrackingSelfTest()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  } else if (process.env.CVC_SMOKE === '8') {
    const { runBrowserSmoke } = await import('./selftest')
    const ok = await runBrowserSmoke()
    setTimeout(() => app.exit(ok ? 0 : 1), 300)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createAdminWindow()
  })
})

// On Windows/Linux, quitting all windows quits the app.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  remoteManager.disconnect()
  finalizeTracking() // persist any open watch sessions before shutdown
  stopPlayerServer()
  closeDatabase()
})
