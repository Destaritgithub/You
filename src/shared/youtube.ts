// Pure, dependency-free helpers for working with YouTube links.
// Kept in `shared` (no Electron/Node imports) so they can be unit-tested
// directly and reused by both the main process and the renderer.

const ID_PATTERN = /^[A-Za-z0-9_-]{11}$/
// Playlist ids are longer and start with PL/UU/FL/OL/RD/LL etc. Be permissive
// but reject obvious junk: letters, digits, _ and -, at least 12 chars.
const PLAYLIST_PATTERN = /^[A-Za-z0-9_-]{12,64}$/

const YT_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com'
])

/** True if the string is a syntactically valid 11-character YouTube video id. */
export function isValidYouTubeId(id: string | null | undefined): id is string {
  return !!id && ID_PATTERN.test(id)
}

/**
 * Extract the 11-character video id from any common YouTube link shape, or
 * return null if none can be found. Handles:
 *   - https://www.youtube.com/watch?v=ID (with any extra params)
 *   - https://youtu.be/ID
 *   - https://www.youtube.com/shorts/ID
 *   - https://www.youtube.com/embed/ID
 *   - https://www.youtube.com/live/ID
 *   - https://www.youtube.com/v/ID
 *   - m./music./-nocookie variants
 *   - a bare 11-char id
 */
export function parseYouTubeId(input: string | null | undefined): string | null {
  if (!input) return null
  const str = input.trim()
  if (str === '') return null

  // Someone may paste just the id.
  if (ID_PATTERN.test(str)) return str

  let url: URL
  try {
    url = new URL(str.includes('://') ? str : `https://${str}`)
  } catch {
    return null
  }

  const host = url.hostname.replace(/^www\./i, '').toLowerCase()
  const ok = (id: string | null): string | null => (isValidYouTubeId(id) ? id : null)

  if (host === 'youtu.be') {
    return ok(url.pathname.split('/').filter(Boolean)[0] ?? null)
  }

  if (YT_HOSTS.has(host)) {
    if (url.pathname === '/watch') return ok(url.searchParams.get('v'))

    const segs = url.pathname.split('/').filter(Boolean)
    if (segs.length >= 2 && ['embed', 'shorts', 'live', 'v', 'e'].includes(segs[0])) {
      return ok(segs[1])
    }
    // Fallback: a ?v= param on any youtube.com path.
    if (url.searchParams.get('v')) return ok(url.searchParams.get('v'))
  }

  return null
}

/** True if the string looks like a YouTube playlist id (PL…, UU…, etc.). */
export function isValidPlaylistId(id: string | null | undefined): id is string {
  return !!id && PLAYLIST_PATTERN.test(id)
}

/**
 * Extract a playlist id from a link's `list=` parameter (or a bare playlist id).
 * Returns null if none is present. Works for /playlist?list=… and for watch
 * URLs that also carry a list param.
 */
export function parseYouTubePlaylistId(input: string | null | undefined): string | null {
  if (!input) return null
  const str = input.trim()
  if (str === '') return null

  if (isValidPlaylistId(str) && !ID_PATTERN.test(str)) return str

  let url: URL
  try {
    url = new URL(str.includes('://') ? str : `https://${str}`)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^www\./i, '').toLowerCase()
  if (host === 'youtu.be' || YT_HOSTS.has(host)) {
    const list = url.searchParams.get('list')
    return isValidPlaylistId(list) ? list : null
  }
  return null
}

/** Canonical playlist URL for a playlist id. */
export function youtubePlaylistUrl(id: string): string {
  return `https://www.youtube.com/playlist?list=${id}`
}

export type ThumbnailQuality = 'default' | 'mqdefault' | 'hqdefault' | 'sddefault' | 'maxresdefault'

/** Build a thumbnail URL for a video id. */
export function youtubeThumbnail(id: string, quality: ThumbnailQuality = 'hqdefault'): string {
  return `https://i.ytimg.com/vi/${id}/${quality}.jpg`
}

/** Canonical watch URL for a video id (used as the oEmbed query and for storage). */
export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`
}
