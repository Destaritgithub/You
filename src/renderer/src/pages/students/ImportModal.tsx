import { useState } from 'react'
import type { ImportPreview } from '@shared/types'
import Modal from '../../components/ui/Modal'
import Button from '../../components/ui/Button'
import { useToast } from '../../context/Toast'

interface Props {
  open: boolean
  onClose: () => void
  onImported: () => void
}

/**
 * Bulk-import flow:
 * 1. User clicks "Choose file" -> main process opens a file picker, parses the
 *    CSV/Excel and returns a validated preview.
 * 2. We show every row colour-coded (ok / duplicate / error).
 * 3. On confirm, only the importable rows are inserted.
 */
export default function ImportModal({ open, onClose, onImported }: Props): JSX.Element {
  const toast = useToast()
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [busy, setBusy] = useState(false)

  const reset = (): void => setPreview(null)

  const chooseFile = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.api.importStudentsPreview()
      if (result) setPreview(result)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const commit = async (): Promise<void> => {
    if (!preview) return
    setBusy(true)
    try {
      const res = await window.api.importStudentsCommit(preview.rows)
      toast.success(
        `Imported ${res.inserted} student(s), skipped ${res.skipped}` +
          (res.groupsCreated ? `, created ${res.groupsCreated} group(s)` : '')
      )
      onImported()
      reset()
      onClose()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const close = (): void => {
    reset()
    onClose()
  }

  const rowClass = (r: ImportPreview['rows'][number]): string => {
    if (!r.valid) return 'bg-red-50'
    if (r.duplicateInDb || r.duplicateInFile) return 'bg-amber-50'
    return ''
  }
  const rowStatus = (r: ImportPreview['rows'][number]): string => {
    if (!r.valid) return r.errors.join(', ')
    if (r.duplicateInDb) return 'Duplicate (already in app) — will skip'
    if (r.duplicateInFile) return 'Duplicate in file — will skip'
    return 'Will import'
  }

  return (
    <Modal
      open={open}
      title="Import students from CSV / Excel"
      onClose={close}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          {preview && (
            <Button onClick={commit} disabled={busy || preview.totalValid === 0}>
              {busy ? 'Importing…' : `Import ${preview.totalValid} student(s)`}
            </Button>
          )}
        </>
      }
    >
      {!preview ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Choose a <strong>.csv</strong>, <strong>.xlsx</strong> or <strong>.xls</strong> file
            with columns: <code>full_name</code>, <code>email</code>, <code>phone</code>,{' '}
            <code>group</code>. The first row may be a header (column order is detected
            automatically). Groups are created automatically if they don't exist.
          </p>
          <Button onClick={chooseFile} disabled={busy}>
            {busy ? 'Reading…' : 'Choose file…'}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="font-medium text-slate-700">{preview.fileName}</span>
            <span className="text-emerald-600">● {preview.totalValid} to import</span>
            <span className="text-amber-600">● {preview.totalDuplicate} duplicate</span>
            <span className="text-red-600">● {preview.totalInvalid} invalid</span>
          </div>
          <div className="max-h-[50vh] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 text-left uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2">Group</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.rows.map((r) => (
                  <tr key={r.row} className={rowClass(r)}>
                    <td className="px-3 py-1.5 text-slate-400">{r.row}</td>
                    <td className="px-3 py-1.5 text-slate-800">{r.full_name || '—'}</td>
                    <td className="px-3 py-1.5 text-slate-600">{r.email || '—'}</td>
                    <td className="px-3 py-1.5 text-slate-600">{r.phone || '—'}</td>
                    <td className="px-3 py-1.5 text-slate-600">{r.group || '—'}</td>
                    <td className="px-3 py-1.5 text-slate-600">{rowStatus(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  )
}
