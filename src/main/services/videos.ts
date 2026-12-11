import { getDatabase } from '../db'
import { ValidationError } from '../validation'
import {
  parseYouTubeId,
  youtubeThumbnail,
  youtubeWatchUrl
} from '../../shared/youtube'
import type { Video, VideoWithStats, YouTubeResolveResult } from '../../shared/types'

interface OEmbedResponse {
  title?: string
  thumbnail_url?: string
  author_name?: string
}

/** Fetch YouTube oEmbed metadata for a video id (title, thumbnail, author). */
async function fetchOEmbed(id: string): Promise<OEmbedResponse | null> {
  const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    youtubeWatchUrl(id)
  )}&format=json`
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

/**
 * Validate a pasted link and gather display metadata. Does not save anything.
 * Throws ValidationError if the link is not a recognisable YouTube video.
 */
export async function resolveYouTube(url: string): Promise<YouTubeResolveResult> {
  const id = parseYouTubeId(url)
  if (!id) {
    throw new ValidationError(
      'That does not look like a YouTube video link. Paste a watch, youtu.be, shorts or embed URL.'
    )
  }
  const meta = await fetchOEmbed(id)
  return {
    youtube_id: id,
    youtube_url: youtubeWatchUrl(id),
    title: meta?.title ?? null,
    thumbnail_url: meta?.thumbnail_url ?? youtubeThumbnail(id),
    author_name: meta?.author_name ?? null,
    metadataAvailable: meta !== null
  }
}

function getVideo(id: number): Video {
  const db = getDatabase()
  const row = db.prepare('SELECT * FROM videos WHERE id = ?').get<Video>(id)
  if (!row) throw new ValidationError('Video not found')
  return row
}

/** Add a video from a pasted link. Re-uses an existing row with the same id. */
export async function addVideo(url: string): Promise<Video> {
  const db = getDatabase()
  const resolved = await resolveYouTube(url)

  const existing = db
    .prepare('SELECT * FROM videos WHERE youtube_id = ?')
    .get<Video>(resolved.youtube_id)
  if (existing) return existing

  const title = resolved.title ?? `YouTube video ${resolved.youtube_id}`
  const res = db
    .prepare(
      `INSERT INTO videos (title, youtube_url, youtube_id, duration_seconds, thumbnail_url)
       VALUES (?, ?, ?, NULL, ?)`
    )
    .run(title, resolved.youtube_url, resolved.youtube_id, resolved.thumbnail_url)
  return getVideo(Number(res.lastInsertRowid))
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
