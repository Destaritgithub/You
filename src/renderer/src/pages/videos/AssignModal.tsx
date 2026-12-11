import { useEffect, useState } from 'react'
import type { AssignTarget, GroupWithCount, StudentWithGroup, VideoWithStats } from '@shared/types'
import Modal from '../../components/ui/Modal'
import Button from '../../components/ui/Button'
import { Select, TextInput } from '../../components/ui/Form'
import { useToast } from '../../context/Toast'

interface Props {
  open: boolean
  video: VideoWithStats | null
  groups: GroupWithCount[]
  onClose: () => void
  onAssigned: () => void
}

type Kind = 'all' | 'group' | 'students'

export default function AssignModal({ open, video, groups, onClose, onAssigned }: Props): JSX.Element {
  const toast = useToast()
  const [kind, setKind] = useState<Kind>('all')
  const [groupId, setGroupId] = useState<string>('')
  const [students, setStudents] = useState<StudentWithGroup[]>([])
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setKind('all')
    setGroupId('')
    setPicked(new Set())
    setSearch('')
    // Load active students for the multi-select option.
    window.api
      .listStudents({ activeOnly: true })
      .then(setStudents)
      .catch((e) => toast.error((e as Error).message))
  }, [open, toast])

  const filteredStudents = students.filter(
    (s) =>
      search.trim() === '' ||
      s.full_name.toLowerCase().includes(search.toLowerCase()) ||
      s.email.toLowerCase().includes(search.toLowerCase())
  )

  const togglePick = (id: number): void => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const canAssign =
    kind === 'all' ||
    (kind === 'group' && groupId !== '') ||
    (kind === 'students' && picked.size > 0)

  const assign = async (): Promise<void> => {
    if (!video) return
    let target: AssignTarget
    if (kind === 'all') target = { kind: 'all' }
    else if (kind === 'group') target = { kind: 'group', groupId: Number(groupId) }
    else target = { kind: 'students', studentIds: [...picked] }

    setBusy(true)
    try {
      const res = await window.api.assignVideo(video.id, target)
      toast.success(`Assigned to ${res.affected} student(s)`)
      onAssigned()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={video ? `Assign "${video.title}"` : 'Assign video'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={assign} disabled={!canAssign || busy}>
            {busy ? 'Assigning…' : 'Assign'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-2">
          {(['all', 'group', 'students'] as Kind[]).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={[
                'flex-1 rounded-lg border px-3 py-2 text-sm font-medium capitalize',
                kind === k
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              ].join(' ')}
            >
              {k === 'all' ? 'Everyone' : k === 'group' ? 'A group' : 'Pick students'}
            </button>
          ))}
        </div>

        {kind === 'all' && (
          <p className="text-sm text-slate-600">
            This video will be assigned to <strong>all active students</strong>, replacing their
            current assignment.
          </p>
        )}

        {kind === 'group' && (
          <Select label="Choose a group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">— Select a group —</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.student_count})
              </option>
            ))}
          </Select>
        )}

        {kind === 'students' && (
          <div className="space-y-2">
            <TextInput
              placeholder="Search active students…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
              {filteredStudents.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">No active students.</div>
              ) : (
                filteredStudents.map((s) => (
                  <label
                    key={s.id}
                    className="flex cursor-pointer items-center gap-2 border-b border-slate-100 px-3 py-2 text-sm last:border-0 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={picked.has(s.id)}
                      onChange={() => togglePick(s.id)}
                    />
                    <span className="text-slate-800">{s.full_name}</span>
                    <span className="text-xs text-slate-400">{s.email}</span>
                  </label>
                ))
              )}
            </div>
            <p className="text-xs text-slate-500">{picked.size} selected</p>
          </div>
        )}
      </div>
    </Modal>
  )
}
