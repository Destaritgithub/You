import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  GroupWithCount,
  ReportFilter,
  ReportRow,
  VideoWithStats
} from '@shared/types'
import Button from '../components/ui/Button'
import { Select, TextInput } from '../components/ui/Form'
import { fmtClock, fmtDateTime } from '../lib/format'
import { useToast } from '../context/Toast'
import StudentDetailModal from './reports/StudentDetailModal'

type SortKey =
  | 'student_name'
  | 'email'
  | 'group_name'
  | 'video_title'
  | 'total_seconds_played'
  | 'percent_watched'
  | 'completed'
  | 'source'
  | 'last_active'

export default function Reports(): JSX.Element {
  const toast = useToast()
  const [rows, setRows] = useState<ReportRow[]>([])
  const [groups, setGroups] = useState<GroupWithCount[]>([])
  const [videos, setVideos] = useState<VideoWithStats[]>([])
  const [loading, setLoading] = useState(true)

  // filters
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [groupId, setGroupId] = useState('')
  const [videoId, setVideoId] = useState('')

  // sort
  const [sortKey, setSortKey] = useState<SortKey>('student_name')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const [detailFor, setDetailFor] = useState<number | null>(null)

  const buildFilter = useCallback((): ReportFilter => {
    const f: ReportFilter = {}
    if (from) f.from = from
    if (to) f.to = to
    if (groupId) f.groupId = Number(groupId)
    if (videoId) f.videoId = Number(videoId)
    return f
  }, [from, to, groupId, videoId])

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      setRows(await window.api.getReport(buildFilter()))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [buildFilter, toast])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    Promise.all([window.api.listGroups(), window.api.listVideos()])
      .then(([g, v]) => {
        setGroups(g)
        setVideos(v)
      })
      .catch((e) => toast.error((e as Error).message))
  }, [toast])

  const sorted = useMemo(() => {
    const copy = [...rows]
    copy.sort((a, b) => {
      let av: string | number = a[sortKey] ?? ''
      let bv: string | number = b[sortKey] ?? ''
      if (typeof av === 'string') av = av.toLowerCase()
      if (typeof bv === 'string') bv = bv.toLowerCase()
      if (av < bv) return sortDir === 'asc' ? -1 : 1
      if (av > bv) return sortDir === 'asc' ? 1 : -1
      return 0
    })
    return copy
  }, [rows, sortKey, sortDir])

  const toggleSort = (key: SortKey): void => {
    if (key === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const doExport = async (format: 'xlsx' | 'csv'): Promise<void> => {
    try {
      const name = await window.api.exportReport(buildFilter(), format)
      if (name) toast.success(`Exported ${name}`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const clearFilters = (): void => {
    setFrom('')
    setTo('')
    setGroupId('')
    setVideoId('')
  }

  const Th = ({ k, label, right }: { k: SortKey; label: string; right?: boolean }): JSX.Element => (
    <th
      className={`cursor-pointer select-none px-4 py-3 ${right ? 'text-right' : 'text-left'}`}
      onClick={() => toggleSort(k)}
    >
      {label} {sortKey === k ? (sortDir === 'asc' ? '▲' : '▼') : ''}
    </th>
  )

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">Reports</h1>
          <p className="text-sm text-slate-500">{sorted.length} row(s)</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => doExport('csv')}>
            Export CSV
          </Button>
          <Button variant="secondary" onClick={() => doExport('xlsx')}>
            Export Excel
          </Button>
        </div>
      </header>

      {/* filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="w-40">
          <TextInput label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="w-40">
          <TextInput label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="w-48">
          <Select label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">All groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-56">
          <Select label="Video" value={videoId} onChange={(e) => setVideoId(e.target.value)}>
            <option value="">All videos</option>
            {videos.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </Select>
        </div>
        <Button variant="ghost" onClick={clearFilters}>
          Clear
        </Button>
      </div>

      {/* table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : sorted.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No report data for this filter.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <Th k="student_name" label="Name" />
                <Th k="email" label="Email" />
                <Th k="group_name" label="Group" />
                <Th k="video_title" label="Video" />
                <Th k="total_seconds_played" label="Time" right />
                <Th k="percent_watched" label="%" right />
                <Th k="completed" label="Done" right />
                <Th k="source" label="Watched on" />
                <Th k="last_active" label="Last active" right />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sorted.map((r, i) => (
                <tr
                  key={`${r.studentId}-${r.videoId}-${i}`}
                  className="cursor-pointer hover:bg-slate-50"
                  onClick={() => setDetailFor(r.studentId)}
                >
                  <td className="px-4 py-2.5 font-medium text-slate-800">{r.student_name}</td>
                  <td className="px-4 py-2.5 text-slate-500">{r.email}</td>
                  <td className="px-4 py-2.5 text-slate-500">{r.group_name ?? '—'}</td>
                  <td className="max-w-[220px] truncate px-4 py-2.5 text-slate-600">{r.video_title}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                    {fmtClock(r.total_seconds_played)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                    {Math.round(r.percent_watched)}%
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {r.completed ? (
                      <span className="text-emerald-600">✓</span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={[
                        'rounded-full px-2 py-0.5 text-xs font-medium',
                        r.source === 'remote'
                          ? 'bg-violet-100 text-violet-700'
                          : r.source === 'browser'
                            ? 'bg-indigo-100 text-indigo-700'
                            : 'bg-slate-100 text-slate-500'
                      ].join(' ')}
                    >
                      {r.source === 'remote'
                        ? 'Remote (phone)'
                        : r.source === 'browser'
                          ? 'Chrome (lab)'
                          : 'Local (PC tab)'}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs text-slate-400">
                    {fmtDateTime(r.last_active)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <p className="text-xs text-slate-400">Tip: click a row to see that student's watch history and events.</p>

      <StudentDetailModal
        open={detailFor != null}
        studentId={detailFor}
        onClose={() => setDetailFor(null)}
      />
    </div>
  )
}
