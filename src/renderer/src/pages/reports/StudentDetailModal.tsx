import { useEffect, useState } from 'react'
import type { StudentDetail } from '@shared/types'
import Modal from '../../components/ui/Modal'
import { fmtClock, fmtDateTime } from '../../lib/format'
import { useToast } from '../../context/Toast'

interface Props {
  open: boolean
  studentId: number | null
  onClose: () => void
}

const EVENT_EMOJI: Record<string, string> = {
  play: '▶️',
  pause: '⏸️',
  ended: '⏹️',
  buffering: '⏳',
  error: '⚠️',
  seek: '↪️',
  assigned: '📌'
}

export default function StudentDetailModal({ open, studentId, onClose }: Props): JSX.Element {
  const toast = useToast()
  const [detail, setDetail] = useState<StudentDetail | null>(null)
  const [tab, setTab] = useState<'progress' | 'sessions' | 'events'>('progress')

  useEffect(() => {
    if (!open || studentId == null) return
    setDetail(null)
    setTab('progress')
    window.api
      .getStudentDetail(studentId)
      .then(setDetail)
      .catch((e) => toast.error((e as Error).message))
  }, [open, studentId, toast])

  return (
    <Modal open={open} title={detail ? detail.student.full_name : 'Student detail'} onClose={onClose} wide>
      {!detail ? (
        <div className="py-8 text-center text-sm text-slate-400">Loading…</div>
      ) : (
        <div className="space-y-4">
          <div className="text-sm text-slate-500">
            {detail.student.email}
            {detail.student.group_name ? ` · ${detail.student.group_name}` : ''}
          </div>

          <div className="flex gap-2 border-b border-slate-200">
            {(['progress', 'sessions', 'events'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 px-3 py-2 text-sm capitalize ${
                  tab === t
                    ? 'border-brand-500 font-medium text-brand-700'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'progress' && (
            <div className="space-y-2">
              {detail.progress.length === 0 ? (
                <Empty />
              ) : (
                detail.progress.map((p, i) => (
                  <div key={i} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <span className="truncate text-sm font-medium text-slate-800">{p.video_title}</span>
                      {p.completed ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                          Completed
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">{Math.round(p.percent_watched)}%</span>
                      )}
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-brand-500"
                        style={{ width: `${Math.min(100, p.percent_watched)}%` }}
                      />
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                      <span>Played {fmtClock(p.total_seconds_played)} · last at {fmtClock(p.last_position)}</span>
                      <span>{fmtDateTime(p.updated_at)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'sessions' && (
            <div className="max-h-[50vh] overflow-auto">
              {detail.sessions.length === 0 ? (
                <Empty />
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-left uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Video</th>
                      <th className="px-3 py-2">Started</th>
                      <th className="px-3 py-2">Ended</th>
                      <th className="px-3 py-2">Played</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-1.5 text-slate-700">{s.video_title}</td>
                        <td className="px-3 py-1.5 text-slate-500">{fmtDateTime(s.started_at)}</td>
                        <td className="px-3 py-1.5 text-slate-500">{fmtDateTime(s.ended_at)}</td>
                        <td className="px-3 py-1.5 text-slate-700">{fmtClock(s.seconds_played)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === 'events' && (
            <div className="max-h-[50vh] space-y-1 overflow-auto">
              {detail.events.length === 0 ? (
                <Empty />
              ) : (
                detail.events.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 text-xs">
                    <span className="w-6 text-center">{EVENT_EMOJI[e.type] ?? '•'}</span>
                    <span className="w-16 font-medium capitalize text-slate-700">{e.type}</span>
                    <span className="w-16 text-slate-500">
                      {e.position != null ? fmtClock(e.position) : ''}
                    </span>
                    <span className="flex-1 truncate text-slate-500">{e.video_title ?? ''}</span>
                    <span className="text-slate-400">{fmtDateTime(e.created_at)}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function Empty(): JSX.Element {
  return <div className="py-6 text-center text-sm text-slate-400">Nothing recorded yet.</div>
}
