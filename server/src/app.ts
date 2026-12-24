import express, { type Request, type Response, type NextFunction } from 'express'
import helmet from 'helmet'
import { join } from 'path'
import { config } from './config'
import { store } from './store'
import { signAdminToken, verifyAdminToken, signStudentToken, verifyStudentToken } from './jwt'
import { corsMiddleware, apiLimiter, adminLoginLimiter, verifyRequestLimiter } from './security'
import { verifyGoogleCredential, AuthError } from './studentAuth'
import type { RosterEntryInput } from './types'

function classCodeMatches(input: unknown): boolean {
  return (
    typeof input === 'string' &&
    input.trim().toUpperCase() === config.classCode.trim().toUpperCase()
  )
}

/** Safe student-facing view of their own record. */
function studentSelf(email: string): Record<string, unknown> | null {
  const s = store.get(email)
  if (!s) return null
  return {
    email: s.email,
    name: s.name,
    verified: s.verified,
    groupName: s.groupName,
    videoId: s.videoId
  }
}

// Small hand-written validators (no third-party dependency). Each throws an
// Error with a human message on bad input; routes turn that into a 400.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function asRecord(v: unknown, label: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${label} is invalid`)
  return v as Record<string, unknown>
}

function cleanEmail(v: unknown, label: string): string {
  const s = String(v ?? '').trim().toLowerCase()
  if (!EMAIL_RE.test(s)) throw new Error(`${label}: invalid email`)
  return s
}

function optVideoId(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null
  return String(v).slice(0, 20)
}

function parseRoster(body: unknown): RosterEntryInput[] {
  const students = asRecord(body, 'body').students
  if (!Array.isArray(students)) throw new Error('students must be an array')
  if (students.length > 2000) throw new Error('too many students (max 2000)')
  return students.map((raw, i) => {
    const s = asRecord(raw, `students[${i}]`)
    const name = String(s.name ?? '').trim()
    if (!name) throw new Error(`students[${i}]: name is required`)
    const groupId =
      s.groupId === undefined || s.groupId === null
        ? null
        : Number.isInteger(s.groupId) && (s.groupId as number) > 0
          ? (s.groupId as number)
          : null
    return {
      email: cleanEmail(s.email, `students[${i}]`),
      name,
      groupId,
      groupName: s.groupName == null ? null : String(s.groupName),
      videoId: optVideoId(s.videoId)
    }
  })
}

function parseAssignment(body: unknown): { email: string; videoId: string | null } {
  const b = asRecord(body, 'body')
  return { email: cleanEmail(b.email, 'email'), videoId: optVideoId(b.videoId) }
}

/** Require a valid admin JWT in the Authorization header. */
function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  try {
    verifyAdminToken(token)
    next()
  } catch {
    res.status(401).json({ error: 'Unauthorized' })
  }
}

export function createApp(): express.Express {
  const app = express()

  // Behind Render/Railway's proxy; needed for correct client IPs (rate limiting).
  app.set('trust proxy', 1)

  // Content-Security-Policy scoped to exactly what the student page needs:
  // our own assets, the YouTube IFrame player, Google Identity Services, and a
  // Socket.IO connection back to this origin. Everything else is blocked.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            "'unsafe-inline'",
            'https://accounts.google.com',
            'https://apis.google.com',
            'https://www.youtube.com',
            'https://s.ytimg.com'
          ],
          frameSrc: [
            'https://www.youtube.com',
            'https://www.youtube-nocookie.com',
            'https://accounts.google.com'
          ],
          connectSrc: ["'self'", 'https:', 'wss:', 'ws:'],
          imgSrc: ["'self'", 'data:', 'https:'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://accounts.google.com'],
          fontSrc: ["'self'", 'https:', 'data:'],
          baseUri: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          // Only force https in production (local dev is plain http).
          upgradeInsecureRequests: config.isProd ? [] : null
        }
      },
      // YouTube's iframe needs embedding allowed; COEP would block it.
      crossOriginEmbedderPolicy: false,
      // Google Sign-In opens a popup and talks back via postMessage. Helmet's
      // default COOP ("same-origin") severs that link and leaves the student on
      // a blank screen after choosing an account — allow popups so GIS works.
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }
    })
  )
  app.use(corsMiddleware)
  app.use(express.json({ limit: '1mb' }))

  // --- health & public config ---
  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'class-video-control-server', time: Date.now() })
  })
  app.get('/api/public-config', (_req, res) => {
    // Safe, non-secret values the student page needs.
    res.json({
      googleClientId: config.googleClientId || null,
      allowDevLogin: config.allowDevLogin,
      allowSelfSignup: config.allowSelfSignup
    })
  })

  // --- admin REST ---
  app.use('/api', apiLimiter)

  app.post('/api/admin/login', adminLoginLimiter, (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : ''
    if (token !== config.adminToken) {
      res.status(401).json({ error: 'Invalid admin token' })
      return
    }
    res.json({ token: signAdminToken() })
  })

  app.post('/api/admin/roster', requireAdmin, (req, res) => {
    let students: RosterEntryInput[]
    try {
      students = parseRoster(req.body)
    } catch (e) {
      res.status(400).json({ error: (e as Error).message })
      return
    }
    store.setRoster(students)
    res.json({ ok: true, count: students.length })
  })

  app.post('/api/admin/assignment', requireAdmin, (req, res) => {
    let data: { email: string; videoId: string | null }
    try {
      data = parseAssignment(req.body)
    } catch (e) {
      res.status(400).json({ error: (e as Error).message })
      return
    }
    const s = store.setAssignment(data.email, data.videoId)
    if (!s) {
      res.status(404).json({ error: 'Student not found' })
      return
    }
    res.json({ ok: true })
  })

  app.get('/api/admin/state', requireAdmin, (_req, res) => {
    res.json({ students: store.snapshot(), classCode: config.classCode })
  })

  // --- student sign-in ---

  // Google Identity Services: the browser sends the ID-token "credential".
  app.post('/api/student/google', verifyRequestLimiter, async (req, res) => {
    try {
      if (!classCodeMatches(req.body?.code)) {
        res.status(403).json({ error: 'Wrong class code' })
        return
      }
      const identity = await verifyGoogleCredential(String(req.body?.credential ?? ''))
      if (!store.isAllowed(identity.email)) {
        if (!config.allowSelfSignup) {
          res.status(403).json({
            error: 'This Google account is not on the class list. Ask your teacher to add your email.'
          })
          return
        }
        store.register(identity.email, identity.name) // self sign-up
      }
      store.markVerified(identity.email)
      res.json({
        token: signStudentToken(identity.email, identity.name),
        student: studentSelf(identity.email)
      })
    } catch (e) {
      const err = e as AuthError
      res.status(err.status ?? 401).json({ error: err.message ?? 'Sign-in failed' })
    }
  })

  // Dev-only bypass (never enabled in production): join by typing a rostered
  // email, so the flow can be tested without a Google client id.
  app.post('/api/student/dev-login', verifyRequestLimiter, (req, res) => {
    if (!config.allowDevLogin) {
      res.status(404).json({ error: 'Not available' })
      return
    }
    if (!classCodeMatches(req.body?.code)) {
      res.status(403).json({ error: 'Wrong class code' })
      return
    }
    const email = String(req.body?.email ?? '').trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Enter a valid email.' })
      return
    }
    if (!store.isAllowed(email)) {
      if (!config.allowSelfSignup) {
        res.status(403).json({ error: 'That email is not on the class list.' })
        return
      }
      store.register(email, email.split('@')[0]) // self sign-up (dev)
    }
    store.markVerified(email)
    const name = store.get(email)?.name ?? email
    res.json({ token: signStudentToken(email, name), student: studentSelf(email) })
  })

  // The student page checks/refreshes its own status with its token.
  app.get('/api/student/me', (req, res) => {
    const header = req.headers.authorization ?? ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : ''
    try {
      const claims = verifyStudentToken(token)
      const self = studentSelf(claims.sub)
      if (!self) {
        res.status(404).json({ error: 'You are no longer on the class list.' })
        return
      }
      res.json({ student: self })
    } catch {
      res.status(401).json({ error: 'Session expired, please sign in again.' })
    }
  })

  // --- static student web app (placeholder in R1, real React build in R2) ---
  app.use(express.static(join(__dirname, '..', 'public')))

  return app
}
