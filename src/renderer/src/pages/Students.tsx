import { useCallback, useEffect, useMemo, useState } from 'react'
import type { GroupWithCount, StudentFilter, StudentWithGroup } from '@shared/types'
import Button from '../components/ui/Button'
import { TextInput, Select } from '../components/ui/Form'
import { useToast } from '../context/Toast'
import { useConfirm } from '../context/Confirm'
import StudentFormModal from './students/StudentFormModal'
import ImportModal from './students/ImportModal'

export default function Students(): JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()

  const [students, setStudents] = useState<StudentWithGroup[]>([])
  const [groups, setGroups] = useState<GroupWithCount[]>([])
  const [loading, setLoading] = useState(true)

  // filters
  const [search, setSearch] = useState('')
  const [groupFilter, setGroupFilter] = useState<string>('') // '', 'none', or id
  const [activeOnly, setActiveOnly] = useState(false)

  // modals + selection
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<StudentWithGroup | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkGroup, setBulkGroup] = useState<string>('')

  const buildFilter = useCallback((): StudentFilter => {
    const f: StudentFilter = {}
    if (search.trim()) f.search = search.trim()
    if (groupFilter === 'none') f.groupId = 'none'
    else if (groupFilter) f.groupId = Number(groupFilter)
    if (activeOnly) f.activeOnly = true
    return f
  }, [search, groupFilter, activeOnly])

  const loadStudents = useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      setStudents(await window.api.listStudents(buildFilter()))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [buildFilter, toast])

  const loadGroups = useCallback(async (): Promise<void> => {
    try {
      setGroups(await window.api.listGroups())
    } catch (e) {
      toast.error((e as Error).message)
    }
  }, [toast])

  // Reload the list whenever a filter changes (debounced for the search box).
  useEffect(() => {
    const t = setTimeout(() => void loadStudents(), 200)
    return () => clearTimeout(t)
  }, [loadStudents])

  useEffect(() => {
    void loadGroups()
  }, [loadGroups])

  // Refresh when students self-register remotely (imported into the local DB).
  useEffect(() => {
    const off = window.api.onRemoteStudentsChanged(() => {
      void loadStudents()
      void loadGroups()
    })
    return off
  }, [loadStudents, loadGroups])

  const refreshAll = async (): Promise<void> => {
    await Promise.all([loadStudents(), loadGroups()])
    setSelected(new Set())
  }

  const toggleSelect = (id: number): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const allVisibleSelected = students.length > 0 && students.every((s) => selected.has(s.id))
  const toggleSelectAll = (): void => {
    setSelected(allVisibleSelected ? new Set() : new Set(students.map((s) => s.id)))
  }

  const openAdd = (): void => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = (s: StudentWithGroup): void => {
    setEditing(s)
    setFormOpen(true)
  }

  const toggleActive = async (s: StudentWithGroup): Promise<void> => {
    try {
      await window.api.setStudentActive(s.id, s.is_active !== 1)
      await loadStudents()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (s: StudentWithGroup): Promise<void> => {
    const ok = await confirm({
      title: 'Delete student',
      message: `Delete ${s.full_name} (${s.email})? This also removes their watch history and cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await window.api.deleteStudent(s.id)
      toast.success('Student deleted')
      await refreshAll()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const applyBulkGroup = async (): Promise<void> => {
    const ids = [...selected]
    if (ids.length === 0) return
    try {
      await window.api.assignStudentsToGroup(ids, bulkGroup ? Number(bulkGroup) : null)
      toast.success(`Updated group for ${ids.length} student(s)`)
      await refreshAll()
      setBulkGroup('')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const activeCount = useMemo(() => students.filter((s) => s.is_active === 1).length, [students])

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">Students</h1>
          <p className="text-sm text-slate-500">
            {students.length} shown · {activeCount} active
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setImportOpen(true)}>
            Import CSV / Excel
          </Button>
          <Button onClick={openAdd}>+ Add student</Button>
        </div>
      </header>

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="min-w-[220px] flex-1">
          <TextInput
            label="Search name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type to search…"
          />
        </div>
        <div className="w-56">
          <Select label="Group" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
            <option value="">All groups</option>
            <option value="none">No group</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({g.student_count})
              </option>
            ))}
          </Select>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />
          Active only
        </label>
      </div>

      {/* Bulk action bar */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 p-3 text-sm">
          <span className="font-medium text-brand-800">{selected.size} selected</span>
          <div className="w-52">
            <Select value={bulkGroup} onChange={(e) => setBulkGroup(e.target.value)}>
              <option value="">Move to: No group</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  Move to: {g.name}
                </option>
              ))}
            </Select>
          </div>
          <Button size="sm" onClick={applyBulkGroup}>
            Apply
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : students.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No students match. Add one or import a list.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-5 py-3">
                  <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll} />
                </th>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Email</th>
                <th className="px-5 py-3">Phone</th>
                <th className="px-5 py-3">Group</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {students.map((s) => (
                <tr key={s.id} className={selected.has(s.id) ? 'bg-brand-50/50' : 'hover:bg-slate-50'}>
                  <td className="px-5 py-3">
                    <input
                      type="checkbox"
                      checked={selected.has(s.id)}
                      onChange={() => toggleSelect(s.id)}
                    />
                  </td>
                  <td className="px-5 py-3 font-medium text-slate-800">
                    <span className="inline-flex items-center gap-2">
                      {s.full_name}
                      {s.self_registered === 1 && (
                        <span
                          title="Signed up remotely with Google"
                          className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700"
                        >
                          Remote
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-slate-600">{s.email}</td>
                  <td className="px-5 py-3 text-slate-500">{s.phone ?? '—'}</td>
                  <td className="px-5 py-3 text-slate-600">{s.group_name ?? '—'}</td>
                  <td className="px-5 py-3">
                    <span
                      className={[
                        'rounded-full px-2 py-0.5 text-xs font-medium',
                        s.is_active === 1
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-slate-200 text-slate-500'
                      ].join(' ')}
                    >
                      {s.is_active === 1 ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(s)}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => toggleActive(s)}>
                      {s.is_active === 1 ? 'Deactivate' : 'Activate'}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(s)}>
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <StudentFormModal
        open={formOpen}
        student={editing}
        groups={groups}
        onClose={() => setFormOpen(false)}
        onSaved={refreshAll}
      />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} onImported={refreshAll} />
    </div>
  )
}
