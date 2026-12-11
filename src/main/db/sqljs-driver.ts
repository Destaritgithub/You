import { readFileSync, writeFileSync, existsSync, renameSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'
import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js'

/**
 * Why this exists
 * ----------------
 * The original plan used `better-sqlite3`, a native module. Building it
 * requires a C++ toolchain + Python, which this machine does not have, so it
 * cannot be compiled here. To keep the app runnable on any machine with just
 * Node installed, we use `sql.js` — the real SQLite engine compiled to
 * WebAssembly. It needs no native build at all.
 *
 * `sql.js` keeps the database in memory, so we load the file into memory on
 * startup and write the whole database back to disk after every write (via a
 * short debounce, plus a synchronous flush on quit). For a single-classroom
 * app this is more than fast enough and crash-safe.
 *
 * This module exposes a tiny subset of the `better-sqlite3` API
 * (`prepare().run/get/all`, `exec`, `pragma`, `transaction`) so the rest of the
 * codebase does not care which engine is underneath. Swapping back to native
 * `better-sqlite3` later would only touch this folder.
 */

type Params = SqlValue[] | Record<string, SqlValue>

export interface RunResult {
  changes: number
  lastInsertRowid: number | bigint
}

export interface Statement {
  run: (...params: unknown[]) => RunResult
  get: <T = Record<string, unknown>>(...params: unknown[]) => T | undefined
  all: <T = Record<string, unknown>>(...params: unknown[]) => T[]
}

/** Normalise better-sqlite3-style call args into sql.js bind params. */
function toBindParams(params: unknown[]): Params | undefined {
  if (params.length === 0) return undefined
  if (params.length === 1 && params[0] !== null && typeof params[0] === 'object' && !Array.isArray(params[0])) {
    return params[0] as Record<string, SqlValue>
  }
  return params as SqlValue[]
}

export class SqlJsConnection {
  private db: SqlJsDatabase
  private readonly filePath: string
  private flushTimer: NodeJS.Timeout | null = null
  private dirty = false

  private constructor(db: SqlJsDatabase, filePath: string) {
    this.db = db
    this.filePath = filePath
  }

  /** Open (or create) the database file and return a ready connection. */
  static async open(filePath: string): Promise<SqlJsConnection> {
    // Load the WASM binary ourselves so we never depend on sql.js's internal
    // path resolution (which is unreliable inside a packaged asar).
    const wasmPath = join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
    // The type says ArrayBuffer; emscripten accepts a Node Buffer/Uint8Array at
    // runtime, so we cast to keep TypeScript happy.
    const wasmBinary = readFileSync(wasmPath) as unknown as ArrayBuffer
    const SQL = await initSqlJs({ wasmBinary })

    const db = existsSync(filePath)
      ? new SQL.Database(readFileSync(filePath))
      : new SQL.Database()

    const conn = new SqlJsConnection(db, filePath)
    conn.exec('PRAGMA foreign_keys = ON')
    return conn
  }

  /** Run raw SQL (one or more statements). */
  exec(sql: string): void {
    this.db.run(sql)
    this.markDirty()
  }

  /**
   * PRAGMA helper mirroring better-sqlite3:
   *  - pragma('user_version', { simple: true }) -> number
   *  - pragma('user_version = 3')               -> sets it
   */
  pragma(statement: string, opts?: { simple?: boolean }): unknown {
    const sql = `PRAGMA ${statement}`
    const res = this.db.exec(sql)
    // A "set" pragma returns no rows.
    if (statement.includes('=')) {
      this.markDirty()
      return undefined
    }
    if (res.length === 0 || res[0].values.length === 0) return opts?.simple ? undefined : []
    if (opts?.simple) return res[0].values[0][0]
    const cols = res[0].columns
    return res[0].values.map((row) => Object.fromEntries(row.map((v, i) => [cols[i], v])))
  }

  prepare(sql: string): Statement {
    const self = this
    return {
      run(...params: unknown[]): RunResult {
        const bind = toBindParams(params)
        self.db.run(sql, bind as never)
        self.markDirty()
        const changes = self.db.getRowsModified()
        const last = self.scalar('SELECT last_insert_rowid() AS id') as number
        return { changes, lastInsertRowid: last }
      },
      get<T = Record<string, unknown>>(...params: unknown[]): T | undefined {
        const stmt = self.db.prepare(sql)
        try {
          const bind = toBindParams(params)
          if (bind) stmt.bind(bind as never)
          if (!stmt.step()) return undefined
          return stmt.getAsObject() as T
        } finally {
          stmt.free()
        }
      },
      all<T = Record<string, unknown>>(...params: unknown[]): T[] {
        const stmt = self.db.prepare(sql)
        const rows: T[] = []
        try {
          const bind = toBindParams(params)
          if (bind) stmt.bind(bind as never)
          while (stmt.step()) rows.push(stmt.getAsObject() as T)
          return rows
        } finally {
          stmt.free()
        }
      }
    }
  }

  /** Wrap a function in a transaction, mirroring better-sqlite3's API. */
  transaction<Args extends unknown[], R>(fn: (...args: Args) => R): (...args: Args) => R {
    return (...args: Args): R => {
      this.db.run('BEGIN')
      try {
        const result = fn(...args)
        this.db.run('COMMIT')
        this.markDirty()
        return result
      } catch (err) {
        this.db.run('ROLLBACK')
        throw err
      }
    }
  }

  private scalar(sql: string): SqlValue | undefined {
    const res = this.db.exec(sql)
    if (res.length === 0 || res[0].values.length === 0) return undefined
    return res[0].values[0][0]
  }

  /** Mark the in-memory DB as changed and schedule a disk flush. */
  private markDirty(): void {
    this.dirty = true
    if (this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      this.flush()
    }, 400)
  }

  /** Write the whole database to disk atomically (temp file + rename). */
  flush(): void {
    if (!this.dirty) return
    const data = Buffer.from(this.db.export())
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, data)
    renameSync(tmp, this.filePath)
    this.dirty = false
  }

  /** Flush pending changes and close. Call on app quit. */
  close(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
    this.flush()
    this.db.close()
  }
}
