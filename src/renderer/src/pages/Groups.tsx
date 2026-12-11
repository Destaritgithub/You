import { useEffect, useState } from 'react'
import type { GroupWithCount } from '@shared/types'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import { TextInput, TextArea } from '../components/ui/Form'
import { useToast } from '../context/Toast'
import { useConfirm } from '../context/Confirm'

export default function Groups(): JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const [groups, setGroups] = useState<GroupWithCount[]>([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<GroupWithCount | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  const load = async (): Promise<void> => {
    setLoading(true)
    try {
      setGroups(await window.api.listGroups())
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const openCreate = (): void => {
    setEditing(null)
    setCreating(true)
    setName('')
    setDescription('')
  }

  const openEdit = (g: GroupWithCount): void => {
    setEditing(g)
    setCreating(false)
    setName(g.name)
    setDescription(g.description ?? '')
  }

  const close = (): void => {
    setEditing(null)
    setCreating(false)
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      if (editing) {
        await window.api.updateGroup(editing.id, { name, description })
        toast.success('Group updated')
      } else {
        await window.api.createGroup({ name, description })
        toast.success('Group created')
      }
      close()
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (g: GroupWithCount): Promise<void> => {
    const ok = await confirm({
      title: 'Delete group',
      message: `Delete "${g.name}"? Its ${g.student_count} student(s) will remain but become ungrouped.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await window.api.deleteGroup(g.id)
      toast.success('Group deleted')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">Groups</h1>
          <p className="text-sm text-slate-500">Organise students into classes or sections.</p>
        </div>
        <Button onClick={openCreate}>+ New group</Button>
      </header>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : groups.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No groups yet. Create one to get started.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-5 py-3">Name</th>
                <th className="px-5 py-3">Description</th>
                <th className="px-5 py-3">Students</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groups.map((g) => (
                <tr key={g.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-medium text-slate-800">{g.name}</td>
                  <td className="px-5 py-3 text-slate-500">{g.description ?? '—'}</td>
                  <td className="px-5 py-3 text-slate-600">{g.student_count}</td>
                  <td className="px-5 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(g)}>
                      Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(g)}>
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={creating || !!editing}
        title={editing ? 'Edit group' : 'New group'}
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || name.trim() === ''}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <TextInput
            label="Group name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Grade 10 - Section A"
            autoFocus
          />
          <TextArea
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />
        </div>
      </Modal>
    </div>
  )
}
