import { readFileSync } from 'fs'
import { basename } from 'path'
import { dialog, BrowserWindow } from 'electron'
import * as XLSX from 'xlsx'
import { getDatabase } from '../db'
import { isEmail } from '../validation'
import { findOrCreateGroupByName } from './groups'
import type { ImportPreview, ImportRow, ImportResult } from '../../shared/types'

// Map many possible header spellings to our four canonical columns.
function normaliseHeader(h: string): string {
  return h.toLowerCase().replace(/[\s_-]+/g, '')
}
const HEADER_ALIASES: Record<string, 'full_name' | 'email' | 'phone' | 'group'> = {
  fullname: 'full_name',
  name: 'full_name',
  studentname: 'full_name',
  email: 'email',
  emailaddress: 'email',
  mail: 'email',
  phone: 'phone',
  phonenumber: 'phone',
  mobile: 'phone',
  tel: 'phone',
  group: 'group',
  groupname: 'group',
  class: 'group',
  classname: 'group'
}

interface ColumnMap {
  full_name: number
  email: number
  phone: number
  group: number
}

function detectColumns(headerRow: unknown[]): ColumnMap {
  const map: ColumnMap = { full_name: -1, email: -1, phone: -1, group: -1 }
  headerRow.forEach((cell, index) => {
    if (typeof cell !== 'string' && typeof cell !== 'number') return
    const key = HEADER_ALIASES[normaliseHeader(String(cell))]
    if (key && map[key] === -1) map[key] = index
  })
  return map
}

function cellString(row: unknown[], index: number): string {
  if (index < 0) return ''
  const v = row[index]
  if (v === undefined || v === null) return ''
  return String(v).trim()
}

/**
 * Open a file picker and parse the chosen CSV/XLSX into validated rows.
 * Returns null if the user cancels the dialog.
 */
export async function importStudentsPreview(
  parent: BrowserWindow | null
): Promise<ImportPreview | null> {
  const options = {
    title: 'Choose a student list (CSV or Excel)',
    properties: ['openFile' as const],
    filters: [
      { name: 'Spreadsheets', extensions: ['csv', 'xlsx', 'xls'] },
      { name: 'All files', extensions: ['*'] }
    ]
  }
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null

  const filePath = result.filePaths[0]
  const buf = readFileSync(filePath)
  const workbook = XLSX.read(buf, { type: 'buffer' })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false })

  const preview: ImportPreview = {
    fileName: basename(filePath),
    rows: [],
    totalValid: 0,
    totalInvalid: 0,
    totalDuplicate: 0
  }
  if (matrix.length === 0) return preview

  const columns = detectColumns(matrix[0])
  // If no recognisable header was found, assume a fixed column order and treat
  // row 0 as data: full_name, email, phone, group.
  const hasHeader = columns.full_name !== -1 || columns.email !== -1
  const cols: ColumnMap = hasHeader ? columns : { full_name: 0, email: 1, phone: 2, group: 3 }
  const dataRows = hasHeader ? matrix.slice(1) : matrix

  // Existing emails in the database (lowercased) for duplicate detection.
  const db = getDatabase()
  const existing = new Set(
    db.prepare('SELECT email FROM students').all<{ email: string }>().map((r) => r.email.toLowerCase())
  )
  const seenInFile = new Set<string>()

  dataRows.forEach((raw, i) => {
    const full_name = cellString(raw, cols.full_name)
    const emailRaw = cellString(raw, cols.email)
    const email = emailRaw.toLowerCase()
    const phone = cellString(raw, cols.phone) || null
    const group = cellString(raw, cols.group) || null

    // Skip completely blank rows.
    if (!full_name && !emailRaw && !phone && !group) return

    const errors: string[] = []
    if (!full_name) errors.push('Missing full name')
    if (!emailRaw) errors.push('Missing email')
    else if (!isEmail(emailRaw)) errors.push('Invalid email')

    const duplicateInDb = !!email && existing.has(email)
    const duplicateInFile = !!email && seenInFile.has(email)
    if (email) seenInFile.add(email)

    const valid = errors.length === 0
    const row: ImportRow = {
      row: i + 1,
      full_name,
      email: emailRaw,
      phone,
      group,
      errors,
      duplicateInFile,
      duplicateInDb,
      valid
    }
    preview.rows.push(row)

    if (!valid) preview.totalInvalid++
    else if (duplicateInDb || duplicateInFile) preview.totalDuplicate++
    else preview.totalValid++
  })

  return preview
}

/**
 * Insert the importable rows. Re-validates everything here (never trusts the
 * renderer): rows with errors or duplicate emails are skipped.
 */
export function importStudentsCommit(rows: ImportRow[]): ImportResult {
  const db = getDatabase()
  let inserted = 0
  let skipped = 0
  let groupsCreated = 0

  const existing = new Set(
    db.prepare('SELECT email FROM students').all<{ email: string }>().map((r) => r.email.toLowerCase())
  )
  const insert = db.prepare(
    'INSERT INTO students (full_name, email, phone, group_id) VALUES (?, ?, ?, ?)'
  )

  const tx = db.transaction((list: ImportRow[]) => {
    for (const r of list) {
      const name = (r.full_name ?? '').trim()
      const email = (r.email ?? '').trim().toLowerCase()
      if (!name || !email || !isEmail(email) || existing.has(email)) {
        skipped++
        continue
      }
      let groupId: number | null = null
      if (r.group && r.group.trim() !== '') {
        const { group, created } = findOrCreateGroupByName(r.group.trim())
        groupId = group.id
        if (created) groupsCreated++
      }
      insert.run(name, email, (r.phone ?? '')?.toString().trim() || null, groupId)
      existing.add(email)
      inserted++
    }
  })
  tx(rows)

  return { inserted, skipped, groupsCreated }
}
