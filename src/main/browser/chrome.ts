import { join } from 'path'
import { existsSync, readFileSync } from 'fs'
import { getSetting } from '../services/settings'
import type { ChromeProfile } from '../../shared/types'

/**
 * Locate chrome.exe on this Windows machine. The admin can override the path in
 * Settings (browser_chrome_path); otherwise we probe the usual install dirs.
 */
export function findChromePath(): string | null {
  const override = (getSetting('browser_chrome_path') ?? '').trim()
  if (override && existsSync(override)) return override

  const candidates = [
    process.env['PROGRAMFILES'],
    process.env['PROGRAMFILES(X86)'],
    process.env['LOCALAPPDATA']
  ]
    .filter(Boolean)
    .map((base) => join(base as string, 'Google', 'Chrome', 'Application', 'chrome.exe'))

  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

/** Folder that holds Chrome's per-user data (profiles + Local State). */
function chromeUserDataDir(): string | null {
  const local = process.env['LOCALAPPDATA']
  if (!local) return null
  const dir = join(local, 'Google', 'Chrome', 'User Data')
  return existsSync(dir) ? dir : null
}

interface LocalStateInfoCache {
  [dir: string]: { name?: string; user_name?: string; gaia_name?: string; shortcut_name?: string }
}

/**
 * List the Chrome profiles installed for the current Windows user, reading the
 * display name and (when present) the signed-in Google account for each.
 * Returns an empty array if Chrome isn't installed or the file can't be read.
 */
export function listChromeProfiles(): ChromeProfile[] {
  const userData = chromeUserDataDir()
  if (!userData) return []
  const statePath = join(userData, 'Local State')
  if (!existsSync(statePath)) return []

  try {
    const raw = readFileSync(statePath, 'utf8')
    const parsed = JSON.parse(raw) as { profile?: { info_cache?: LocalStateInfoCache } }
    const cache = parsed.profile?.info_cache
    if (!cache) return []

    return Object.entries(cache)
      .map(([dir, info]) => ({
        dir,
        name: info.name || info.shortcut_name || info.gaia_name || dir,
        email: info.user_name && info.user_name.includes('@') ? info.user_name : null
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  } catch {
    return []
  }
}

/**
 * Work out which Chrome profile to use for a student email:
 *  1. an explicit admin mapping (browser_profile_map), else
 *  2. a profile whose Google account matches the student's email.
 * Returns null when nothing matches (admin must map it in Settings).
 */
export function resolveProfileDir(email: string): string | null {
  const key = email.trim().toLowerCase()
  if (!key) return null

  const map = readProfileMap()
  if (map[key]) return map[key]

  const match = listChromeProfiles().find((p) => p.email?.toLowerCase() === key)
  return match?.dir ?? null
}

/** The admin's saved email -> profile-directory mapping. */
export function readProfileMap(): Record<string, string> {
  try {
    const raw = getSetting('browser_profile_map')
    if (!raw) return {}
    const obj = JSON.parse(raw) as Record<string, string>
    return obj && typeof obj === 'object' ? obj : {}
  } catch {
    return {}
  }
}

/** A short human label for a profile directory (its display name if known). */
export function profileLabel(dir: string | null): string | null {
  if (!dir) return null
  const p = listChromeProfiles().find((x) => x.dir === dir)
  return p ? p.name : dir
}
