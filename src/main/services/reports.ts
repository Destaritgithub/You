import { basename } from 'path'
import { dialog, BrowserWindow } from 'electron'
import * as XLSX from 'xlsx'
import { getDatabase } from '../db'
import { playerManager } from '../player/playerManager'
import type {
  DashboardData,
  ExportFormat,
  ReportFilter,
  ReportRow,
  StudentDetail,
  StudentProgressRow,
  WatchSessionRow,
  EventRow,
  StudentWithGroup
} from '../../shared/types'

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export function getDashboard(): DashboardData {
  const db = getDatabase()
  const one = <T>(sql: string, ...p: unknown[]): T => db.prepare(sql).get<T>(...p) as T

  const totalStudents = one<{ c: number }>('SELECT COUNT(*) c FROM students').c
  const activeStudents = one<{ c: number }>('SELECT COUNT(*) c FROM students WHERE is_active = 1').c

  const playingNow = playerManager.getStatuses().filter((s) => s.state === 'playing').length

  // Watch time by session start date (UTC calendar day/week).
  const secondsToday = one<{ s: number }>(
    "SELECT COALESCE(SUM(seconds_played),0) s FROM watch_sessions WHERE started_at >= date('now')"
  ).s
  const secondsWeek = one<{ s: number }>(
    "SELECT COALESCE(SUM(seconds_played),0) s FROM watch_sessions WHERE started_at >= date('now','-6 days')"
  ).s

  const progressCount = one<{ c: number }>('SELECT COUNT(*) c FROM watch_progress').c
  const completedCount = one<{ c: number }>(
    'SELECT COUNT(*) c FROM watch_progress WHERE completed = 1'
  ).c
  const completionRate = progressCount > 0 ? (completedCount / progressCount) * 100 : 0

  const mostWatched = db
    .prepare(
      `SELECT v.id videoId, v.title, v.youtube_id,
              COALESCE(SUM(wp.total_seconds_played),0) seconds
         FROM videos v
         JOIN watch_progress wp ON wp.video_id = v.id
        GROUP BY v.id
        HAVING seconds > 0
        ORDER BY seconds DESC
        LIMIT 5`
    )
    .all<{ videoId: number; title: string; youtube_id: string; seconds: number }>()

  const watchTimePerStudent = db
    .prepare(
      `SELECT s.id studentId, s.full_name name,
              COALESCE(SUM(wp.total_seconds_played),0) seconds
         FROM students s
         JOIN watch_progress wp ON wp.student_id = s.id
        GROUP BY s.id
        HAVING seconds > 0
        ORDER BY seconds DESC
        LIMIT 10`
    )
    .all<{ studentId: number; name: string; seconds: number }>()

  const groupRows = db
    .prepare(
      `SELECT g.id groupId, g.name,
              COUNT(wp.student_id) total,
              SUM(CASE WHEN wp.completed = 1 THEN 1 ELSE 0 END) completed
         FROM groups g
         JOIN students s ON s.group_id = g.id
         JOIN watch_progress wp ON wp.student_id = s.id
        GROUP BY g.id
        ORDER BY g.name COLLATE NOCASE`
    )
    .all<{ groupId: number; name: string; total: number; completed: number }>()

  const completionPerGroup = groupRows.map((g) => ({
    ...g,
    rate: g.total > 0 ? (g.completed / g.total) * 100 : 0
  }))

  return {
    totalStudents,
    activeStudents,
    playingNow,
    secondsToday,
    secondsWeek,
    completionRate,
    completedCount,
    progressCount,
    mostWatched,
    watchTimePerStudent,
    completionPerGroup
  }
}

// ---------------------------------------------------------------------------
// Report rows
// ---------------------------------------------------------------------------

export function getReport(filter: ReportFilter = {}): ReportRow[] {
  const db = getDatabase()

  // Progress-backed rows.
  const where: string[] = []
  const params: unknown[] = []
  if (typeof filter.groupId === 'number') {
    where.push('s.group_id = ?')
    params.push(filter.groupId)
  }
  if (typeof filter.videoId === 'number') {
    where.push('v.id = ?')
    params.push(filter.videoId)
  }
  if (filter.from) {
    where.push('wp.updated_at >= ?')
    params.push(filter.from)
  }
  if (filter.to) {
    where.push('wp.updated_at <= ?')
    params.push(`${filter.to} 23:59:59`)
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : ''

  const rows = db
    .prepare(
      `SELECT s.id studentId, s.full_name student_name, s.email, g.name group_name,
              v.id videoId, v.title video_title, v.youtube_id,
              wp.total_seconds_played, wp.percent_watched, wp.completed,
              wp.updated_at last_active, wp.last_source source,
              COALESCE((SELECT 1 FROM assignments a
                         WHERE a.student_id = s.id AND a.video_id = v.id AND a.is_active = 1), 0) assignment_active
         FROM watch_progress wp
         JOIN students s ON s.id = wp.student_id
         JOIN videos v ON v.id = wp.video_id
         LEFT JOIN groups g ON g.id = s.group_id
         ${whereSql}
        ORDER BY s.full_name COLLATE NOCASE`
    )
    .all<ReportRow>(...params)

  // Active assignments with no progress yet (0%) — only when no date filter,
  // since they have no activity date to match.
  if (!filter.from && !filter.to) {
    const w2: string[] = ['a.is_active = 1']
    const p2: unknown[] = []
    if (typeof filter.groupId === 'number') {
      w2.push('s.group_id = ?')
      p2.push(filter.groupId)
    }
    if (typeof filter.videoId === 'number') {
      w2.push('v.id = ?')
      p2.push(filter.videoId)
    }
    const noProgress = db
      .prepare(
        `SELECT s.id studentId, s.full_name student_name, s.email, g.name group_name,
                v.id videoId, v.title video_title, v.youtube_id,
                0 total_seconds_played, 0 percent_watched, 0 completed,
                NULL last_active, 'local' source, 1 assignment_active
           FROM assignments a
           JOIN students s ON s.id = a.student_id
           JOIN videos v ON v.id = a.video_id
           LEFT JOIN groups g ON g.id = s.group_id
          WHERE ${w2.join(' AND ')}
            AND NOT EXISTS (SELECT 1 FROM watch_progress wp
                             WHERE wp.student_id = s.id AND wp.video_id = v.id)`
      )
      .all<ReportRow>(...p2)
    rows.push(...noProgress)
  }

  return rows
}

// ---------------------------------------------------------------------------
// Per-student detail
// ---------------------------------------------------------------------------

export function getStudentDetail(studentId: number): StudentDetail {
  const db = getDatabase()
  const student = db
    .prepare(
      `SELECT s.*, g.name AS group_name FROM students s
         LEFT JOIN groups g ON g.id = s.group_id WHERE s.id = ?`
    )
    .get<StudentWithGroup>(studentId)
  if (!student) throw new Error('Student not found')

  const progress = db
    .prepare(
      `SELECT v.title video_title, v.youtube_id, wp.percent_watched,
              wp.total_seconds_played, wp.completed, wp.last_position, wp.updated_at
         FROM watch_progress wp JOIN videos v ON v.id = wp.video_id
        WHERE wp.student_id = ?
        ORDER BY wp.updated_at DESC`
    )
    .all<StudentProgressRow>(studentId)

  const sessions = db
    .prepare(
      `SELECT ws.id, v.title video_title, v.youtube_id, ws.started_at, ws.ended_at, ws.seconds_played
         FROM watch_sessions ws JOIN videos v ON v.id = ws.video_id
        WHERE ws.student_id = ?
        ORDER BY ws.started_at DESC
        LIMIT 200`
    )
    .all<WatchSessionRow>(studentId)

  const events = db
    .prepare(
      `SELECT e.id, e.type, e.position, e.created_at, v.title video_title
         FROM events_log e LEFT JOIN videos v ON v.id = e.video_id
        WHERE e.student_id = ?
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT 300`
    )
    .all<EventRow>(studentId)

  return { student, progress, sessions, events }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function fmtHMS(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

export async function exportReport(
  filter: ReportFilter,
  format: ExportFormat,
  parent: BrowserWindow | null
): Promise<string | null> {
  const rows = getReport(filter)
  const flat = rows.map((r) => ({
    Name: r.student_name,
    Email: r.email,
    Group: r.group_name ?? '',
    Video: r.video_title,
    'YouTube ID': r.youtube_id,
    'Time played': fmtHMS(r.total_seconds_played),
    'Time played (s)': Math.round(r.total_seconds_played),
    'Percent watched': Math.round(r.percent_watched * 10) / 10,
    Completed: r.completed ? 'Yes' : 'No',
    'Watched on':
      r.source === 'remote'
        ? 'Remote (phone)'
        : r.source === 'browser'
          ? 'Chrome (lab)'
          : 'Local (PC tab)',
    'Currently assigned': r.assignment_active ? 'Yes' : 'No',
    'Last active': r.last_active ?? ''
  }))

  const ext = format === 'csv' ? 'csv' : 'xlsx'
  const options = {
    title: 'Export report',
    defaultPath: `class-video-report.${ext}`,
    filters: [{ name: format.toUpperCase(), extensions: [ext] }]
  }
  const result = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null

  const ws = XLSX.utils.json_to_sheet(flat)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Report')
  XLSX.writeFile(wb, result.filePath, { bookType: format === 'csv' ? 'csv' : 'xlsx' })
  return basename(result.filePath)
}
