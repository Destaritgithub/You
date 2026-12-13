import type { Server, Socket } from 'socket.io'
import { verifyStudentToken, verifyAdminToken } from './jwt'
import { store } from './store'
import type { CommandTarget, DeviceType, RemoteCommand, RemoteState, StudentStatusMsg } from './types'

// Socket roles and rooms:
//   admins           -> every connected admin console
//   student:<email>  -> a specific student's device(s)
//
// Flow (R3):
//   student -> 'student:status'  (heartbeat / on change)   -> relayed to admins as 'state'
//   admin   -> 'admin:command'   ({ target, command })      -> relayed to the right student(s) as 'command'
//   server  -> 'assigned'        ({ videoId })              -> tells a student which video to load

interface SocketData {
  role: 'admin' | 'student'
  email?: string
  deviceType?: DeviceType
}

const VALID_STATES: RemoteState[] = [
  'offline', 'joined', 'loading', 'cued', 'playing', 'paused', 'buffering', 'ended', 'error'
]

function broadcastState(io: Server): void {
  io.to('admins').emit('state', { students: store.snapshot() })
}

/** Validate an admin command payload (admins are trusted but shapes are checked). */
function parseCommand(raw: unknown): RemoteCommand | null {
  if (typeof raw !== 'object' || raw === null) return null
  const c = raw as Record<string, unknown>
  switch (c.type) {
    case 'play':
    case 'pause':
    case 'restart':
    case 'mute':
    case 'unmute':
      return { type: c.type }
    case 'seek':
      return typeof c.seconds === 'number' && c.seconds >= 0 ? { type: 'seek', seconds: c.seconds } : null
    case 'setVolume':
      return typeof c.volume === 'number' && c.volume >= 0 && c.volume <= 100
        ? { type: 'setVolume', volume: c.volume }
        : null
    case 'loadVideo':
      return typeof c.videoId === 'string' && c.videoId.length <= 20
        ? { type: 'loadVideo', videoId: c.videoId, autoplay: c.autoplay === true }
        : null
    default:
      return null
  }
}

function parseTarget(raw: unknown): CommandTarget | null {
  if (typeof raw !== 'object' || raw === null) return null
  const t = raw as Record<string, unknown>
  if (t.kind === 'all') return { kind: 'all' }
  if (t.kind === 'group' && typeof t.groupId === 'number') return { kind: 'group', groupId: t.groupId }
  if (t.kind === 'student' && typeof t.email === 'string')
    return { kind: 'student', email: t.email.toLowerCase() }
  return null
}

/** Resolve a target to the set of student emails it addresses. */
function resolveTargets(target: CommandTarget): string[] {
  switch (target.kind) {
    case 'all':
      return store.all().map((s) => s.email)
    case 'group':
      return store.all().filter((s) => s.groupId === target.groupId).map((s) => s.email)
    case 'student':
      return store.isAllowed(target.email) ? [target.email] : []
  }
}

export function setupSocket(io: Server): void {
  // Auth handshake: client passes { role, token } (+ deviceType for students).
  io.use((socket, next) => {
    const auth = socket.handshake.auth ?? {}
    try {
      if (auth.role === 'admin') {
        verifyAdminToken(String(auth.token ?? ''))
        ;(socket.data as SocketData).role = 'admin'
        return next()
      }
      if (auth.role === 'student') {
        const claims = verifyStudentToken(String(auth.token ?? ''))
        if (!store.isAllowed(claims.sub)) return next(new Error('Not registered for this class'))
        const data = socket.data as SocketData
        data.role = 'student'
        data.email = claims.sub
        data.deviceType = ['phone', 'tablet', 'desktop'].includes(auth.deviceType)
          ? auth.deviceType
          : 'unknown'
        return next()
      }
      return next(new Error('Unknown role'))
    } catch {
      return next(new Error('Authentication failed'))
    }
  })

  io.on('connection', (socket: Socket) => {
    const data = socket.data as SocketData

    if (data.role === 'admin') {
      socket.join('admins')
      socket.emit('state', { students: store.snapshot() })

      socket.on('admin:command', (msg: { target?: unknown; command?: unknown }) => {
        const target = parseTarget(msg?.target)
        const command = parseCommand(msg?.command)
        if (!target || !command) return
        const emails = resolveTargets(target)
        let assignmentChanged = false
        for (const email of emails) {
          if (command.type === 'loadVideo') {
            store.setAssignment(email, command.videoId)
            assignmentChanged = true
            io.to(`student:${email}`).emit('assigned', { videoId: command.videoId })
          }
          io.to(`student:${email}`).emit('command', command)
        }
        if (assignmentChanged) broadcastState(io)
      })
      return
    }

    // --- student ---
    const email = data.email as string
    socket.join(`student:${email}`)
    store.setOnline(email, true, data.deviceType)
    store.updateStatus(email, { state: 'joined' })
    socket.emit('assigned', { videoId: store.get(email)?.videoId ?? null })
    broadcastState(io)

    socket.on('student:status', (msg: Partial<StudentStatusMsg>) => {
      const state = VALID_STATES.includes(msg?.state as RemoteState) ? (msg!.state as RemoteState) : undefined
      const updated = store.updateStatus(email, {
        state,
        position: typeof msg?.position === 'number' ? msg.position : undefined,
        duration: typeof msg?.duration === 'number' ? msg.duration : undefined,
        visible: typeof msg?.visible === 'boolean' ? msg.visible : undefined,
        videoId: typeof msg?.videoId === 'string' || msg?.videoId === null ? msg?.videoId ?? null : undefined
      })
      // Targeted per-student event (one per heartbeat) for admins that track
      // watch time, plus the full-roster broadcast for the live UI.
      if (updated) {
        io.to('admins').emit('student:status', {
          email: updated.email,
          name: updated.name,
          deviceType: updated.deviceType,
          verified: updated.verified,
          state: updated.state,
          position: updated.position,
          duration: updated.duration,
          visible: updated.visible,
          videoId: updated.videoId
        })
      }
      broadcastState(io)
    })

    socket.on('disconnect', () => {
      const room = io.sockets.adapter.rooms.get(`student:${email}`)
      if (!room || room.size === 0) {
        store.setOnline(email, false)
        broadcastState(io)
      }
    })
  })
}
