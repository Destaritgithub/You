import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  GroupWithCount,
  PlayerCommand,
  PlayerStatus,
  PlayerWindowState,
  VideoWithStats
} from '@shared/types'
import Button from '../components/ui/Button'
import { Select } from '../components/ui/Form'
import { useToast } from '../context/Toast'
import StudentCard from './live/StudentCard'
import RemotePanel from './live/RemotePanel'
import LabBrowserPanel from './live/LabBrowserPanel'

export default function LiveControl(): JSX.Element {
  const toast = useToast()
  const [win, setWin] = useState<PlayerWindowState | null>(null)
  const [statuses, setStatuses] = useState<Record<number, PlayerStatus>>({})
  const [videos, setVideos] = useState<VideoWithStats[]>([])
  const [groups, setGroups] = useState<GroupWithCount[]>([])
  const [scope, setScope] = useState<string>('all') // 'all' or group id

  // Load reference data + current state, and subscribe to live updates.
  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const [w, s, v, g] = await Promise.all([
          window.api.getPlayerWindowState(),
          window.api.getPlayerStatuses(),
          window.api.listVideos(),
          window.api.listGroups()
        ])
        setWin(w)
        setStatuses(Object.fromEntries(s.map((x) => [x.studentId, x])))
        setVideos(v)
        setGroups(g)
      } catch (e) {
        toast.error((e as Error).message)
      }
    }
    void load()

    const offStatus = window.api.onPlayerStatus((status) =>
      setStatuses((prev) => ({ ...prev, [status.studentId]: status }))
    )
    const offState = window.api.onPlayerWindowState((state) => setWin(state))
    return () => {
      offStatus()
      offState()
    }
  }, [toast])

  const open = win?.open ?? false
  const disabled = !open

  const run = useCallback(
    async (fn: () => Promise<unknown>): Promise<void> => {
      try {
        await fn()
      } catch (e) {
        toast.error((e as Error).message)
      }
    },
    [toast]
  )

  const openWindow = (): Promise<void> => run(() => window.api.openPlayerWindow())
  const closeWindow = (): Promise<void> => run(() => window.api.closePlayerWindow())
  const setMode = (mode: 'tabs' | 'grid'): Promise<void> => run(() => window.api.setViewMode(mode))
  const fullscreen = (): Promise<void> => run(() => window.api.togglePlayerFullscreen())

  // Scoped global command (everyone or a single group).
  const scoped = (command: PlayerCommand): Promise<void> =>
    run(() =>
      scope === 'all'
        ? window.api.playerCommandAll(command)
        : window.api.playerCommandGroup(Number(scope), command)
    )

  const onCommand = (studentId: number, command: PlayerCommand): Promise<void> =>
    run(() => window.api.playerCommand(studentId, command))
  const onChangeVideo = (studentId: number, videoDbId: number): Promise<void> =>
    run(() => window.api.playerChangeVideo(studentId, videoDbId))
  const onAudioFocus = (studentId: number): Promise<void> =>
    run(() =>
      window.api.setAudioFocus(win?.audioFocusStudentId === studentId ? null : studentId)
    )

  const students = useMemo(() => win?.students ?? [], [win])

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">Live Control</h1>
          <p className="text-sm text-slate-500">
            {open ? `${students.length} player tab(s) open` : 'Player window is closed'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {open ? (
            <>
              <div className="flex overflow-hidden rounded-lg border border-slate-300">
                <button
                  onClick={() => setMode('tabs')}
                  className={`px-3 py-1.5 text-xs ${win?.viewMode === 'tabs' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600'}`}
                >
                  Tabs
                </button>
                <button
                  onClick={() => setMode('grid')}
                  className={`px-3 py-1.5 text-xs ${win?.viewMode === 'grid' ? 'bg-brand-600 text-white' : 'bg-white text-slate-600'}`}
                >
                  Grid
                </button>
              </div>
              <Button variant="secondary" onClick={fullscreen}>
                Fullscreen
              </Button>
              {win?.audioFocusStudentId != null && (
                <Button variant="secondary" onClick={() => run(() => window.api.setAudioFocus(null))}>
                  Clear audio focus
                </Button>
              )}
              <Button variant="danger" onClick={closeWindow}>
                Close player window
              </Button>
            </>
          ) : (
            <Button onClick={openWindow}>Open player window</Button>
          )}
        </div>
      </header>

      {/* Global / group controls */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <div className="w-52">
          <Select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">Apply to: Everyone</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                Apply to: {g.name} ({g.student_count})
              </option>
            ))}
          </Select>
        </div>
        <Button onClick={() => scoped({ type: 'play' })} disabled={disabled}>
          ▶ Play all
        </Button>
        <Button variant="secondary" onClick={() => scoped({ type: 'pause' })} disabled={disabled}>
          ⏸ Pause all
        </Button>
        <Button variant="secondary" onClick={() => scoped({ type: 'restart' })} disabled={disabled}>
          ⏮ Restart all
        </Button>
        <Button variant="secondary" onClick={() => scoped({ type: 'mute' })} disabled={disabled}>
          🔇 Mute all
        </Button>
        <Button variant="secondary" onClick={() => scoped({ type: 'unmute' })} disabled={disabled}>
          🔊 Unmute all
        </Button>
      </div>

      {/* Cards */}
      {!open ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm text-slate-500">
            Open the player window to show each active student's video tab and control playback.
          </p>
          <Button className="mt-4" onClick={openWindow}>
            Open player window
          </Button>
        </div>
      ) : students.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          No active students. Add students and assign a video first.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {students.map((s) => (
            <StudentCard
              key={s.studentId}
              student={s}
              status={statuses[s.studentId]}
              videos={videos}
              disabled={disabled}
              audioFocused={win?.audioFocusStudentId === s.studentId}
              onCommand={onCommand}
              onChangeVideo={onChangeVideo}
              onAudioFocus={onAudioFocus}
            />
          ))}
        </div>
      )}

      {/* Lab browsers — play each student's video in their own Chrome profile */}
      <LabBrowserPanel />

      {/* Remote students (phones/laptops) — only shows when Remote mode is on */}
      <RemotePanel />
    </div>
  )
}
