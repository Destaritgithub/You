// Small formatting helpers shared across the reporting UI.

/** Seconds -> clock string: "1:05:09" (with hours) or "5:09" (under an hour). */
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}

/** Seconds -> friendly duration: "2.5 h" / "45 min" / "30 sec". */
export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0))
  if (s >= 3600) return `${(s / 3600).toFixed(1)} h`
  if (s >= 60) return `${Math.round(s / 60)} min`
  return `${s} sec`
}

/**
 * The DB stores timestamps as UTC "YYYY-MM-DD HH:MM:SS". Parse as UTC and show
 * in the admin's local time. Returns "—" for empty values.
 */
export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const iso = value.includes('T') ? value : value.replace(' ', 'T') + 'Z'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleString()
}

/** Today's date as YYYY-MM-DD (local). */
export function todayISO(): string {
  const d = new Date()
  const off = d.getTimezoneOffset()
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10)
}
