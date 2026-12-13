import { createServer } from 'http'
import type { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { config } from './config'
import { createApp } from './app'
import { setupSocket } from './socket'
import { socketCorsOrigin } from './security'

// NOTE on HTTPS: in production the app runs behind Render/Railway, which
// terminate TLS and forward plain HTTP to this process — so we listen on HTTP
// here and the public URL is https automatically. For local HTTPS testing you
// can put a reverse proxy (e.g. ngrok) in front.
const app = createApp()
const httpServer = createServer(app)

const io = new Server(httpServer, {
  cors: { origin: socketCorsOrigin(), credentials: true },
  // Student phones on flaky networks: allow websocket + polling fallback.
  transports: ['websocket', 'polling'],
  // Hardening: cap message size and drop dead connections promptly.
  maxHttpBufferSize: 1e5, // 100 KB is plenty for status/command payloads
  pingTimeout: 20_000,
  pingInterval: 25_000
})

setupSocket(io)

// Production security self-check: refuse to run with obviously-insecure secrets.
if (config.isProd) {
  const weak: string[] = []
  if (config.jwtSecret.includes('dev-') || config.jwtSecret.length < 24)
    weak.push('JWT_SECRET is weak — use a long random string (32+ chars).')
  if (config.adminToken.includes('dev-') || config.adminToken === 'change-me-admin-token' || config.adminToken.length < 16)
    weak.push('ADMIN_TOKEN is weak — use a long random secret.')
  if (config.corsOrigins.length === 0)
    weak.push('CORS_ORIGINS is empty — set it to your public URL to restrict origins.')
  if (weak.length) {
    // eslint-disable-next-line no-console
    console.error('[server] insecure production configuration:\n  - ' + weak.join('\n  - '))
    if (weak.some((w) => w.startsWith('JWT_SECRET') || w.startsWith('ADMIN_TOKEN'))) {
      // eslint-disable-next-line no-console
      console.error('[server] refusing to start. Set strong JWT_SECRET and ADMIN_TOKEN.')
      process.exit(1)
    }
  }
}

const HOST = process.env.HOST ?? '0.0.0.0'

// Windows (and WSL/Hyper-V) reserve blocks of TCP ports; binding to one fails
// with EACCES. Try the configured port, then a few safe fallbacks, and finally
// port 0 (an OS-assigned free port) so local dev always comes up. The actual
// port is printed below.
const candidatePorts = [...new Set([config.port, 5123, 3000, 8099, 4321, 0])]

function listenOn(index: number): void {
  const port = candidatePorts[index]
  const onError = (err: NodeJS.ErrnoException): void => {
    const retryable = err.code === 'EACCES' || err.code === 'EADDRINUSE'
    if (retryable && index < candidatePorts.length - 1) {
      // eslint-disable-next-line no-console
      console.warn(`[server] port ${port} unavailable (${err.code}); trying another…`)
      listenOn(index + 1)
    } else {
      // eslint-disable-next-line no-console
      console.error(`[server] could not start: ${err.message}`)
      process.exit(1)
    }
  }
  httpServer.once('error', onError)
  httpServer.listen(port, HOST, () => {
    httpServer.removeListener('error', onError)
    const actual = (httpServer.address() as AddressInfo).port
    // eslint-disable-next-line no-console
    console.log(
      `[server] listening on http://localhost:${actual} (NODE_ENV=${process.env.NODE_ENV ?? 'development'})`
    )
    if (actual !== config.port) {
      // eslint-disable-next-line no-console
      console.log(`[server] note: requested port ${config.port} was unavailable; using ${actual}.`)
    }
    if (!config.isProd) {
      // eslint-disable-next-line no-console
      console.log(`[server] class code: ${config.classCode} · admin token: ${config.adminToken}`)
    }
  })
}

listenOn(0)

export { app, httpServer, io }
