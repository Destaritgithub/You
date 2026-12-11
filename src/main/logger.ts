import { app } from 'electron'
import { appendFileSync, mkdirSync, statSync, existsSync, renameSync } from 'fs'
import { join } from 'path'

// Very small file logger for troubleshooting. Writes to
// <userData>/logs/main.log, rotating once it passes ~2 MB.

let logPath = ''
const MAX_BYTES = 2 * 1024 * 1024

function ensure(): string {
  if (logPath) return logPath
  const dir = join(app.getPath('userData'), 'logs')
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* ignore */
  }
  logPath = join(dir, 'main.log')
  return logPath
}

function rotateIfNeeded(path: string): void {
  try {
    if (existsSync(path) && statSync(path).size > MAX_BYTES) {
      renameSync(path, `${path}.1`) // keep one previous log
    }
  } catch {
    /* ignore */
  }
}

function write(level: string, message: string): void {
  const path = ensure()
  rotateIfNeeded(path)
  const line = `${new Date().toISOString()} [${level}] ${message}\n`
  try {
    appendFileSync(path, line)
  } catch {
    /* never let logging crash the app */
  }
}

export const logger = {
  info: (msg: string) => write('INFO', msg),
  warn: (msg: string) => write('WARN', msg),
  error: (msg: string) => write('ERROR', msg),
  path: () => ensure()
}

/** Capture otherwise-unhandled errors so they end up in the log, not a crash. */
export function initLogging(): void {
  process.on('uncaughtException', (err) => {
    logger.error(`uncaughtException: ${err?.stack ?? err}`)
  })
  process.on('unhandledRejection', (reason) => {
    logger.error(`unhandledRejection: ${String(reason)}`)
  })
  logger.info(`app starting (v${app.getVersion()})`)
}
