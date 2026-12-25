import { getDatabase } from '../db'
import type { Setting } from '../../shared/types'

export function getAllSettings(): Setting[] {
  return getDatabase().prepare('SELECT key, value FROM settings ORDER BY key').all<Setting>()
}

export function getSetting(key: string): string | null {
  const row = getDatabase()
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get<{ value: string }>(key)
  return row?.value ?? null
}

export function getIntSetting(key: string, fallback: number): number {
  const v = getSetting(key)
  const n = v === null ? NaN : Number(v)
  return Number.isFinite(n) ? n : fallback
}

export function getBoolSetting(key: string, fallback = false): boolean {
  const v = getSetting(key)
  if (v === null) return fallback
  return v === '1' || v.toLowerCase() === 'true'
}

export function setSetting(key: string, value: string): void {
  getDatabase()
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(key, value)
}

import { ValidationError } from '../validation'

// Only these keys may be changed from the UI, each with its own rule. The admin
// password hash is intentionally excluded (it is managed by the auth service).
const clampInt = (v: unknown, lo: number, hi: number): string => {
  const n = Math.round(Number(v))
  if (!Number.isFinite(n) || n < lo || n > hi) {
    throw new ValidationError(`Value must be a number between ${lo} and ${hi}`)
  }
  return String(n)
}
const oneOf = (v: unknown, allowed: string[]): string => {
  if (typeof v !== 'string' || !allowed.includes(v)) {
    throw new ValidationError(`Value must be one of: ${allowed.join(', ')}`)
  }
  return v
}

const SETTING_RULES: Record<string, (v: unknown) => string> = {
  default_volume: (v) => clampInt(v, 0, 100),
  heartbeat_interval_seconds: (v) => clampInt(v, 1, 120),
  completion_threshold_percent: (v) => clampInt(v, 1, 100),
  resume_from_last_position: (v) => oneOf(String(v), ['0', '1']),
  theme: (v) => oneOf(v, ['light', 'dark']),
  language: (v) => oneOf(v, ['en', 'am']),
  // Remote Students (R4)
  remote_enabled: (v) => oneOf(String(v), ['0', '1']),
  remote_server_url: (v) => {
    const s = String(v ?? '').trim()
    if (s === '') return ''
    if (!/^https?:\/\/.+/i.test(s)) throw new ValidationError('Server URL must start with http:// or https://')
    return s.replace(/\/+$/, '') // drop trailing slashes
  },
  remote_admin_token: (v) => String(v ?? ''),
  // Lab browsers (Chrome per student)
  browser_low_quality: (v) => oneOf(String(v), ['0', '1']),
  browser_open_mode: (v) => oneOf(String(v), ['managed', 'youtube']),
  browser_chrome_path: (v) => String(v ?? '').trim()
}

/** Validate + persist a single user-editable setting. */
export function updateSetting(key: unknown, value: unknown): void {
  if (typeof key !== 'string' || !(key in SETTING_RULES)) {
    throw new ValidationError('That setting cannot be changed')
  }
  setSetting(key, SETTING_RULES[key](value))
}
