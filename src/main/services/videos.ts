import { getDatabase } from '../db'
import { ValidationError } from '../validation'
import {
  parseYouTubeId,
  parseYouTubePlaylistId,
  youtubeThumbnail,
  youtubeWatchUrl,
  youtubePlaylistUrl,
  isValidYouTubeId
} from '../../shared/youtube'
import type { Video, VideoWithStats, YouTubeResolveResult } from '../../shared/types'

interface OEmbedResponse {
  title?: string
  thumbnail_url?: string
  author_name?: string
}

/** Fetch YouTube oEmbed metadata for a watch/playlist URL (title, thumbnail). */
async function fetchOEmbedUrl(url: string): Promise<OEmbedResponse | null> {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const res = await fetch(endpoint, { signal: controller.signal })
    if (!res.ok) return null // 401/403/404 => private, removed or not embeddable
    return (await res.json()) as OEmbedResponse
  } catch {
    // Offline or network error — fall back to generated values.
    return null
  } finally {
    clearTimeout(timer)
  }
}

const fetchOEmbed = (id: string): Promise<OEmbedResponse | null> =>
  fetchOEmbedUrl(youtubeWatchUrl(id))

/**
 * Validate a pasted link and gather display metadata. Does not save anything.
 * Accepts a single video OR a playlist link. A pure playlist link (no video id)
 * resolves as kind='playlist'. Throws if neither can be recognised.
 */
export async function resolveYouTube(url: string): Promise<YouTubeResolveResult> {
  const id = parseYouTubeId(url)
  const playlistId = parseYouTubePlaylistId(url)

  // A playlist link with no single video -> resolve the whole playlist.
  if (!id && playlistId) {
    const meta = await fetchOEmbedUrl(youtubePlaylistUrl(playlistId))
    return {
      youtube_id: playlistId,
      youtube_url: youtubePlaylistUrl(playlistId),
      title: meta?.title ?? null,
      thumbnail_url: meta?.thumbnail_url ?? null,
      author_name: meta?.author_name ?? null,
      kind: 'playlist',
      metadataAvailable: meta !== null
    }
  }

  if (!id) {
    throw new ValidationError(
      'That does not look like a YouTube link. Paste a video link (watch, youtu.be, shorts) or a playlist link (…/playlist?list=…).'
    )
  }
  const meta = await fetchOEmbed(id)
  return {
    youtube_id: id,
    youtube_url: youtubeWatchUrl(id),
    title: meta?.title ?? null,
    thumbnail_url: meta?.thumbnail_url ?? youtubeThumbnail(id),
    author_name: meta?.author_name ?? null,
    kind: 'video',
    metadataAvailable: meta !== null
  }
}

function getVideo(id: number): Video {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM videos WHERE id = ?').get<Video>(id)
  if (!row) throw new ValidationError('Video not found')
  return row
}

/**
 * Add a video or playlist from a pasted link. Re-uses an existing row with the
 * same id (dedup by youtube_id, which holds the playlist id for playlists).
 */
export async function addVideo(url: string): Promise<Video> {
  const db = getDatabase()
  const resolved = await resolveYouTube(url)

  const existing = db
    .prepare('SELECT * FROM videos WHERE youtube_id = ?')
    .get<Video>(resolved.youtube_id)
  if (existing) return existing

  const isPlaylist = resolved.kind === 'playlist'
  const title =
    resolved.title ?? (isPlaylist ? `YouTube playlist` : `YouTube video ${resolved.youtube_id}`)
  const res = db
    .prepare(
      `INSERT INTO videos (title, youtube_url, youtube_id, duration_seconds, thumbnail_url, kind, playlist_id)
       VALUES (?, ?, ?, NULL, ?, ?, ?)`
    )
    .run(
      title,
      resolved.youtube_url,
      resolved.youtube_id,
      resolved.thumbnail_url,
      resolved.kind,
      isPlaylist ? resolved.youtube_id : null
    )
  return getVideo(Number(res.lastInsertRowid))
}

/**
 * Return the videos-table id for a played video id, creating a minimal row if
 * the video isn't in the library yet. Used while a playlist plays so each
 * video that comes up gets its own watch-time row in Reports. The title is a
 * placeholder, enriched from oEmbed in the background.
 */
export function ensureVideoDbId(youtubeId: string): number | null {
  if (!isValidYouTubeId(youtubeId)) return null
  const db = getDatabase()
  const existing = db
    .prepare('SELECT id FROM videos WHERE youtube_id = ?')
    .get<{ id: number }>(youtubeId)
  if (existing) return existing.id

  const id = Number(
    db
      .prepare(
        `INSERT INTO videos (title, youtube_url, youtube_id, duration_seconds, thumbnail_url, kind, playlist_id)
         VALUES (?, ?, ?, NULL, ?, 'video', NULL)`
      )
      .run(
        `YouTube video ${youtubeId}`,
        youtubeWatchUrl(youtubeId),
        youtubeId,
        youtubeThumbnail(youtubeId)
      ).lastInsertRowid
  )
  // Fire-and-forget: replace the placeholder title with the real one.
  void fetchOEmbed(youtubeId).then((meta) => {
    if (meta?.title) {
      try {
        getDatabase().prepare('UPDATE videos SET title = ? WHERE id = ?').run(meta.title, id)
      } catch {
        /* ignore */
      }
    }
  })
  return id
}

export function listVideos(): VideoWithStats[] {
  const db = getDatabase()
  return db
    .prepare(
      `SELECT v.*,
              (SELECT COUNT(*) FROM assignments a
                WHERE a.video_id = v.id AND a.is_active = 1) AS assigned_count
         FROM videos v
        ORDER BY v.created_at DESC, v.id DESC`
    )
    .all<VideoWithStats>()
}

export function deleteVideo(id: number): void {
  const db = getDatabase()
  // Assignments and watch_sessions for this video cascade-delete; events keep
  // their row with video_id set to NULL (per schema FKs).
  db.prepare('DELETE FROM videos WHERE id = ?').run(id)
}
