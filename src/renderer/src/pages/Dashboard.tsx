import { useCallback, useEffect, useState } from 'react'
import type { DashboardData } from '@shared/types'
import Button from '../components/ui/Button'
import Bars from '../components/ui/Bars'
import { fmtDuration } from '../lib/format'
import { useToast } from '../context/Toast'
import { useConfirm } from '../context/Confirm'
import { useI18n } from '../i18n'

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-800">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  )
}

export default function Dashboard(): JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const { t } = useI18n()
  const [d, setD] = useState<DashboardData | null>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      setD(await window.api.getDashboard())
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [toast])

  const startNewRecord = async (): Promise<void> => {
    const ok = await confirm({
      title: t('dashboard.startNewRecord'),
      message:
        'This clears ALL watch history (sessions, progress and events) so you can start a fresh recording. Students, groups and videos are kept. Continue?',
      confirmLabel: t('dashboard.startNewRecord'),
      danger: true
    })
    if (!ok) return
    try {
      await window.api.clearWatchData()
      toast.success('Started a new record — watch history cleared')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  // Load now, then refresh periodically so "playing now" stays live.
  useEffect(() => {
    void load()
    const t = setInterval(() => void load(), 8000)
    return () => clearInterval(t)
  }, [load])

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">{t('dashboard.title')}</h1>
          <p className="text-sm text-slate-500">{t('dashboard.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="danger" onClick={startNewRecord}>
            {t('dashboard.startNewRecord')}
          </Button>
          <Button variant="secondary" onClick={load}>
            {t('common.refresh')}
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <Stat
          label={t('dashboard.students')}
          value={String(d?.totalStudents ?? '…')}
          sub={`${d?.activeStudents ?? 0} ${t('dashboard.active')}`}
        />
        <Stat label={t('dashboard.playingNow')} value={String(d?.playingNow ?? '…')} />
        <Stat label={t('dashboard.watchedToday')} value={d ? fmtDuration(d.secondsToday) : '…'} />
        <Stat label={t('dashboard.thisWeek')} value={d ? fmtDuration(d.secondsWeek) : '…'} />
        <Stat
          label={t('dashboard.completion')}
          value={d ? `${Math.round(d.completionRate)}%` : '…'}
          sub={d ? `${d.completedCount}/${d.progressCount} videos` : undefined}
        />
        <Stat label={t('dashboard.completed')} value={String(d?.completedCount ?? '…')} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-700">{t('dashboard.watchPerStudent')}</h3>
          <Bars
            data={(d?.watchTimePerStudent ?? []).map((s) => ({
              label: s.name,
              value: s.seconds,
              display: fmtDuration(s.seconds)
            }))}
          />
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-700">{t('dashboard.completionPerGroup')}</h3>
          <Bars
            max={100}
            color="bg-emerald-500"
            data={(d?.completionPerGroup ?? []).map((g) => ({
              label: g.name,
              value: g.rate,
              display: `${Math.round(g.rate)}%`
            }))}
            emptyText="No grouped progress yet."
          />
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-700">{t('dashboard.mostWatched')}</h3>
        {d && d.mostWatched.length > 0 ? (
          <ul className="divide-y divide-slate-100">
            {d.mostWatched.map((v) => (
              <li key={v.videoId} className="flex items-center gap-3 py-2">
                <img
                  src={`https://i.ytimg.com/vi/${v.youtube_id}/mqdefault.jpg`}
                  alt=""
                  className="h-10 w-16 rounded object-cover"
                  referrerPolicy="no-referrer"
                />
                <span className="flex-1 truncate text-sm text-slate-700">{v.title}</span>
                <span className="text-sm font-medium text-slate-600">{fmtDuration(v.seconds)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="py-6 text-center text-sm text-slate-400">No watch activity yet.</div>
        )}
      </section>
    </div>
  )
}
