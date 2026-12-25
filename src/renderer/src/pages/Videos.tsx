import { useEffect, useState } from 'react'
import type { GroupWithCount, VideoWithStats, YouTubeResolveResult } from '@shared/types'
import Button from '../components/ui/Button'
import { TextInput } from '../components/ui/Form'
import { useToast } from '../context/Toast'
import { useConfirm } from '../context/Confirm'
import AssignModal from './videos/AssignModal'

export default function Videos(): JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()

  const [videos, setVideos] = useState<VideoWithStats[]>([])
  const [groups, setGroups] = useState<GroupWithCount[]>([])
  const [loading, setLoading] = useState(true)

  // add-video flow
  const [url, setUrl] = useState('')
  const [resolving, setResolving] = useState(false)
  const [preview, setPreview] = useState<YouTubeResolveResult | null>(null)
  const [saving, setSaving] = useState(false)

  // assign flow
  const [assignFor, setAssignFor] = useState<VideoWithStats | null>(null)

  const load = async (): Promise<void> => {
    setLoading(true)
    try {
      const [v, g] = await Promise.all([window.api.listVideos(), window.api.listGroups()])
      setVideos(v)
      setGroups(g)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const validate = async (): Promise<void> => {
    setResolving(true)
    setPreview(null)
    try {
      const res = await window.api.resolveYouTube(url)
      setPreview(res)
      if (!res.metadataAvailable) {
        toast.info('Could not fetch video details (offline or private). You can still save it.')
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setResolving(false)
    }
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    try {
      await window.api.addVideo(url)
      toast.success('Video saved to library')
      setUrl('')
      setPreview(null)
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (v: VideoWithStats): Promise<void> => {
    const ok = await confirm({
      title: 'Delete video',
      message:
        `Delete "${v.title}"?` +
        (v.assigned_count > 0
          ? ` It is currently assigned to ${v.assigned_count} student(s); those assignments will be removed.`
          : ''),
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
    try {
      await window.api.deleteVideo(v.id)
      toast.success('Video deleted')
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-800">Video library</h1>
        <p className="text-sm text-slate-500">
          Paste a YouTube video link or a playlist link, confirm the details, then assign it to
          students. A playlist plays all its videos in order.
        </p>
      </header>

      {/* Add video */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <TextInput
              label="YouTube video or playlist link"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setPreview(null)
              }}
              placeholder="watch?v=… , youtu.be/… , or playlist?list=…"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && url.trim()) void validate()
              }}
            />
          </div>
          <Button onClick={validate} disabled={resolving || url.trim() === ''} variant="secondary">
            {resolving ? 'Checking…' : 'Validate'}
          </Button>
        </div>

        {preview && (
          <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            {preview.thumbnail_url && (
              <img
                src={preview.thumbnail_url}
                alt=""
                className="h-20 w-36 rounded object-cover"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <div className="truncate font-medium text-slate-800">
                  {preview.title ??
                    (preview.kind === 'playlist'
                      ? 'YouTube playlist'
                      : `YouTube video ${preview.youtube_id}`)}
                </div>
                {preview.kind === 'playlist' && (
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                    Playlist
                  </span>
                )}
              </div>
              {preview.author_name && (
                <div className="text-xs text-slate-500">{preview.author_name}</div>
              )}
              <div className="mt-1 font-mono text-xs text-slate-400">{preview.youtube_id}</div>
            </div>
            <Button onClick={save} disabled={saving}>
              {saving ? 'Saving…' : 'Save to library'}
            </Button>
          </div>
        )}
      </section>

      {/* Library */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-400">Loading…</div>
        ) : videos.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No videos yet. Paste a link above to add one.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-5 py-3">Video</th>
                <th className="px-5 py-3">Assigned to</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {videos.map((v) => (
                <tr key={v.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      {v.thumbnail_url && (
                        <img
                          src={v.thumbnail_url}
                          alt=""
                          className="h-12 w-20 rounded object-cover"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium text-slate-800">{v.title}</span>
                          {v.kind === 'playlist' && (
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                              Playlist
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-slate-400">{v.youtube_id}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-slate-600">{v.assigned_count} student(s)</td>
                  <td className="whitespace-nowrap px-5 py-3 text-right">
                    <Button variant="secondary" size="sm" onClick={() => setAssignFor(v)}>
                      Assign
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(v)}>
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <AssignModal
        open={!!assignFor}
        video={assignFor}
        groups={groups}
        onClose={() => setAssignFor(null)}
        onAssigned={load}
      />
    </div>
  )
}
