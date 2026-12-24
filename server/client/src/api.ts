// Tiny API client for the student page. Talks to the server over same-origin
// (in production) or via the Vite dev proxy (in development).

export interface PublicConfig {
  googleClientId: string | null
  allowDevLogin: boolean
  allowSelfSignup: boolean
}

export interface StudentSelf {
  email: string
  name: string
  verified: boolean
  groupName: string | null
  videoId: string | null
}

const TOKEN_KEY = 'cvc.student.token'

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    /* ignore */
  }
}
export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

async function parse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`)
  return data as T
}

export async function getPublicConfig(): Promise<PublicConfig> {
  return parse(await fetch('/api/public-config'))
}

export async function fetchMe(token: string): Promise<StudentSelf> {
  const res = await fetch('/api/student/me', { headers: { authorization: `Bearer ${token}` } })
  const data = await parse<{ student: StudentSelf }>(res)
  return data.student
}

export async function googleLogin(code: string, credential: string): Promise<{ token: string; student: StudentSelf }> {
  const res = await fetch('/api/student/google', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, credential })
  })
  return parse(res)
}

export async function devLogin(code: string, email: string): Promise<{ token: string; student: StudentSelf }> {
  const res = await fetch('/api/student/dev-login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, email })
  })
  return parse(res)
}
