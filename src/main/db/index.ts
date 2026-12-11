import { app } from 'electron'
import { join } from 'path'
import { runMigrations } from './migrations'
import { SqlJsConnection } from './sqljs-driver'

// The app talks to this connection type everywhere. It mirrors the small slice
// of the better-sqlite3 API we use, but is backed by sql.js (WebAssembly).
export type Db = SqlJsConnection

let db: Db | null = null

/**
 * Absolute path to the single SQLite database file, kept in Electron's
 * per-user `userData` folder so it survives app updates and is isolated
 * from the installation directory.
 */
export function getDbPath(): string {
  // CVC_DB_PATH lets the smoke/self-test point at a throwaway database so it
  // never touches real data. Normal runs use the per-user userData folder.
  if (process.env.CVC_DB_PATH) return process.env.CVC_DB_PATH
  return join(app.getPath('userData'), 'class-video-control.sqlite')
}

/**
 * Open (or create) the database and run migrations.
 * Async because the WebAssembly engine loads asynchronously.
 * Safe to call once during app startup.
 */
export async function initDatabase(): Promise<Db> {
  if (db) return db

  const dbPath = getDbPath()
  db = await SqlJsConnection.open(dbPath)

  runMigrations(db)
  db.flush() // persist the freshly-created schema immediately

  // eslint-disable-next-line no-console
  console.log(`[db] ready at ${dbPath}`)
  return db
}

/** Get the already-initialised database. Throws if init was not called. */
export function getDatabase(): Db {
  if (!db) throw new Error('Database not initialised. Call initDatabase() first.')
  return db
}

/** Flush and close the database cleanly on app quit. */
export function closeDatabase(): void {
  if (db) {
    db.close()
    db = null
  }
}

/** Close and reopen the database from disk (used after a restore). */
export async function reopenDatabase(): Promise<Db> {
  closeDatabase()
  return initDatabase()
}
