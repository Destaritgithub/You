import { getDatabase } from '../db'
import { ValidationError, reqString, optString, reqEmail, optId } from '../validation'
import type {
  Student,
  StudentInput,
  StudentFilter,
  StudentWithGroup
} from '../../shared/types'

function rethrowUnique(err: unknown): never {
  if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) {
    throw new ValidationError('A student with this email already exists')
  }
  throw err
}

const SELECT_WITH_GROUP = `
  SELECT s.*, g.name AS group_name
    FROM students s
    LEFT JOIN groups g ON g.id = s.group_id`

export function listStudents(filter: StudentFilter = {}): StudentWithGroup[] {
  const db = getDatabase()
  const where: string[] = []
  const params: unknown[] = []

  if (filter.search && filter.search.trim() !== '') {
    where.push('(s.full_name LIKE ? COLLATE NOCASE OR s.email LIKE ? COLLATE NOCASE)')
    const like = `%${filter.search.trim()}%`
    params.push(like, like)
  }
  if (filter.groupId === 'none') {
    where.push('s.group_id IS NULL')
  } else if (typeof filter.groupId === 'number') {
    where.push('s.group_id = ?')
    params.push(filter.groupId)
  }
  if (filter.activeOnly) {
    where.push('s.is_active = 1')
  }

  const sql =
    SELECT_WITH_GROUP +
    (where.length ? ` WHERE ${where.join(' AND ')}` : '') +
    ' ORDER BY s.full_name COLLATE NOCASE'
  return db.prepare(sql).all<StudentWithGroup>(...params)
}

export function getStudent(id: number): StudentWithGroup | null {
  const db = getDatabase()
  return db.prepare(`${SELECT_WITH_GROUP} WHERE s.id = ?`).get<StudentWithGroup>(id) ?? null
}

function requireStudent(id: number): Student {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM students WHERE id = ?').get<Student>(id)
  if (!row) throw new ValidationError('Student not found')
  return row
}

/** Validate a student input, checking the group exists if one is given. */
function validateInput(input: StudentInput): {
  full_name: string
  email: string
  phone: string | null
  group_id: number | null
  notes: string | null
  is_active: number
  self_registered: number
} {
  const db = getDatabase()
  const full_name = reqString(input.full_name, 'Full name', 200)
  const email = reqEmail(input.email)
  const phone = optString(input.phone, 'Phone', 50)
  const group_id = optId(input.group_id, 'group_id')
  const notes = optString(input.notes, 'Notes', 2000)
  if (group_id !== null) {
    const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(group_id)
    if (!exists) throw new ValidationError('The selected group does not exist')
  }
  const is_active = input.is_active === undefined ? 1 : input.is_active ? 1 : 0
  const self_registered = input.self_registered ? 1 : 0
  return { full_name, email, phone, group_id, notes, is_active, self_registered }
}

export function createStudent(input: StudentInput): Student {
  const db = getDatabase()
  const v = validateInput(input)
  try {
    const res = db
      .prepare(
        `INSERT INTO students (full_name, email, phone, group_id, notes, is_active, self_registered)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(v.full_name, v.email, v.phone, v.group_id, v.notes, v.is_active, v.self_registered)
    return requireStudent(Number(res.lastInsertRowid))
  } catch (err) {
    rethrowUnique(err)
  }
}

export function updateStudent(id: number, input: StudentInput): Student {
  const db = getDatabase()
  requireStudent(id)
  const v = validateInput(input)
  try {
    db.prepare(
      `UPDATE students
          SET full_name = ?, email = ?, phone = ?, group_id = ?, notes = ?, is_active = ?
        WHERE id = ?`
    ).run(v.full_name, v.email, v.phone, v.group_id, v.notes, v.is_active, id)
    return requireStudent(id)
  } catch (err) {
    rethrowUnique(err)
  }
}

export function setStudentActive(id: number, active: boolean): void {
  const db = getDatabase()
  requireStudent(id)
  db.prepare('UPDATE students SET is_active = ? WHERE id = ?').run(active ? 1 : 0, id)
}

export function deleteStudent(id: number): void {
  const db = getDatabase()
  // Related assignments, sessions, progress and events cascade-delete (FK).
  db.prepare('DELETE FROM students WHERE id = ?').run(id)
}

export function assignStudentsToGroup(studentIds: number[], groupId: number | null): void {
  const db = getDatabase()
  if (groupId !== null) {
    const exists = db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId)
    if (!exists) throw new ValidationError('The selected group does not exist')
  }
  const update = db.prepare('UPDATE students SET group_id = ? WHERE id = ?')
  const tx = db.transaction((ids: number[]) => {
    for (const sid of ids) update.run(groupId, sid)
  })
  tx(studentIds)
}
