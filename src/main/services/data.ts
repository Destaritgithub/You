import { copyFileSync, existsSync, readFileSync } from 'fs'
import { dialog, BrowserWindow } from 'electron'
import { getDatabase, getDbPath, closeDatabase, initDatabase } from '../db'
import { playerManager } from '../player/playerManager'
import { finalizeAll } from '../player/tracking'
import { ValidationError } from '../validation'

/**
 * Delete all watch history (sessions, progress, events) but keep the roster,
 * groups, videos and assignments. This is the "start a new record" action.
 */
export function clearWatchData(): void {
  finalizeAll() // stop any in-flight tracking first
  const db = getDatabase()
  const tx = db.transaction(() => {
    db.exec('DELETE FROM events_log')
    db.exec('DELETE FROM watch_progress')
    db.exec('DELETE FROM watch_sessions')
  })
  tx()
  db.flush()
}

/**
 * Wipe all content (students, groups, videos, assignments and watch history),
 * keeping only app settings (including the admin password). A fresh start.
 */
export function clearAllData(): void {
  finalizeAll()
  const db = getDatabase()
  const tx = db.transaction(() => {
    db.exec('DELETE FROM events_log')
    db.exec('DELETE FROM watch_progress')
    db.exec('DELETE FROM watch_sessions')
    db.exec('DELETE FROM assignments')
    db.exec('DELETE FROM videos')
    db.exec('DELETE FROM students')
    db.exec('DELETE FROM groups')
  })
  tx()
  db.flush()
}

/** Save a copy of the database file to a location the admin chooses. */
export async function backupDatabase(parent: BrowserWindow | null): Promise<string | null> {
  getDatabase().flush() // make sure the on-disk file is current
  const stamp = new Date().toISOString().slice(0, 10)
  const options = {
    title: 'Back up database',
    defaultPath: `class-video-control-backup-${stamp}.sqlite`,
    filters: [{ name: 'SQLite database', extensions: ['sqlite'] }]
  }
  const result = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  copyFileSync(getDbPath(), result.filePath)
  return result.filePath
}

/**
 * Replace the current database with a chosen backup file, then reopen it.
 * Closes the player window first and validates the file looks like SQLite.
 */
export async function restoreDatabase(parent: BrowserWindow | null): Promise<boolean> {
  const options = {
    title: 'Restore database from backup',
    properties: ['openFile' as const],
    filters: [{ name: 'SQLite database', extensions: ['sqlite', 'db'] }]
  }
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return false

  const source = result.filePaths[0]
  if (!existsSync(source)) throw new ValidationError('Backup file not found')
  // SQLite files begin with "SQLite format 3\0".
  const header = readFileSync(source).subarray(0, 16).toString('latin1')
  if (!header.startsWith('SQLite format 3')) {
    throw new ValidationError('That file is not a valid SQLite database')
  }

  // Close the player window and finish tracking before swapping the file.
  playerManager.closeWindow()
  finalizeAll()

  // Order matters: flush + close the CURRENT db to disk first, then overwrite
  // that file with the backup, then load the restored file.
  closeDatabase()
  copyFileSync(source, getDbPath())
  await initDatabase()
  return true
}
