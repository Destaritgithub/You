import { useEffect, useState } from 'react'
import type { GroupWithCount, StudentWithGroup } from '@shared/types'
import Modal from '../../components/ui/Modal'
import Button from '../../components/ui/Button'
import { TextInput, TextArea, Select } from '../../components/ui/Form'
import { useToast } from '../../context/Toast'

interface Props {
  open: boolean
  student: StudentWithGroup | null // null = create
  groups: GroupWithCount[]
  onClose: () => void
  onSaved: () => void
}

export default function StudentFormModal({
  open,
  student,
  groups,
  onClose,
  onSaved
}: Props): JSX.Element {
  const toast = useToast()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [groupId, setGroupId] = useState<string>('') // '' = no group
  const [notes, setNotes] = useState('')
  const [active, setActive] = useState(true)
  const [saving, setSaving] = useState(false)

  // Reset the form whenever the modal opens for a new target.
  useEffect(() => {
    if (!open) return
    setFullName(student?.full_name ?? '')
    setEmail(student?.email ?? '')
    setPhone(student?.phone ?? '')
    setGroupId(student?.group_id ? String(student.group_id) : '')
    setNotes(student?.notes ?? '')
    setActive(student ? student.is_active === 1 : true)
  }, [open, student])

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      const input = {
        full_name: fullName,
        email,
        phone: phone || null,
        group_id: groupId ? Number(groupId) : null,
        notes: notes || null,
        is_active: active
      }
      if (student) {
        await window.api.updateStudent(student.id, input)
        toast.success('Student updated')
      } else {
        await window.api.createStudent(input)
        toast.success('Student added')
      }
      onSaved()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title={student ? 'Edit student' : 'Add student'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving || fullName.trim() === '' || email.trim() === ''}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextInput
          label="Full name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          autoFocus
        />
        <TextInput
          label="Email (used as the student's identity — not a Google login)"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextInput label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Select label="Group" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            <option value="">— No group —</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </div>
        <TextArea label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active (inactive students get no player tab)
        </label>
      </div>
    </Modal>
  )
}
