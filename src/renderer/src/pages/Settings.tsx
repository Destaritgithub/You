import { useEffect, useState } from 'react'
import type {
  Setting,
  RemoteConnectionState,
  LabBrowserState,
  ChromeProfile
} from '@shared/types'
import Button from '../components/ui/Button'
import { TextInput, Select } from '../components/ui/Form'
import { useToast } from '../context/Toast'
import { useConfirm } from '../context/Confirm'
import { useTheme } from '../context/Theme'
import { useI18n } from '../i18n'
import type { Lang } from '../i18n/translations'

function Section({ title, children }: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h3 className="mb-4 text-sm font-semibold text-slate-700">{title}</h3>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

export default function Settings(): JSX.Element {
  const toast = useToast()
  const confirm = useConfirm()
  const { theme, setTheme } = useTheme()
  const { t, lang, setLang } = useI18n()

  const [map, setMap] = useState<Record<string, string>>({})
  const [version, setVersion] = useState('')
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [remote, setRemote] = useState<RemoteConnectionState | null>(null)
  const [lab, setLab] = useState<LabBrowserState | null>(null)
  const [profiles, setProfiles] = useState<ChromeProfile[]>([])

  const load = async (): Promise<void> => {
    try {
      const [settings, info] = await Promise.all([window.api.getSettings(), window.api.getAppInfo()])
      setMap(Object.fromEntries(settings.map((s: Setting) => [s.key, s.value])))
      setVersion(info.version)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
    window.api.remoteGetState().then(setRemote).catch(() => {})
    window.api.browserGetState().then(setLab).catch(() => {})
    window.api.browserListProfiles().then(setProfiles).catch(() => {})
    const off = window.api.onRemoteState(setRemote)
    const offLab = window.api.onBrowserState(setLab)
    return () => {
      off()
      offLab()
    }
  }, [])

  const setProfileFor = async (email: string, dir: string): Promise<void> => {
    try {
      await window.api.browserSetProfile(email, dir || null)
      setLab(await window.api.browserGetState())
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remoteConnect = async (): Promise<void> => {
    try {
      setRemote(await window.api.remoteConnect())
      toast.success('Connecting to remote server…')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }
  const remoteDisconnect = async (): Promise<void> => {
    await window.api.remoteDisconnect()
    toast.info('Disconnected')
  }
  const remoteSync = async (): Promise<void> => {
    try {
      const r = await window.api.remoteSyncRoster()
      toast.success(`Pushed ${r.count} student(s) to the server`)
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const save = async (key: string, value: string): Promise<void> => {
    try {
      await window.api.updateSetting(key, value)
      setMap((m) => ({ ...m, [key]: value }))
      toast.success('Saved')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const changePassword = async (): Promise<void> => {
    if (newPw.length < 4) {
      toast.error('New password must be at least 4 characters')
      return
    }
    try {
      await window.api.changePassword(oldPw, newPw)
      toast.success('Password changed')
      setOldPw('')
      setNewPw('')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const backup = async (): Promise<void> => {
    try {
      const p = await window.api.backupDatabase()
      if (p) toast.success('Backup saved')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const restore = async (): Promise<void> => {
    const ok = await confirm({
      title: t('settings.restore'),
      message: 'Restoring replaces ALL current data with the backup. Continue?',
      confirmLabel: t('settings.restore'),
      danger: true
    })
    if (!ok) return
    try {
      const done = await window.api.restoreDatabase()
      if (done) toast.success('Database restored')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const clearWatch = async (): Promise<void> => {
    const ok = await confirm({
      title: t('settings.clearWatch'),
      message: 'This deletes all watch history (sessions, progress, events) but keeps students, groups and videos. Continue?',
      confirmLabel: t('settings.clearWatch'),
      danger: true
    })
    if (!ok) return
    try {
      await window.api.clearWatchData()
      toast.success('Watch records cleared')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const clearAll = async (): Promise<void> => {
    const ok = await confirm({
      title: t('settings.clearAll'),
      message: 'This deletes EVERYTHING except settings — students, groups, videos, assignments and all watch history. This cannot be undone. Continue?',
      confirmLabel: t('settings.clearAll'),
      danger: true
    })
    if (!ok) return
    try {
      await window.api.clearAllData()
      toast.success('All data cleared')
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <div className="max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-800">{t('settings.title')}</h1>
      </header>

      <Section title={t('settings.playback')}>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600">{t('settings.defaultVolume')}</span>
          <input
            type="number"
            min={0}
            max={100}
            defaultValue={map.default_volume ?? '100'}
            key={`vol-${map.default_volume}`}
            onBlur={(e) => save('default_volume', e.target.value)}
            className="w-24 rounded border border-slate-300 px-2 py-1 text-sm"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600">{t('settings.heartbeat')}</span>
          <input
            type="number"
            min={1}
            max={120}
            defaultValue={map.heartbeat_interval_seconds ?? '10'}
            key={`hb-${map.heartbeat_interval_seconds}`}
            onBlur={(e) => save('heartbeat_interval_seconds', e.target.value)}
            className="w-24 rounded border border-slate-300 px-2 py-1 text-sm"
          />
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600">{t('settings.completionThreshold')}</span>
          <input
            type="number"
            min={1}
            max={100}
            defaultValue={map.completion_threshold_percent ?? '90'}
            key={`ct-${map.completion_threshold_percent}`}
            onBlur={(e) => save('completion_threshold_percent', e.target.value)}
            className="w-24 rounded border border-slate-300 px-2 py-1 text-sm"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={map.resume_from_last_position === '1'}
            onChange={(e) => save('resume_from_last_position', e.target.checked ? '1' : '0')}
          />
          {t('settings.resume')}
        </label>
      </Section>

      <Section title={t('settings.appearance')}>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600">{t('settings.theme')}</span>
          <div className="w-40">
            <Select value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}>
              <option value="light">{t('settings.light')}</option>
              <option value="dark">{t('settings.dark')}</option>
            </Select>
          </div>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600">{t('settings.language')}</span>
          <div className="w-40">
            <Select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
              <option value="en">English</option>
              <option value="am">አማርኛ</option>
            </Select>
          </div>
        </div>
      </Section>

      <Section title="Remote students">
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={map.remote_enabled === '1'}
            onChange={(e) => save('remote_enabled', e.target.checked ? '1' : '0')}
          />
          Enable Remote Students (control phones/laptops over the internet)
        </label>
        <TextInput
          label="Server URL"
          placeholder="https://your-app.onrender.com"
          defaultValue={map.remote_server_url ?? ''}
          key={`url-${map.remote_server_url}`}
          onBlur={(e) => save('remote_server_url', e.target.value)}
        />
        <TextInput
          label="Admin token (matches ADMIN_TOKEN on the server)"
          type="password"
          defaultValue={map.remote_admin_token ?? ''}
          key={`tok-${map.remote_admin_token}`}
          onBlur={(e) => save('remote_admin_token', e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${remote?.connected ? 'bg-emerald-500' : 'bg-slate-300'}`}
          />
          <span className="text-sm text-slate-500">
            {remote?.connected
              ? `Connected · ${remote.students.filter((s) => s.online).length} online`
              : 'Not connected'}
          </span>
          {!remote?.connected ? (
            <Button onClick={remoteConnect}>Connect</Button>
          ) : (
            <Button variant="secondary" onClick={remoteDisconnect}>
              Disconnect
            </Button>
          )}
          <Button variant="secondary" onClick={remoteSync} disabled={!remote?.connected}>
            Sync roster now
          </Button>
        </div>
        {remote?.error && !remote.connected && (
          <p className="text-xs text-red-600">{remote.error}</p>
        )}
        <p className="note text-xs text-slate-400">
          Students join at your server URL, sign in with Google (only emails you've added), and
          appear under Live Control. Deploy steps are in server/README.md.
        </p>
      </Section>

      <Section title="Lab browsers (Chrome)">
        <p className="text-xs text-slate-500">
          Play each student's assigned video in their own Chrome profile on this PC, while you keep
          control and watch-time tracking from Live Control. Map each student to their Chrome
          profile below.
        </p>
        <div className="flex items-center gap-2 text-sm">
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full ${lab?.chromeFound ? 'bg-emerald-500' : 'bg-red-500'}`}
          />
          <span className="text-slate-500">
            {lab?.chromeFound ? 'Chrome found on this PC' : 'Chrome not found'}
            {profiles.length > 0 ? ` · ${profiles.length} profile(s)` : ''}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-sm text-slate-600">When I click “Open in Chrome”</span>
          <div className="w-72">
            <Select
              value={map.browser_open_mode === 'youtube' ? 'youtube' : 'managed'}
              onChange={(e) => save('browser_open_mode', e.target.value)}
            >
              <option value="managed">App player — keeps control + watch tracking</option>
              <option value="youtube">Real YouTube page — their account, no control/tracking</option>
            </Select>
          </div>
        </div>
        {map.browser_open_mode === 'youtube' && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
            Direct YouTube mode: students watch the normal YouTube page signed into their own Google
            account, but you cannot control playback and watch time is not recorded in Reports.
          </p>
        )}

        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            disabled={map.browser_open_mode === 'youtube'}
            checked={map.browser_low_quality !== '0'}
            onChange={(e) => save('browser_low_quality', e.target.checked ? '1' : '0')}
          />
          Save bandwidth — request lowest quality (≈144p) in lab browsers
        </label>

        {/* Per-student profile mapping */}
        {lab && lab.students.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            {lab.students.map((s) => {
              const current =
                s.profileDir && profiles.some((p) => p.dir === s.profileDir) ? s.profileDir : ''
              return (
                <div key={s.studentId} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm text-slate-700">{s.name}</div>
                    <div className="truncate text-[11px] text-slate-400">{s.email}</div>
                  </div>
                  <div className="w-56 shrink-0">
                    <Select
                      value={current}
                      onChange={(e) => setProfileFor(s.email, e.target.value)}
                    >
                      <option value="">
                        {profiles.length ? 'Auto / not mapped' : 'No Chrome profiles found'}
                      </option>
                      {profiles.map((p) => (
                        <option key={p.dir} value={p.dir}>
                          {p.name}
                          {p.email ? ` (${p.email})` : ''}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {lab && lab.students.length === 0 && (
          <p className="text-xs text-slate-400">
            No active students yet. Add students first, then map their Chrome profiles here.
          </p>
        )}

        <TextInput
          label="Chrome path (optional — only if Chrome isn't found automatically)"
          placeholder="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
          defaultValue={map.browser_chrome_path ?? ''}
          key={`chrome-${map.browser_chrome_path}`}
          onBlur={(e) => save('browser_chrome_path', e.target.value)}
        />
      </Section>

      <Section title={t('settings.security')}>
        <TextInput
          label={t('auth.currentPassword')}
          type="password"
          value={oldPw}
          onChange={(e) => setOldPw(e.target.value)}
        />
        <TextInput
          label={t('auth.newPassword')}
          type="password"
          value={newPw}
          onChange={(e) => setNewPw(e.target.value)}
        />
        <Button onClick={changePassword} disabled={!oldPw || newPw.length < 4}>
          {t('settings.changePassword')}
        </Button>
      </Section>

      <Section title={t('settings.data')}>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={backup}>
            {t('settings.backup')}
          </Button>
          <Button variant="secondary" onClick={restore}>
            {t('settings.restore')}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          <Button variant="danger" onClick={clearWatch}>
            {t('settings.clearWatch')}
          </Button>
          <Button variant="danger" onClick={clearAll}>
            {t('settings.clearAll')}
          </Button>
        </div>
      </Section>

      <Section title={t('settings.about')}>
        <div className="text-sm text-slate-600">
          {t('settings.version')} {version}
        </div>
      </Section>
    </div>
  )
}
