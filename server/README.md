# Class Video Control — Remote Students server

A small **Node + TypeScript + Socket.IO** server that lets students join a class
from their **phone/laptop browser** and have their YouTube playback controlled
remotely by the desktop admin app. This is the `/server` component; the desktop
app lives in the repository root.

> Built in phases. **R1** (server foundation), **R2** (Google sign-in) and
> **R3** (remote playback & control) are complete. Desktop admin integration
> (R4) comes next.
>
> **R3:** after signing in, the student taps **Join class** (unlocks audio),
> then a YouTube player is controlled remotely by the teacher. The phone keeps
> the screen awake while playing (Wake Lock), reports when the page is
> hidden/shown, and sends a heartbeat every 10s while playing. Commands flow
> admin → server → the right student(s); status flows back to every admin
> console. Until the desktop admin UI lands in R4, you can drive commands with a
> Socket.IO admin client (`auth: { role: 'admin', token: <admin JWT> }`, emit
> `admin:command` with `{ target, command }`).

---

## Student sign-in (R2)

Students open the class link, enter the **class code**, and **Sign in with
Google**. The server verifies the Google ID token, checks the email is on the
roster the admin registered, marks the student **verified**, and issues a
student JWT. Only rostered emails can join; **no passwords are ever collected**.

### Running the student page locally
Two terminals:
```bash
# terminal 1 — backend
cd server && npm run dev           # http://localhost:5123

# terminal 2 — student web app with hot reload
cd server && npm run dev:client    # http://localhost:5173  (proxies /api to 5123)
```
Open **http://localhost:5173** on your computer or phone. For production, `npm run
build` compiles the client into `public/` and the backend serves it at `/`.

### Setting up "Sign in with Google" (one time)
1. In [Google Cloud Console](https://console.cloud.google.com/) → **APIs &
   Services → Credentials → Create credentials → OAuth client ID → Web
   application**.
2. Under **Authorized JavaScript origins** add the URLs the page is served from:
   - `http://localhost:5173` (dev client) and `http://localhost:5123` (dev backend)
   - your production URL, e.g. `https://your-app.onrender.com`
3. Copy the **Client ID** into the server env as `GOOGLE_CLIENT_ID` (and set the
   same value anywhere the admin needs it later). Restart the server.

### Testing without Google (dev only)
When `NODE_ENV` is not `production`, a **Dev sign-in** box appears on the
sign-in screen (and `POST /api/student/dev-login` is enabled): type any rostered
email to get a token and test the whole flow with no Google setup. This is
**always disabled in production** (set `ALLOW_DEV_LOGIN=false` to force it off in
dev too).

---

## Run it locally (for a beginner)

1. Install **Node.js 20+**.
2. In a terminal:
   ```bash
   cd server
   npm install
   cp .env.example .env     # on Windows PowerShell: copy .env.example .env
   npm run dev
   ```
3. Open **http://localhost:5123** — you should see a green "Server online" dot.
4. Health check: **http://localhost:5123/health** returns `{"ok":true,...}`.

The dev console prints the **class code** and **admin token** it's using.

### Useful commands
| Command | What it does |
| --- | --- |
| `npm run dev` | Run with auto-reload |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server |
| `npm test` | Run unit + integration tests |
| `npm run typecheck` | Type-check only |

---

## Deploy with HTTPS (free)

Both options give you a public **https://** URL (TLS is handled for you).

### Option A — Render
1. Push this repo to GitHub.
2. On [render.com](https://render.com): **New + → Blueprint**, pick the repo.
   Render reads [`render.yaml`](render.yaml) (root dir `server`).
3. When prompted, set the secret env vars:
   - `JWT_SECRET` — a long random string
   - `ADMIN_TOKEN` — a private token (you'll paste this into the desktop app)
   - `CLASS_CODE` — e.g. `MATH101`
   - `CORS_ORIGINS` — your Render URL, e.g. `https://your-app.onrender.com`
4. Deploy. Visit `https://your-app.onrender.com/health`.

### Option B — Railway
1. Push to GitHub. On [railway.app](https://railway.app): **New Project → Deploy
   from GitHub repo**.
2. Set **Root Directory** to `server`. Railway auto-detects Node
   (`npm install`, `npm run build`, `npm start`).
3. Add the same environment variables as above (Railway sets `PORT` itself).
4. Generate a domain under **Settings → Networking**; test `/health`.

> The included [`Dockerfile`](Dockerfile) also works on any container host.

---

## Full deployment walkthrough (beginner, ~15 min)

This gets students joining from their phones with the desktop app controlling
them over the internet.

**1. Generate two strong secrets.** Run this twice and copy each value:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Use the first as `JWT_SECRET`, the second as `ADMIN_TOKEN`.

**2. Deploy the server** (Render is easiest):
   - Push this repository to GitHub.
   - Render → **New + → Blueprint** → pick the repo (it reads `render.yaml`,
     root dir `server`). The build runs `npm ci && npm run build`, which also
     builds the student web app into `public/`.
   - Set env vars: `JWT_SECRET`, `ADMIN_TOKEN` (from step 1), `CLASS_CODE`
     (e.g. `MATH101`), and `CORS_ORIGINS` = your Render URL (e.g.
     `https://your-app.onrender.com`). Leave `EMAIL_PROVIDER=console`.
   - Deploy, then open `https://your-app.onrender.com/health` → `{"ok":true}`.
   - The server **refuses to start in production** with weak/default
     `JWT_SECRET`/`ADMIN_TOKEN`, so use the random values from step 1.

**3. Set up Google Sign-In** (so students prove who they are):
   - Google Cloud Console → **Credentials → OAuth client ID → Web application**.
   - **Authorized JavaScript origins**: add your server URL
     (`https://your-app.onrender.com`). For local testing also add
     `http://localhost:5173` and `http://localhost:5123`.
   - Copy the **Client ID** into the server's `GOOGLE_CLIENT_ID` env var; redeploy.

**4. Connect the desktop app:** open **Settings → Remote students**, tick
   **Enable**, paste the **Server URL** and the **ADMIN_TOKEN** from step 1, and
   click **Connect**. Your student roster is pushed up automatically.

**5. Students join:** share the URL (and class code). Each student opens it,
   signs in with the Google account **you registered** for them, and taps
   **Join class**. They appear under **Live Control → Remote students**; you can
   Play/Pause/Seek/Change-video per student, per group, or all at once, and
   their watch time shows in **Reports** marked *Remote (phone)*.

### Production checklist
- [ ] `JWT_SECRET` and `ADMIN_TOKEN` are long random strings (not the examples).
- [ ] `CORS_ORIGINS` is set to your exact public URL.
- [ ] `GOOGLE_CLIENT_ID` set and your URL is an authorized origin in Google Cloud.
- [ ] `NODE_ENV=production` (Render/Railway set this; the dev-login bypass is then off).
- [ ] You can open `/health` and the student page over **https://**.

---

## Security summary

- **JWT** on every socket and admin route; `ADMIN_TOKEN` never leaves the admin.
- **Rate limiting** on admin login and student sign-in/verification requests.
- **CORS** restricted by `CORS_ORIGINS` in production.
- **CSP + helmet** headers scoped to self + YouTube + Google Identity Services.
- **Socket.IO** payloads capped (100 KB) with prompt dead-connection timeouts.
- **No passwords** are ever collected; identity is Google sign-in only, and only
  emails the admin registered may join.
- Production **won't start** with weak `JWT_SECRET`/`ADMIN_TOKEN`.

---

## Environment variables

See [`.env.example`](.env.example). The important ones:

| Variable | Purpose |
| --- | --- |
| `JWT_SECRET` | Signs student/admin login tokens — **keep secret** |
| `ADMIN_TOKEN` | Shared secret the desktop admin presents to connect |
| `CLASS_CODE` | Code students enter to reach the class |
| `CORS_ORIGINS` | Allowed browser origins (your public URL) in production |
| `EMAIL_*`, `GOOGLE_CLIENT_ID` | Student verification (phase R2) |

---

## API (R1)

| Method & path | Auth | Purpose |
| --- | --- | --- |
| `GET /health` | — | Liveness check |
| `GET /api/public-config` | — | Non-secret config for the student page |
| `POST /api/admin/login` | `ADMIN_TOKEN` in body | Exchange for an admin JWT |
| `POST /api/admin/roster` | admin JWT | Replace the class roster |
| `POST /api/admin/assignment` | admin JWT | Set a student's assigned video |
| `GET /api/admin/state` | admin JWT | Current roster + live status |
| `POST /api/student/google` | class code + Google credential | Verify Google sign-in → student JWT |
| `POST /api/student/dev-login` | class code + email (dev only) | Test join without Google |
| `GET /api/student/me` | student JWT | The student's own status |

**Socket.IO** handshake auth: `{ role: 'admin' | 'student', token, deviceType? }`.
Admins join the `admins` room and receive `state` updates; students must be on
the roster. Command routing and heartbeats arrive in R3.

## Security

JWT auth on every socket and admin route; `ADMIN_TOKEN` never leaves the admin;
login + verification endpoints are rate-limited; CORS is restricted by env in
production; `helmet` sets security headers. **No student passwords are ever
collected** — students prove identity by email code or Google, nothing more.
