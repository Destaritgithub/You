import { useEffect, useState } from 'react'
import type {
  BrowserSessionView,
  LabBrowserState,
  PlayerCommand,
  VideoWithStats
} from '@shared/types'
import Button from '../../components/ui/Button'
import { fmtClock } from '../../lib/format'
import { useToast } from '../../context/Toast'

function stateBadge(s: BrowserSessionView): { label: string; cls: string } {
  if (!s.online) return { label: 'Not open', cls: 'bg-slate-200 text-slate-500' }
  switch (s.state) {
    case 'playing': return { label: 'Playing', cls: 'bg-emerald-100 text-emerald-700' }
    case 'paused': return { label: 'Paused', cls: 'bg-amber-100 text-amber-700' }
    case 'buffering': return { label: 'Buffering', cls: 'bg-sky-100 text-sky-700' }
    case 'ended': return { label: 'Ended', cls: 'bg-indigo-100 text-indigo-700' }
    case 'error': return { label: 'Error', cls: 'bg-red-100 text-red-700' }
    default: return { label: 'Ready', cls: 'bg-sky-100 text-sky-700' }
  }
}

export default function LabBrowserPanel(): JSX.Element {
  const toast = useToast()
  const [state, setState] = useState<LabBrowserState | null>(null)
  const [videos, setVideos] = useState<VideoWithStats[]>([])

  useEffect(() => {
    window.api.browserGetState().then(setState).catch(() => {})
    window.api.listVideos().then(setVideos).catch(() => {})
    const off = window.api.onBrowserState(setState)
    return off
  }, [])

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const cmdAll = (command: PlayerCommand): Promise<void> =>
    run(() => window.api.browserCommandAll(command))
  const cmd = (studentId: number, command: PlayerCommand): Promise<void> =>
    run(() => window.api.browserCommand(studentId, command))

  if (!state) return <></>

  const students = state.students
  const onlineCount = students.filter((s) => s.online).length
  const mappedCount = students.filter((s) => s.profileDir).length

  const launch = (studentId: number): Promise<void> =>
    run(() => window.api.browserLaunch(studentId))
  const launchAll = (): Promise<void> =>
    run(async () => {
      const r = await window.api.browserLaunchActive()
      toast.success(
        `Opened ${r.launched} Chrome window(s)` + (r.skipped ? `, skipped ${r.skipped} (no profile)` : '')
      )
    })

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-800">
          Lab browsers (Chrome){' '}
          <span className="text-sm font-normal text-slate-500">
            · {onlineCount}/{students.length} open
          </span>
        </h2>
        <Button size="sm" onClick={launchAll} disabled={mappedCount === 0}>
          Open all in Chrome
        </Button>
      </div>

      {state.openMode === 'youtube' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          Direct YouTube mode is on (Settings → Lab browsers): “Open in Chrome” loads the real
          YouTube page in each student’s account. Playback control and watch-time tracking are off
          while in this mode.
        </div>
      )}

      {!state.chromeFound && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          Google Chrome was not found on this PC. Install Chrome, or set its path in Settings → Lab
          browsers.
        </div>
      )}
      {state.chromeFound && mappedCount === 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          No students are mapped to a Chrome profile yet. Go to Settings → Lab browsers to map each
          student to their profile.
        </div>
      )}

      {/* global controls */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <span className="self-center text-xs font-medium text-slate-500">Everyone (Chrome):</span>
        <Button size="sm" onClick={() => cmdAll({ type: 'play' })} disabled={onlineCount === 0}>
          ▶ Play all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmdAll({ type: 'pause' })} disabled={onlineCount === 0}>
          ⏸ Pause all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmdAll({ type: 'restart' })} disabled={onlineCount === 0}>
          ⏮ Restart all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmdAll({ type: 'mute' })} disabled={onlineCount === 0}>
          🔇 Mute all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmdAll({ type: 'unmute' })} disabled={onlineCount === 0}>
          🔊 Unmute all
        </Button>
      </div>

      {students.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-400">
          No active students. Add students and assign a video first.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {students.map((s) => {
            const b = stateBadge(s)
            const pct = s.duration > 0 ? Math.min(100, (s.position / s.duration) * 100) : 0
            const disabled = !s.online
            return (
              <div key={s.studentId} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-2">
                  <span className={`inline-block h-2 w-2 rounded-full ${s.online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                  <span className="truncate font-medium text-slate-800">{s.name}</span>
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${b.cls}`}>{b.label}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="truncate">{s.email}</span>
                </div>
                <div className="text-[11px]">
                  {s.profileDir ? (
                    <span className="text-slate-500">Chrome profile: {s.profileLabel}</span>
                  ) : (
                    <span className="text-amber-600">No Chrome profile mapped (see Settings)</span>
                  )}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-brand-500" style={{ width: `${pct}%` }} />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{fmtClock(s.position)}</span>
                  <span>{fmtClock(s.duration)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="secondary" onClick={() => launch(s.studentId)} disabled={!s.profileDir}>
                    Open in Chrome
                  </Button>
                  <Button size="sm" onClick={() => cmd(s.studentId, { type: 'play' })} disabled={disabled}>▶</Button>
                  <Button size="sm" variant="secondary" onClick={() => cmd(s.studentId, { type: 'pause' })} disabled={disabled}>⏸</Button>
                  <Button size="sm" variant="secondary" onClick={() => cmd(s.studentId, { type: 'restart' })} disabled={disabled}>⏮</Button>
                  <select
                    value=""
                    disabled={disabled}
                    onChange={(e) => {
                      if (e.target.value) run(() => window.api.browserChangeVideo(s.studentId, Number(e.target.value)))
                      e.target.value = ''
                    }}
                    className="ml-auto max-w-[150px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600"
                  >
                    <option value="">Change video…</option>
                    {videos.map((v) => (
                      <option key={v.id} value={v.id}>{v.title}</option>
                    ))}
                  </select>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
