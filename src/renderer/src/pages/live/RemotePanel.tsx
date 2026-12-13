import { useEffect, useState } from 'react'
import type {
  PlayerCommand,
  RemoteCommandTarget,
  RemoteConnectionState,
  RemoteStudentView,
  VideoWithStats
} from '@shared/types'
import Button from '../../components/ui/Button'
import { Select } from '../../components/ui/Form'
import { fmtClock } from '../../lib/format'
import { useToast } from '../../context/Toast'

function stateBadge(s: RemoteStudentView): { label: string; cls: string } {
  if (!s.online) return { label: 'Offline', cls: 'bg-slate-200 text-slate-500' }
  switch (s.state) {
    case 'playing': return { label: 'Playing', cls: 'bg-emerald-100 text-emerald-700' }
    case 'paused': return { label: 'Paused', cls: 'bg-amber-100 text-amber-700' }
    case 'buffering': return { label: 'Buffering', cls: 'bg-sky-100 text-sky-700' }
    case 'ended': return { label: 'Ended', cls: 'bg-indigo-100 text-indigo-700' }
    case 'error': return { label: 'Error', cls: 'bg-red-100 text-red-700' }
    default: return { label: 'Ready', cls: 'bg-sky-100 text-sky-700' }
  }
}

export default function RemotePanel(): JSX.Element {
  const toast = useToast()
  const [remote, setRemote] = useState<RemoteConnectionState | null>(null)
  const [videos, setVideos] = useState<VideoWithStats[]>([])

  useEffect(() => {
    window.api.remoteGetState().then(setRemote).catch(() => {})
    window.api.listVideos().then(setVideos).catch(() => {})
    const off = window.api.onRemoteState(setRemote)
    return off
  }, [])

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const cmd = (target: RemoteCommandTarget, command: PlayerCommand): Promise<void> =>
    run(() => window.api.remoteCommand(target, command))

  if (!remote?.enabled) return <></>

  const students = remote.students ?? []
  const onlineCount = students.filter((s) => s.online).length

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-800">
          Remote students{' '}
          <span className="text-sm font-normal text-slate-500">
            · {onlineCount}/{students.length} online
          </span>
        </h2>
        <div className="flex items-center gap-2 text-sm">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${remote.connected ? 'bg-emerald-500' : 'bg-red-500'}`}
          />
          <span className="text-slate-500">{remote.connected ? 'Connected' : 'Disconnected'}</span>
          <Button size="sm" variant="secondary" onClick={() => run(() => window.api.remoteSyncRoster())}>
            Sync roster
          </Button>
        </div>
      </div>

      {remote.error && !remote.connected && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
          {remote.error}
        </div>
      )}

      {/* global remote controls */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <span className="self-center text-xs font-medium text-slate-500">Everyone remote:</span>
        <Button size="sm" onClick={() => cmd({ kind: 'all' }, { type: 'play' })} disabled={!remote.connected}>
          ▶ Play all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'all' }, { type: 'pause' })} disabled={!remote.connected}>
          ⏸ Pause all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'all' }, { type: 'restart' })} disabled={!remote.connected}>
          ⏮ Restart all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'all' }, { type: 'mute' })} disabled={!remote.connected}>
          🔇 Mute all
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'all' }, { type: 'unmute' })} disabled={!remote.connected}>
          🔊 Unmute all
        </Button>
      </div>

      {students.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-400">
          No remote students yet. They appear here after they sign in on their phones.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {students.map((s) => {
            const b = stateBadge(s)
            const pct = s.duration > 0 ? Math.min(100, (s.position / s.duration) * 100) : 0
            const disabled = !remote.connected || !s.online
            return (
              <div key={s.email} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3">
                <div className="flex items-center gap-2">
                  <span className={`inline-block h-2 w-2 rounded-full ${s.online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                  <span className="truncate font-medium text-slate-800">{s.name}</span>
                  {s.verified && (
                    <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      ✓ Verified
                    </span>
                  )}
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${b.cls}`}>{b.label}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="truncate">{s.email}</span>
                  {s.deviceType !== 'unknown' && <span>· {s.deviceType}</span>}
                  {s.online && !s.visible && <span className="text-amber-600">· screen hidden</span>}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full bg-brand-500" style={{ width: `${pct}%` }} />
                </div>
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{fmtClock(s.position)}</span>
                  <span>{fmtClock(s.duration)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" onClick={() => cmd({ kind: 'student', email: s.email }, { type: 'play' })} disabled={disabled}>▶</Button>
                  <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'student', email: s.email }, { type: 'pause' })} disabled={disabled}>⏸</Button>
                  <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'student', email: s.email }, { type: 'restart' })} disabled={disabled}>⏮</Button>
                  <Button size="sm" variant="secondary" onClick={() => cmd({ kind: 'student', email: s.email }, { type: 'mute' })} disabled={disabled}>🔇</Button>
                  <select
                    value=""
                    disabled={disabled}
                    onChange={(e) => {
                      if (e.target.value) run(() => window.api.remoteChangeVideo(s.email, Number(e.target.value)))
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
