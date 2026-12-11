import { useEffect, useState, type ReactNode } from 'react'
import Button from './components/ui/Button'
import { TextInput } from './components/ui/Form'
import { useToast } from './context/Toast'
import { useI18n } from './i18n'

/**
 * Gate that blocks the app until the admin sets (first run) or enters their
 * password. The unlocked state lives only in memory, so the password is asked
 * again every launch.
 */
export default function AuthGate({ children }: { children: ReactNode }): JSX.Element {
  const { t } = useI18n()
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [needsSetup, setNeedsSetup] = useState(false)
  const [unlocked, setUnlocked] = useState(false)

  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    window.api
      .getAuthState()
      .then((s) => setNeedsSetup(s.needsSetup))
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false))
  }, [toast])

  const submit = async (): Promise<void> => {
    setBusy(true)
    try {
      if (needsSetup) {
        if (pw !== confirm) {
          toast.error(t('auth.mismatch'))
          return
        }
        await window.api.setupPassword(pw)
        toast.success('Password set')
      } else {
        await window.api.login(pw)
      }
      setUnlocked(true)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
      setPw('')
      setConfirm('')
    }
  }

  if (unlocked) return <>{children}</>

  return (
    <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 text-center">
          <div className="text-3xl">🎓</div>
          <h1 className="mt-2 text-lg font-semibold text-slate-800">{t('app.title')}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {loading ? t('common.loading') : needsSetup ? t('auth.setupTitle') : t('auth.loginTitle')}
          </p>
        </div>

        {!loading && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
            className="space-y-4"
          >
            {needsSetup && <p className="text-xs text-slate-500">{t('auth.setupHint')}</p>}
            <TextInput
              label={needsSetup ? t('auth.password') : t('auth.password')}
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              autoFocus
            />
            {needsSetup && (
              <TextInput
                label={t('auth.confirmPassword')}
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            )}
            <Button type="submit" className="w-full" disabled={busy || pw.length < 4}>
              {needsSetup ? t('auth.setPassword') : t('auth.unlock')}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
