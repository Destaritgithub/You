import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { getSetting, setSetting } from './settings'
import { ValidationError } from '../validation'

// Admin password hashing. The brief asked for bcrypt, but bcrypt is a native
// module this machine cannot compile (no C++ toolchain) — same reason we use
// sql.js instead of better-sqlite3. We use Node's built-in scrypt KDF instead:
// strong, salted, and zero extra dependencies. Format: scrypt$<saltHex>$<hashHex>.

const KEYLEN = 64

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, KEYLEN).toString('hex')
  return `scrypt$${salt}$${hash}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, hashHex] = parts
  const expected = Buffer.from(hashHex, 'hex')
  const actual = scryptSync(password, salt, expected.length)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function currentHash(): string {
  return getSetting('admin_password_hash') ?? ''
}

export interface AuthState {
  needsSetup: boolean
}

export function getAuthState(): AuthState {
  return { needsSetup: currentHash() === '' }
}

function validatePassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 4) {
    throw new ValidationError('Password must be at least 4 characters')
  }
  return password
}

/** First-run: set the admin password. Fails if one already exists. */
export function setupPassword(password: string): void {
  if (currentHash() !== '') throw new ValidationError('A password is already set')
  setSetting('admin_password_hash', hashPassword(validatePassword(password)))
}

/** Verify a login attempt. Throws on a wrong password. */
export function login(password: string): void {
  const hash = currentHash()
  if (hash === '') throw new ValidationError('No password set yet')
  if (!verifyPassword(String(password ?? ''), hash)) {
    throw new ValidationError('Incorrect password')
  }
}

export function changePassword(oldPassword: string, newPassword: string): void {
  login(oldPassword) // verifies the current password
  setSetting('admin_password_hash', hashPassword(validatePassword(newPassword)))
}
