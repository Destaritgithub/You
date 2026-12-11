import { getDatabase } from '../db'
import { ValidationError } from '../validation'
import type { AssignTarget, AssignResult } from '../../shared/types'

/** Resolve an assignment target to a concrete list of active student ids. */
function resolveTargetStudentIds(target: AssignTarget): number[] {
  const db = getDatabase()
  switch (target.kind) {
    case 'all':
      return db
        .prepare('SELECT id FROM students WHERE is_active = 1')
        .all<{ id: number }>()
        .map((r) => r.id)
    case 'group':
      return db
        .prepare('SELECT id FROM students WHERE is_active = 1 AND group_id = ?')
        .all<{ id: number }>(target.groupId)
        .map((r) => r.id)
    case 'students':
      return target.studentIds
    default:
      throw new ValidationError('Unknown assignment target')
  }
}

/**
 * Assign a video to a set of students. Each student may have only one active
 * assignment (enforced by a partial unique index), so we deactivate any
 * existing active assignment first, then insert the new one — all in one
 * transaction. An 'assigned' event is logged per student.
 */
export function assignVideo(videoId: number, target: AssignTarget): AssignResult {
  const db = getDatabase()
  const video = db.prepare('SELECT id FROM videos WHERE id = ?').get(videoId)
  if (!video) throw new ValidationError('Video not found')

  const studentIds = resolveTargetStudentIds(target)

  const deactivate = db.prepare(
    'UPDATE assignments SET is_active = 0 WHERE student_id = ? AND is_active = 1'
  )
  const insert = db.prepare(
    'INSERT INTO assignments (student_id, video_id, is_active) VALUES (?, ?, 1)'
  )
  const logEvent = db.prepare(
    "INSERT INTO events_log (student_id, video_id, type, position) VALUES (?, ?, 'assigned', NULL)"
  )

  const tx = db.transaction((ids: number[]) => {
    for (const sid of ids) {
      deactivate.run(sid)
      insert.run(sid, videoId)
      logEvent.run(sid, videoId)
    }
    return ids.length
  })

  const affected = tx(studentIds)
  return { affected }
}

/** Clear a student's current active assignment. */
export function unassignStudent(studentId: number): void {
  const db = getDatabase()
  db.prepare('UPDATE assignments SET is_active = 0 WHERE student_id = ? AND is_active = 1').run(
    studentId
  )
}
