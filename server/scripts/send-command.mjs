// Dev helper to test remote control before the desktop admin UI (R4).
// Usage (from the server folder, with the server running):
//   node scripts/send-command.mjs play        # Play All
//   node scripts/send-command.mjs pause
//   node scripts/send-command.mjs restart
//   node scripts/send-command.mjs loadVideo dQw4w9WgXcQ   # assign+load for all
//   node scripts/send-command.mjs seek 30
//
// It logs in with ADMIN_TOKEN from your .env and prints live student state.
import 'dotenv/config'
import { io } from 'socket.io-client'

const base = process.env.BASE ?? 'http://localhost:5123'
const adminToken = process.env.ADMIN_TOKEN ?? 'dev-admin-token'
const type = process.argv[2] ?? 'play'

const command = { type }
if (type === 'loadVideo') command.videoId = process.argv[3] ?? 'dQw4w9WgXcQ'
if (type === 'seek') command.seconds = Number(process.argv[3] ?? 0)
if (type === 'setVolume') command.volume = Number(process.argv[3] ?? 100)

const res = await fetch(`${base}/api/admin/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ token: adminToken })
})
if (!res.ok) {
  console.error('admin login failed:', res.status, await res.text())
  process.exit(1)
}
const { token } = await res.json()

const socket = io(base, { auth: { role: 'admin', token }, transports: ['websocket'] })
socket.on('connect_error', (e) => {
  console.error('connect error:', e.message)
  process.exit(1)
})
socket.on('state', (s) => {
  const line = s.students
    .map((x) => `${x.name}[${x.online ? x.state : 'offline'}${x.deviceType !== 'unknown' ? '/' + x.deviceType : ''}]`)
    .join('  ')
  console.log('state:', line || '(no students)')
})
socket.on('connect', () => {
  socket.emit('admin:command', { target: { kind: 'all' }, command })
  console.log(`sent ${JSON.stringify(command)} to ALL`)
  setTimeout(() => process.exit(0), 1500)
})
