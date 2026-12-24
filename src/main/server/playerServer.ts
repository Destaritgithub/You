import { app } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import express from 'express'
import type { Server } from 'http'
import { browserManager } from '../browser/browserManager'
import type { PlayerServerInfo } from '../../shared/types'

let server: Server | null = null
let info: PlayerServerInfo | null = null

/**
 * Locate the folder that holds player.html and its assets.
 * - In development electron-vite runs from the project root, so we read the
 *   files straight from the repo's `resources/player` folder.
 * - In a packaged build electron-builder copies that folder to
 *   `process.resourcesPath/player` (see electron-builder.yml extraResources).
 */
function resolvePlayerDir(): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, 'player')
  }
  // __dirname in dev is out/main; the repo root is two levels up.
  const devPath = join(app.getAppPath(), 'resources', 'player')
  if (existsSync(devPath)) return devPath
  // Fallback for `electron-vite preview` where appPath may differ.
  return join(process.cwd(), 'resources', 'player')
}

/**
 * Start a tiny HTTP server bound to 127.0.0.1 on a random free port.
 * YouTube embeds require a real http(s) origin/referrer, so we cannot load
 * the player page from file:// — this server provides that origin locally.
 */
export function startPlayerServer(): Promise<PlayerServerInfo> {
  if (info) return Promise.resolve(info)

  const playerDir = resolvePlayerDir()
  const expressApp = express()

  // Serve the player assets as static files.
  expressApp.use(express.static(playerDir))

  // Explicit health check, handy for debugging.
  expressApp.get('/health', (_req, res) => {
    res.json({ ok: true, dir: playerDir })
  })

  // --- lab-browser mode API (used by browser.html in the student's Chrome) ---
  // Everything is loopback-only; the per-run token stops other local pages or
  // processes from reading student data or pushing commands.
  const jsonBody = express.json({ limit: '16kb' })

  const auth = (req: express.Request, res: express.Response): number | null => {
    if (!browserManager.checkToken(req.query.token)) {
      res.status(403).json({ error: 'forbidden' })
      return null
    }
    const sid = Number(req.query.sid)
    if (!Number.isInteger(sid) || sid <= 0) {
      res.status(400).json({ error: 'bad sid' })
      return null
    }
    return sid
  }

  expressApp.get('/api/b/init', (req, res) => {
    const sid = auth(req, res)
    if (sid === null) return
    res.json(browserManager.buildInit(sid))
  })

  expressApp.get('/api/b/commands', (req, res) => {
    const sid = auth(req, res)
    if (sid === null) return
    browserManager.openStream(sid, req, res)
  })

  expressApp.post('/api/b/status', jsonBody, (req, res) => {
    const sid = auth(req, res)
    if (sid === null) return
    browserManager.ingest(sid, (req.body ?? {}) as Record<string, unknown>)
    res.json({ ok: true })
  })

  return new Promise((resolve, reject) => {
    // Port 0 asks the OS for any free port, bound only to loopback.
    const httpServer = expressApp.listen(0, '127.0.0.1', () => {
      const address = httpServer.address()
      if (address === null || typeof address === 'string') {
        reject(new Error('Failed to determine player server port'))
        return
      }
      server = httpServer
      info = { origin: `http://127.0.0.1:${address.port}`, port: address.port }
      // eslint-disable-next-line no-console
      console.log(`[player-server] listening on ${info.origin} serving ${playerDir}`)
      resolve(info)
    })
    httpServer.on('error', reject)
  })
}

export function getPlayerServerInfo(): PlayerServerInfo | null {
  return info
}

export function stopPlayerServer(): void {
  if (server) {
    server.close()
    server = null
    info = null
  }
}
