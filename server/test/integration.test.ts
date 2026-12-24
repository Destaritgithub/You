import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server as HttpServer } from 'http'
import { Server as IOServer } from 'socket.io'
import { io as ioClient, type Socket } from 'socket.io-client'
import { createApp } from '../src/app'
import { setupSocket } from '../src/socket'
import { signStudentToken } from '../src/jwt'
import { store } from '../src/store'
import { config } from '../src/config'

// Use the actually-configured admin token (which may come from a local .env),
// so the test is robust regardless of environment. Pick a wrong token that is
// guaranteed different.
const ADMIN_TOKEN = config.adminToken
const WRONG_TOKEN = `${config.adminToken}-definitely-wrong`

let httpServer: HttpServer
let io: IOServer
let base: string

beforeAll(async () => {
  store.reset()
  const app = createApp()
  httpServer = createServer(app)
  io = new IOServer(httpServer, { cors: { origin: true } })
  setupSocket(io)
  await new Promise<void>((resolve) => httpServer.listen(0, resolve))
  const addr = httpServer.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  base = `http://localhost:${port}`
})

afterAll(async () => {
  io.close()
  await new Promise<void>((resolve) => httpServer.close(() => resolve()))
})

async function connect(auth: Record<string, unknown>): Promise<Socket> {
  const socket = ioClient(base, { auth, transports: ['websocket'], reconnection: false })
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', () => resolve())
    socket.on('connect_error', (e) => reject(e))
    setTimeout(() => reject(new Error('connect timeout')), 4000)
  })
  return socket
}

describe('server integration', () => {
  it('serves /health', async () => {
    const r = await fetch(`${base}/health`)
    const j = await r.json()
    expect(j.ok).toBe(true)
  })

  it('admin login + roster, and rejects a bad token', async () => {
    const bad = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: WRONG_TOKEN })
    })
    expect(bad.status).toBe(401)

    const login = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: ADMIN_TOKEN })
    })
    expect(login.status).toBe(200)
    const { token } = await login.json()
    expect(typeof token).toBe('string')

    const roster = await fetch(`${base}/api/admin/roster`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ students: [{ email: 'stu@example.com', name: 'Stu' }] })
    })
    expect(roster.status).toBe(200)
    expect((await roster.json()).count).toBe(1)
  })

  it('rejects admin routes without a token', async () => {
    const r = await fetch(`${base}/api/admin/state`)
    expect(r.status).toBe(401)
  })

  it('a rostered student can connect; status reaches admins; unknown email is rejected', async () => {
    // Admin console connects first.
    const admin = await connect({ role: 'admin', token: (await adminJwt()) })
    const statePromise = new Promise<any>((resolve) => admin.on('state', (s) => resolve(s)))

    // Rostered student connects with a signed token.
    const good = await connect({
      role: 'student',
      token: signStudentToken('stu@example.com', 'Stu'),
      deviceType: 'phone'
    })
    expect(good.connected).toBe(true)

    const state = await statePromise
    const stu = state.students.find((x: any) => x.email === 'stu@example.com')
    expect(stu).toBeTruthy()
    expect(stu.online).toBe(true)
    expect(stu.deviceType).toBe('phone')

    // A student NOT on the roster must be rejected at the handshake.
    await expect(
      connect({ role: 'student', token: signStudentToken('ghost@example.com', 'Ghost') })
    ).rejects.toBeTruthy()

    good.close()
    admin.close()
  })
})

describe('student sign-in', () => {
  it('dev-login: wrong code, not-on-roster, and happy path', async () => {
    // Ensure the roster has a known student.
    const admin = await adminJwt()
    await fetch(`${base}/api/admin/roster`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ students: [{ email: 'stu@example.com', name: 'Stu' }] })
    })

    // Wrong class code.
    const wrongCode = await fetch(`${base}/api/student/dev-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'NOPE', email: 'stu@example.com' })
    })
    expect(wrongCode.status).toBe(403)

    // Email not on the roster -> self-signup is on by default, so it registers.
    const selfSignup = await fetch(`${base}/api/student/dev-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: config.classCode, email: 'newcomer@example.com' })
    })
    expect(selfSignup.status).toBe(200)
    expect((await selfSignup.json()).student.verified).toBe(true)

    // Happy path -> token + verified student.
    const ok = await fetch(`${base}/api/student/dev-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: config.classCode, email: 'STU@example.com' })
    })
    expect(ok.status).toBe(200)
    const body = await ok.json()
    expect(typeof body.token).toBe('string')
    expect(body.student.verified).toBe(true)

    // /api/student/me with the token returns the student.
    const me = await fetch(`${base}/api/student/me`, {
      headers: { authorization: `Bearer ${body.token}` }
    })
    expect(me.status).toBe(200)
    expect((await me.json()).student.email).toBe('stu@example.com')
  })

  it('google sign-in handles a bad/absent credential safely', async () => {
    const r = await fetch(`${base}/api/student/google`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: config.classCode, credential: 'x.y.z' })
    })
    // 503 when no GOOGLE_CLIENT_ID is set; 400/401 when one is set but the
    // credential is invalid. Never a success for a junk credential.
    if (!config.googleClientId) expect(r.status).toBe(503)
    else expect([400, 401]).toContain(r.status)
  })

  it('/api/student/me rejects a missing/invalid token', async () => {
    const r = await fetch(`${base}/api/student/me`)
    expect(r.status).toBe(401)
  })
})

function withTimeout<T>(p: Promise<T>, ms = 4000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))
  ])
}

describe('remote control relay (R3)', () => {
  it('relays commands admin→student and status student→admin', async () => {
    const adminTok = await adminJwt()
    await fetch(`${base}/api/admin/roster`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ students: [{ email: 'relay@example.com', name: 'Relay' }] })
    })

    const admin = await connect({ role: 'admin', token: adminTok })
    const student = await connect({
      role: 'student',
      token: signStudentToken('relay@example.com', 'Relay'),
      deviceType: 'phone'
    })

    // admin -> student: a play command is delivered to that student
    const cmdP = new Promise<any>((res) => student.on('command', (c) => res(c)))
    admin.emit('admin:command', {
      target: { kind: 'student', email: 'relay@example.com' },
      command: { type: 'play' }
    })
    expect((await withTimeout(cmdP)).type).toBe('play')

    // student -> admin: a status heartbeat updates the admin's state view
    const stateP = new Promise<any>((res) =>
      admin.on('state', (s: any) => {
        const st = s.students.find((x: any) => x.email === 'relay@example.com')
        if (st && st.state === 'playing') res(st)
      })
    )
    student.emit('student:status', {
      state: 'playing', position: 5, duration: 100, visible: true, videoId: 'abc12345678'
    })
    const st = await withTimeout(stateP)
    expect(st.state).toBe('playing')
    expect(st.position).toBe(5)
    expect(st.deviceType).toBe('phone')

    // loadVideo to "all" reaches the student as both 'command' and 'assigned'
    const cmd2P = new Promise<any>((res) => student.on('command', (c) => res(c)))
    const assignP = new Promise<any>((res) => student.on('assigned', (a) => res(a)))
    admin.emit('admin:command', {
      target: { kind: 'all' },
      command: { type: 'loadVideo', videoId: 'newvid00001', autoplay: false }
    })
    expect((await withTimeout(cmd2P)).videoId).toBe('newvid00001')
    expect((await withTimeout(assignP)).videoId).toBe('newvid00001')

    student.close()
    admin.close()
  })
})

async function adminJwt(): Promise<string> {
  const r = await fetch(`${base}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: ADMIN_TOKEN })
  })
  return (await r.json()).token
}
