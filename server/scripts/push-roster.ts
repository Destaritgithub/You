/**
 * Push a small test roster to a deployed (or local) Remote Students server.
 *
 * It logs in with your ADMIN_TOKEN to get an admin JWT, then uploads a roster
 * containing one student (your email). Use it to seed a class so you can test
 * signing in from a phone before the desktop app pushes the real roster.
 *
 * Nothing is hard-coded: the server URL, admin token and email all come from
 * environment variables (or CLI args), so no secrets live in this file.
 *
 * Required env vars:
 *   SERVER_URL     e.g. https://your-app.onrender.com   (or http://localhost:5123)
 *   ADMIN_TOKEN    the ADMIN_TOKEN you set on the server
 *   STUDENT_EMAIL  the Google email allowed to join (your email)
 * Optional:
 *   STUDENT_NAME   default "Test Student"
 *   STUDENT_GROUP  e.g. "Grade 5A"
 *   VIDEO_ID       a YouTube video id to pre-assign, e.g. dQw4w9WgXcQ
 *
 * Run (from the `server` folder):
 *   npx tsx scripts/push-roster.ts
 */

interface RosterStudent {
  email: string
  name: string
  groupName?: string | null
  videoId?: string | null
}

function requireEnv(name: string, cliValue?: string): string {
  const v = (cliValue ?? process.env[name] ?? '').trim()
  if (!v) {
    console.error(`\nMissing ${name}. Set it first, e.g. in PowerShell:\n  $env:${name}="..."\n`)
    process.exit(1)
  }
  return v
}

async function main(): Promise<void> {
  // Allow optional positional args: node push-roster.ts <SERVER_URL> <STUDENT_EMAIL>
  const [argUrl, argEmail] = process.argv.slice(2)

  const serverUrl = requireEnv('SERVER_URL', argUrl).replace(/\/+$/, '')
  const adminToken = requireEnv('ADMIN_TOKEN')
  const email = requireEnv('STUDENT_EMAIL', argEmail).toLowerCase()
  const name = (process.env.STUDENT_NAME ?? 'Test Student').trim()
  const groupName = process.env.STUDENT_GROUP?.trim() || null
  const videoId = process.env.VIDEO_ID?.trim() || null

  console.log(`Server:  ${serverUrl}`)
  console.log(`Student: ${name} <${email}>${groupName ? ` · ${groupName}` : ''}${videoId ? ` · video ${videoId}` : ''}`)

  // 1) Exchange the admin token for an admin JWT.
  const loginRes = await fetch(`${serverUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: adminToken })
  }).catch((e) => {
    console.error(`\nCould not reach ${serverUrl}: ${(e as Error).message}`)
    process.exit(1)
  })
  if (!loginRes.ok) {
    console.error(`\nAdmin login failed (HTTP ${loginRes.status}). Check SERVER_URL and ADMIN_TOKEN.`)
    process.exit(1)
  }
  const { token } = (await loginRes.json()) as { token: string }

  // 2) Upload the roster (this REPLACES the server's current roster).
  const students: RosterStudent[] = [{ email, name, groupName, videoId }]
  const rosterRes = await fetch(`${serverUrl}/api/admin/roster`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ students })
  })
  const body = await rosterRes.json().catch(() => ({}))
  if (!rosterRes.ok) {
    console.error(`\nRoster upload failed (HTTP ${rosterRes.status}): ${JSON.stringify(body)}`)
    process.exit(1)
  }

  console.log(`\n✅ Uploaded ${(body as { count?: number }).count ?? students.length} student(s).`)
  console.log('Now open the server URL on a phone, enter the class code, and sign in with that email.')
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
