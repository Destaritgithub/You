import { useEffect, useState } from 'react'
import type {
  PlayerCommand,
  PlayerStateName,
  PlayerStatus,
  VideoWithStats
} from '@shared/types'
import { youtubeThumbnail } from '@shared/youtube'
import Button from '../../components/ui/Button'

interface CardStudent {
  studentId: number
  name: string
  email: string
  state: PlayerStateName
  videoId: string | null
}

interface Props {
  student: CardStudent
  status: PlayerStatus | undefined
  videos: VideoWithStats[]
  disabled: boolean
  audioFocused: boolean
  onCommand: (studentId: number, command: PlayerCommand) => void
  onChangeVideo: (studentId: number, videoDbId: number) => void
  onAudioFocus: (studentId: number) => void
}

const STATE_STYLE: Record<PlayerStateName, string> = {
  loading: 'bg-slate-200 text-slate-600',
  'no-video': 'bg-slate-200 text-slate-500',
  cued: 'bg-sky-100 text-sky-700',
  ready: 'bg-sky-100 text-sky-700',
  unstarted: 'bg-sky-100 text-sky-700',
  playing: 'bg-emerald-100 text-emerald-700',
  paused: 'bg-amber-100 text-amber-700',
  buffering: 'bg-sky-100 text-sky-700',
  ended: 'bg-indigo-100 text-indigo-700',
  error: 'bg-red-100 text-red-700'
}
const STATE_LABEL: Record<PlayerStateName, string> = {
  loading: 'Loading',
  'no-video': 'No video',
  cued: 'Ready',
  ready: 'Ready',
  unstarted: 'Ready',
  playing: 'Playing',
  paused: 'Paused',
  buffering: 'Buffering',
  ended: 'Ended',
  error: 'Error'
}

function fmt(s: number): string {
  s = Math.max(0, Math.floor(s || 0))
  const m = Math.floor(s / 60)
  const sec = s % 60
  return `${m}:${sec < 10 ? '0' : ''}${sec}`
}

export default function StudentCard({
  student,
  status,
  videos,
  disabled,
  audioFocused,
  onCommand,
  onChangeVideo,
  onAudioFocus
}: Props): JSX.Element {
  const state = status?.state ?? student.state
  const position = status?.position ?? 0
  const duration = status?.duration ?? 0
  const muted = status?.muted ?? false
  const videoId = status?.videoId ?? student.videoId
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0

  const [vol, setVol] = useState<number>(status?.volume ?? 100)
  const [seek, setSeek] = useState('')

  // Keep the slider in sync with the live value unless the user is dragging.
  useEffect(() => {
    if (status && typeof status.volume === 'number') setVol(status.volume)
  }, [status?.volume])

  const cmd = (c: PlayerCommand): void => onCommand(student.studentId, c)

  const doSeek = (): void => {
    const parts = seek.split(':').map((p) => Number(p.trim()))
    let seconds = 0
    if (parts.length === 2) seconds = parts[0] * 60 + parts[1]
    else seconds = parts[0]
    if (!Number.isFinite(seconds) || seconds < 0) return
    cmd({ type: 'seek', seconds })
    setSeek('')
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
      {/* header */}
      <div className="flex items-start gap-3">
        <div className="relative h-14 w-24 flex-none overflow-hidden rounded bg-slate-900">
          {videoId ? (
            <img
              src={youtubeThumbnail(videoId, 'mqdefault')}
              alt=""
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-lg">🎬</div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-slate-800">{student.name}</div>
          <div className="truncate text-xs text-slate-400">{student.email}</div>
          <span
            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATE_STYLE[state]}`}
          >
            {STATE_LABEL[state]}
          </span>
        </div>
        <button
          title={audioFocused ? 'Audio focus (this tab has sound)' : 'Give this tab sole audio'}
          onClick={() => onAudioFocus(student.studentId)}
          disabled={disabled}
          className={`rounded-md px-2 py-1 text-sm ${
            audioFocused ? 'bg-brand-600 text-white' : 'text-slate-400 hover:bg-slate-100'
          }`}
        >
          {audioFocused ? '🔊' : '🔈'}
        </button>
      </div>

      {status?.error && <div className="text-xs text-red-600">{status.error.message}</div>}

      {/* progress */}
      <div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div className="h-full bg-brand-500" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[11px] text-slate-400">
          <span>{fmt(position)}</span>
          <span>{fmt(duration)}</span>
        </div>
      </div>

      {/* transport controls */}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => cmd({ type: 'play' })} disabled={disabled}>
          ▶ Play
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmd({ type: 'pause' })} disabled={disabled}>
          ⏸ Pause
        </Button>
        <Button size="sm" variant="secondary" onClick={() => cmd({ type: 'restart' })} disabled={disabled}>
          ⏮ Restart
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => cmd(muted ? { type: 'unmute' } : { type: 'mute' })}
          disabled={disabled}
        >
          {muted ? '🔇 Unmute' : '🔊 Mute'}
        </Button>
        {state === 'error' && (
          <Button size="sm" variant="danger" onClick={() => cmd({ type: 'reload' })} disabled={disabled}>
            ↻ Reload
          </Button>
        )}
      </div>

      {/* volume + seek */}
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <span className="w-10">Vol</span>
        <input
          type="range"
          min={0}
          max={100}
          value={vol}
          disabled={disabled}
          onChange={(e) => {
            const v = Number(e.target.value)
            setVol(v)
            cmd({ type: 'setVolume', volume: v })
          }}
          className="flex-1"
        />
        <span className="w-8 text-right">{vol}</span>
      </div>
      <div className="flex items-center gap-2">
        <input
          value={seek}
          onChange={(e) => setSeek(e.target.value)}
          placeholder="m:ss"
          disabled={disabled}
          className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
          onKeyDown={(e) => {
            if (e.key === 'Enter') doSeek()
          }}
        />
        <Button size="sm" variant="secondary" onClick={doSeek} disabled={disabled}>
          Seek
        </Button>
        <select
          value=""
          disabled={disabled}
          onChange={(e) => {
            if (e.target.value) onChangeVideo(student.studentId, Number(e.target.value))
            e.target.value = ''
          }}
          className="ml-auto max-w-[160px] rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600"
        >
          <option value="">Change video…</option>
          {videos.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
