import { getDatabase } from '../db'
import { ValidationError, reqString, optString } from '../validation'
import type { Group, GroupInput, GroupWithCount } from '../../shared/types'

/** Translate a SQLite UNIQUE violation into a friendly message. */
function rethrowUnique(err: unknown, message: string): never {
  if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) {
    throw new ValidationError(message)
  }
  throw err
}

export function listGroups(): GroupWithCount[] {
  const db = getDatabase()
  return db
    .prepare(
      `SELECT g.id, g.name, g.description,
              COUNT(s.id) AS student_count
         FROM groups g
         LEFT JOIN students s ON s.group_id = g.id
        GROUP BY g.id
        ORDER BY g.name COLLATE NOCASE`
    )
    .all<GroupWithCount>()
}

function getGroup(id: number): Group {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM groups WHERE id = ?').get<Group>(id)
  if (!row) throw new ValidationError('Group not found')
  return row
}

export function createGroup(input: GroupInput): Group {
  const db = getDatabase()
  const name = reqString(input.name, 'Group name', 100)
  const description = optString(input.description, 'Description')
  try {
    const res = db.prepare('INSERT INTO groups (name, description) VALUES (?, ?)').run(name, description)
    return getGroup(Number(res.lastInsertRowid))
  } catch (err) {
    rethrowUnique(err, 'A group with this name already exists')
  }
}

export function updateGroup(id: number, input: GroupInput): Group {
  const db = getDatabase()
  getGroup(id) // ensures it exists
  const name = reqString(input.name, 'Group name', 100)
  const description = optString(input.description, 'Description')
  try {
    db.prepare('UPDATE groups SET name = ?, description = ? WHERE id = ?').run(name, description, id)
  } catch (err) {
    rethrowUnique(err, 'A group with this name already exists')
  }
  return getGroup(id)
}

export function deleteGroup(id: number): void {
  const db = getDatabase()
  // Students in this group keep their records; their group_id becomes NULL
  // (ON DELETE SET NULL in the schema).
  db.prepare('DELETE FROM groups WHERE id = ?').run(id)
}

/** Find a group by name (case-insensitive) or create it. Used by bulk import. */
export function findOrCreateGroupByName(name: string): { group: Group; created: boolean } {
  const db = getDatabase()
  const existing = db
    .prepare('SELECT * FROM groups WHERE name = ? COLLATE NOCASE')
    .get<Group>(name)
  if (existing) return { group: existing, created: false }
  return { group: createGroup({ name }), created: true }
}
