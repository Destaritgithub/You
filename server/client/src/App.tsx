import { useEffect, useRef, useState } from 'react'
import {
  getPublicConfig,
  fetchMe,
  googleLogin,
  devLogin,
  getToken,
  setToken,
  clearToken,
  type PublicConfig,
  type StudentSelf
} from './api'
import ClassRoom from './ClassRoom'

type Screen = 'loading' | 'code' | 'signin' | 'done'

/** Wait for the async GIS script to attach window.google (up to ~5s). */
function waitForGoogle(): Promise<NonNullable<Window['google']>> {
  return new Promise((resolve, reject) => {
    if (window.google) return resolve(window.google)
    let tries = 0
    const t = setInterval(() => {
      if (window.google) {
        clearInterval(t)
        resolve(window.google)
      } else if (++tries > 50) {
        clearInterval(t)
        reject(new Error('Google sign-in failed to load. Check your connection.'))
      }
    }, 100)
  })
}

function GoogleButton({
  clientId,
  onCredential,
  onError
}: {
  clientId: string
  onCredential: (credential: string) => void
  onError: (msg: string) => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let cancelled = false
    waitForGoogle()
      .then((g) => {
        if (cancelled || !ref.current) return
        g.accounts.id.initialize({ client_id: clientId, callback: (r) => onCredential(r.credential) })
        g.accounts.id.renderButton(ref.current, {
          theme: 'filled_blue',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: 300
        })
      })
      .catch((e) => onError((e as Error).message))
    return () => {
      cancelled = true
    }
  }, [clientId, onCredential, onError])
  return <div className="gbtn" ref={ref} />
}

export default function App(): JSX.Element {
  const [screen, setScreen] = useState<Screen>('loading')
  const [cfg, setCfg] = useState<PublicConfig | null>(null)
  const [code, setCode] = useState('')
  const [student, setStudent] = useState<StudentSelf | null>(null)
  const [error, setError] = useState('')
  const [devEmail, setDevEmail] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const urlCode = new URLSearchParams(location.search).get('code')
    if (urlCode) setCode(urlCode)

    ;(async () => {
      try {
        setCfg(await getPublicConfig())
      } catch {
        /* keep going; sign-in buttons will reflect missing config */
      }
      const token = getToken()
      if (token) {
        try {
          const me = await fetchMe(token)
          setStudent(me)
          setScreen('done')
          return
        } catch {
          clearToken()
        }
      }
      setScreen('code')
    })()
  }, [])

  const succeed = (token: string, s: StudentSelf): void => {
    setToken(token)
    setStudent(s)
    setError('')
    setScreen('done')
  }

  const onGoogle = async (credential: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const { token, student: s } = await googleLogin(code.trim(), credential)
      succeed(token, s)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const onDevLogin = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const { token, student: s } = await devLogin(code.trim(), devEmail.trim())
      succeed(token, s)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const signOut = (): void => {
    clearToken()
    setStudent(null)
    setDevEmail('')
    setScreen('code')
    try {
      window.google?.accounts.id.disableAutoSelect()
    } catch {
      /* ignore */
    }
  }

  if (screen === 'loading') {
    return (
      <div className="screen">
        <div className="card">
          <div className="logo">🎓</div>
          <p className="sub">Loading…</p>
        </div>
      </div>
    )
  }

  if (screen === 'done' && student) {
    const token = getToken()
    if (token) return <ClassRoom token={token} student={student} onSignOut={signOut} />
    return (
      <div className="screen">
        <div className="card">
          <div className="logo">🎓</div>
          <p className="sub">Your session ended.</p>
          <button className="primary" onClick={signOut}>Sign in again</button>
        </div>
      </div>
    )
  }

  if (screen === 'code') {
    return (
      <div className="screen">
        <div className="card">
          <div className="logo">🎓</div>
          <h1>Join your class</h1>
          <p className="sub">Enter the class code from your teacher.</p>
          <label htmlFor="code">Class code</label>
          <input
            id="code"
            type="text"
            autoCapitalize="characters"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. CLASS123"
          />
          <button className="primary" disabled={code.trim() === ''} onClick={() => setScreen('signin')}>
            Continue
          </button>
        </div>
      </div>
    )
  }

  // screen === 'signin'
  return (
    <div className="screen">
      <div className="card">
        <div className="logo">🔐</div>
        <h1>{cfg?.allowSelfSignup ? 'Sign up or sign in' : 'Sign in'}</h1>
        <p className="sub">
          Class <strong>{code.trim()}</strong>.{' '}
          {cfg?.allowSelfSignup
            ? 'Sign in with your Google account to join.'
            : 'Use the Google account your teacher registered.'}
        </p>

        {cfg?.googleClientId ? (
          <GoogleButton clientId={cfg.googleClientId} onCredential={onGoogle} onError={setError} />
        ) : (
          <p className="note">Google sign-in isn't configured on the server yet.</p>
        )}

        {cfg?.allowDevLogin && (
          <div className="dev">
            <div className="divider">developer testing</div>
            <label htmlFor="devEmail">Rostered email (dev only)</label>
            <input
              id="devEmail"
              type="email"
              value={devEmail}
              onChange={(e) => setDevEmail(e.target.value)}
              placeholder="student@example.com"
            />
            <button className="primary" disabled={busy || devEmail.trim() === ''} onClick={onDevLogin}>
              {busy ? 'Signing in…' : 'Dev sign-in'}
            </button>
          </div>
        )}

        {error && <div className="error">{error}</div>}

        <button className="link" onClick={() => setScreen('code')}>
          ← Change class code
        </button>
      </div>
    </div>
  )
}
