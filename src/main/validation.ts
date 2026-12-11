// Small, dependency-free validators used by IPC handlers. Every value that
// crosses from the renderer into the main process is checked here before it
// touches the database.

export class ValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationError'
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ValidationError(message)
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Normalise and validate a required, non-empty string with a max length. */
export function reqString(value: unknown, field: string, max = 500): string {
  assert(typeof value === 'string', `${field} is required`)
  const trimmed = (value as string).trim()
  assert(trimmed.length > 0, `${field} cannot be empty`)
  assert(trimmed.length <= max, `${field} is too long (max ${max} characters)`)
  return trimmed
}

/** Optional string -> trimmed string or null. */
export function optString(value: unknown, field: string, max = 1000): string | null {
  if (value === undefined || value === null || value === '') return null
  assert(typeof value === 'string', `${field} must be text`)
  const trimmed = (value as string).trim()
  if (trimmed === '') return null
  assert(trimmed.length <= max, `${field} is too long (max ${max} characters)`)
  return trimmed
}

export function reqEmail(value: unknown, field = 'Email'): string {
  const s = reqString(value, field, 254).toLowerCase()
  assert(EMAIL_RE.test(s), `${field} is not a valid email address`)
  return s
}

export function isEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim().toLowerCase())
}

/** A positive integer id. */
export function reqId(value: unknown, field = 'id'): number {
  assert(
    typeof value === 'number' && Number.isInteger(value) && value > 0,
    `${field} must be a positive integer`
  )
  return value as number
}

/** Optional id -> number or null. */
export function optId(value: unknown, field = 'id'): number | null {
  if (value === undefined || value === null) return null
  return reqId(value, field)
}

export function reqBool(value: unknown, field: string): boolean {
  assert(typeof value === 'boolean', `${field} must be true or false`)
  return value as boolean
}

export function reqIdArray(value: unknown, field = 'ids'): number[] {
  assert(Array.isArray(value), `${field} must be a list`)
  return (value as unknown[]).map((v, i) => reqId(v, `${field}[${i}]`))
}
