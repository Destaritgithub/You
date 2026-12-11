// Pure helpers for tracking which parts of a video have been watched.
// A "range" is a [startSeconds, endSeconds] pair. The watched set is the union
// of all such ranges, merged so overlapping/adjacent pieces don't double-count
// (so seeking ahead or rewatching never inflates "% watched").

export type Range = [number, number]

/** Merge overlapping or touching ranges into a minimal, sorted set. */
export function mergeRanges(ranges: Range[]): Range[] {
  const valid = ranges.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0])
  const out: Range[] = []
  for (const [s, e] of valid) {
    const last = out[out.length - 1]
    // Touching (s <= last end) merges, so [0,1]+[1,2] -> [0,2].
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else out.push([s, e])
  }
  return out
}

/** Add a single interval to a set and return the newly merged set. */
export function addInterval(ranges: Range[], start: number, end: number): Range[] {
  if (!(end > start)) return mergeRanges(ranges)
  return mergeRanges([...ranges, [start, end]])
}

/** Total unique seconds covered by a set of ranges. */
export function coverage(ranges: Range[]): number {
  return mergeRanges(ranges).reduce((sum, [s, e]) => sum + (e - s), 0)
}

/** Percentage of `duration` that is covered (0-100, clamped). */
export function percentWatched(ranges: Range[], duration: number): number {
  if (!(duration > 0)) return 0
  return Math.min(100, (coverage(ranges) / duration) * 100)
}

/** Parse the JSON stored in watch_progress.watched_ranges into Range[]. */
export function parseRanges(json: string | null | undefined): Range[] {
  if (!json) return []
  try {
    const parsed = JSON.parse(json)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (r): r is Range =>
          Array.isArray(r) && r.length === 2 && typeof r[0] === 'number' && typeof r[1] === 'number'
      )
      .map(([s, e]) => [s, e] as Range)
  } catch {
    return []
  }
}

export function serializeRanges(ranges: Range[]): string {
  return JSON.stringify(mergeRanges(ranges).map(([s, e]) => [round(s), round(e)]))
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000
}
