# Build phases

This app is built in phases. Each phase is tested before the next begins.

| Phase | Title                         | Status         |
| ----- | ----------------------------- | -------------- |
| 1     | Foundation                    | ✅ Complete    |
| 2     | Student & video management    | ✅ Complete    |
| 3     | Player tabs & live control    | ✅ Complete    |
| 4     | Watch-time tracking           | ✅ Complete    |
| 5     | Dashboard & reports           | ✅ Complete    |
| 6     | Extras & polish               | 🟡 Core done   |

### Remote Students mode (`/server`) — separate sub-project

| Phase | Title | Status |
| --- | --- | --- |
| R1 | Server foundation | ✅ Complete |
| R2 | Student join + Google sign-in | ✅ Complete |
| R3 | Remote playback & control | ✅ Complete |
| R4 | Desktop integration + remote reports | ✅ Complete |
| R5 | Hardening + deployment polish | ✅ Complete |

**R1 (done)** — standalone Node + TS + Socket.IO + Express server in
[`server/`](server/): JWT auth (student + admin), `helmet`, env-restricted CORS,
rate limiting (api / admin-login / verify-request), an in-memory roster store
(admin is source of truth; keeps verified/online across roster refreshes),
admin REST (`login`, `roster`, `assignment`, `state`), `/health`, a
connection-test page, authenticated Socket.IO handshake (rostered students only;
admins get live `state`), Dockerfile + `render.yaml` + beginner deploy doc, and
12 passing unit/integration tests. HTTPS is provided by Render/Railway.

**R2 (done)** — mobile-first **React student web app** ([`server/client/`](server/client/))
served by the backend. Flow: enter class code → **Sign in with Google** (Google
Identity Services) → server verifies the Google ID token
([studentAuth.ts](server/src/studentAuth.ts)), confirms the email is on the
admin roster, marks the student **verified**, and issues a student JWT. Only
rostered emails may join; **no passwords**. A **dev-login** bypass (non-prod
only) allows testing the whole flow without a Google client ID. Routes:
`/api/student/google`, `/api/student/dev-login`, `/api/student/me`. 15 passing
tests (incl. wrong-code / not-on-roster / junk-credential paths). The chosen
verification method is **Google only** (email OTP was not implemented, per
request).

**R3 (done)** — remote playback & live control.
- **Student player** ([ClassRoom.tsx](server/client/src/ClassRoom.tsx)): a
  **"Join class"** tap unlocks audio (gesture-unlock trick), then a YouTube
  IFrame player is driven entirely by the teacher. **Screen Wake Lock** while
  playing + visible; **page hidden/visible** is detected and reported; a
  **heartbeat every 10s** while playing & visible (plus immediate reports on
  every state change) sends state + position. Device type (phone/tablet/desktop)
  is detected and sent at handshake. YouTube embed/playback errors are shown
  clearly; tapping the video retries the audio unlock.
- **Socket relay** ([socket.ts](server/src/socket.ts)): students emit
  `student:status`; admins emit `admin:command` with a `{target, command}` where
  target is `all` / `group` / `student` and command is
  play/pause/restart/seek/setVolume/mute/unmute/loadVideo. The server routes to
  the right student room(s), updates the roster store, re-broadcasts `state` to
  all admin consoles, and sends `assigned` so late-joining players load the
  right video. A `loadVideo` also updates the stored assignment.
- **Tested**: an integration test drives the full relay — admin→student command
  delivery, student→admin status reflected in `state` (incl. device type), and
  `loadVideo` reaching the student as both `command` and `assigned` (16 tests
  total). On-device playback / Wake Lock are verified manually (can't be checked
  headlessly). The admin console UI that sends these commands is the desktop app
  (wired in **R4**); R3 was verified with a test admin socket.

**R4 (done)** — desktop admin integration + remote reports.
- **Connection** ([remoteManager.ts](src/main/remote/remoteManager.ts)): the
  desktop connects to the relay server as **admin** (admin token → JWT over
  HTTPS), configured in **Settings → Remote students** (enable, server URL,
  admin token, Connect/Disconnect, Sync roster, live status). Auto-connects on
  launch when enabled.
- **Roster sync**: pushes active students (name, email, group, assigned YouTube
  id) up, so only the admin's emails can join and each gets the right video.
- **Live Control → Remote students** ([RemotePanel.tsx](src/renderer/src/pages/live/RemotePanel.tsx)):
  a card per remote student with online/offline, device type, screen-hidden
  indicator, live state + progress, a **✓ Verified badge**, per-student
  Play/Pause/Restart/Mute/Change-video, and Play/Pause/Restart/Mute/Unmute all.
  Commands go desktop → server → student(s).
- **Remote watch-time in reports**: each heartbeat feeds the **same
  watched-ranges tracker** tagged `source='remote'` (migration v3 adds source
  columns); Reports show a **"Watched on" column — Remote (phone) vs Local (PC
  tab)** and the Excel/CSV export includes it.
- **Tested**: desktop `CVC_SMOKE=7` (6 checks) — remote heartbeats produce the
  same %/seconds via shared ranges logic and are tagged `remote`, local stays
  `local`. 47 desktop + 16 server tests green; no regressions.

**R5 (done)** — hardening + deployment polish.
- **CSP + headers**: a scoped Content-Security-Policy (self + YouTube IFrame +
  Google Identity Services + Socket.IO) via `helmet`, replacing the open policy;
  verified the header is emitted and the page still serves.
- **Socket.IO limits**: 100 KB max payload, 20s ping timeout / 25s interval.
- **Production guard**: the server **refuses to start** with weak/default
  `JWT_SECRET`/`ADMIN_TOKEN` and warns on empty `CORS_ORIGINS` (verified).
- **Deploy docs**: a complete beginner walkthrough (generate secrets → deploy on
  Render → Google OAuth origins → connect the desktop → students join), a
  production checklist, and a security summary in
  [server/README.md](server/README.md).

Remote Students feature (R1–R5) is **complete**.

## Phase 1 — Foundation (done)

- electron-vite + TypeScript scaffold with `npm run dev` and `npm run build:win`
- React + Tailwind admin window with sidebar navigation (Dashboard, Students,
  Groups, Videos, Live Control, Reports, Settings)
- SQLite (via `sql.js`, see deviation note below) in the userData folder, with
  versioned migrations that create the full data model and seed default settings
- Local Express player server bound to `127.0.0.1` on a free port, serving
  `player.html` which loads the YouTube IFrame API
- Secure IPC: `contextIsolation`, no `nodeIntegration`, typed preload bridge,
  input-validating handlers
- Autoplay-without-gesture switch enabled
- electron-builder config for a Windows NSIS installer
- README + smoke test

### Deviation from the plan: database engine

The plan specified `better-sqlite3`. That is a **native** module and must be
compiled with a C++ toolchain + Python, which the development machine does not
have (no Visual Studio C++ build tools, no usable Python), so it cannot be built
here. Per the brief ("use these unless there is a strong reason not to; explain
any change"), this is that strong reason.

We use **`sql.js`** instead — the genuine SQLite engine compiled to WebAssembly.
It requires no native build, keeps everything in a single standard `.sqlite`
file, and exposes the same SQL. The in-memory database is written back to disk
after every change (debounced) and flushed on quit.

The swap is isolated to [`src/main/db/sqljs-driver.ts`](src/main/db/sqljs-driver.ts),
which implements the small slice of the `better-sqlite3` API the rest of the app
uses (`prepare().run/get/all`, `exec`, `pragma`, `transaction`). **To switch
back to native `better-sqlite3` later** (after installing the C++ build tools):
re-add `better-sqlite3`, replace the body of `src/main/db/index.ts` to open a
`better-sqlite3` database, and delete `sqljs-driver.ts`. No other file changes,
and the existing `.sqlite` data file is fully compatible.

## Phase 2 — Student & video management (done)

- **Groups**: create, rename, edit description, delete (students become
  ungrouped), with case-insensitive unique names (migration v2).
- **Students**: add, edit, activate/deactivate, delete (with confirmation and
  cascade), live search by name/email, filter by group / no-group / active-only,
  and multi-select → bulk move to a group.
- **Bulk import** from CSV / XLSX / XLS ([SheetJS](https://sheetjs.com)): file
  picker → parsed, column-order-detected, per-row validated **preview**
  (importable / duplicate / invalid, colour-coded) → commit. Duplicate emails
  (in-file and already-in-app) are skipped; groups are auto-created by name. All
  rows are re-validated in the main process on commit (never trusts the UI).
- **Video library**: paste any YouTube link → validate + fetch title/thumbnail
  via oEmbed (graceful offline fallback) → preview → save; dedupes by video id;
  delete with confirmation.
- **Assign a video**: to everyone active, to a group, or to hand-picked students
  (searchable multi-select). Enforces one active assignment per student and logs
  an `assigned` event.
- **Tested**: a pure YouTube-URL-parser unit suite (`npm test`, 9 cases across
  all link shapes) plus a runtime service-layer self-test (17 checks) runnable
  with `CVC_SMOKE=2` against a throwaway database.

### New/changed files in Phase 2
- `src/shared/youtube.ts` — pure URL parser & helpers
- `src/main/validation.ts` — IPC input validators
- `src/main/services/{groups,students,videos,assignments,import}.ts`
- `src/main/selftest.ts`, migration v2 in `src/main/db/migrations.ts`
- `src/renderer/src/components/ui/*`, `src/renderer/src/context/*`
- Full `Students`, `Groups`, `Videos` pages (+ their modal subcomponents)

## Phase 3 — Player tabs & live control (done)

- **Isolated student views**: a dedicated **Player window** hosts one
  `WebContentsView` per active student, each on its own
  `persist:student-<id>` **session partition** (separate cookies/storage/cache),
  loaded from the local http player server (never `file://`). Each view shows a
  header (name · email · status · time) above the video.
- **View modes**: **Tabs** (one student at a time, switch via the tab strip) and
  **Grid** (auto-tiled, near-square layout). **Fullscreen** toggle (use on a
  second monitor). The window chrome is a small "shell" page that reports its
  measured height so views are placed precisely beneath it.
- **Live Control page**: a card per student with assigned-video thumbnail, live
  status (Loading / Ready / Playing / Paused / Buffering / Ended / Error),
  position / duration + progress bar, and per-student controls: Play, Pause,
  Restart, Seek (`m:ss`), Volume, Mute/Unmute, Change video, Audio focus,
  Reload. Updates in real time.
- **Global + per-group** controls: Play / Pause / Restart / Mute / Unmute all,
  scoped to Everyone or a chosen group.
- **Audio focus**: give one tab sole sound (all others muted) to avoid noise
  when many tabs play on one PC.
- **Autoplay on command**: pressing Play starts the video with no click inside
  the tab (the `no-user-gesture-required` switch).
- **Clear error handling**: YouTube error codes 2 / 5 / 100 / 101 / 150 map to
  friendly messages; embed-disabled shows *"This video does not allow embedding
  — choose another video."* A crashed tab shows an error + **Reload** and never
  takes down the app (`render-process-gone` handled).
- **Command/status flow** is exactly: Admin UI → IPC → main `PlayerManager` →
  the right view's preload bridge → YouTube API, and status back the same way.
- **Tested**: pure unit tests for grid-layout math and YouTube error messages
  (`npm test`), plus a deterministic integration self-test (`CVC_SMOKE=3`) that
  opens the real window and confirms status round-trips through the full IPC
  bridge, the right partitions/views are created, and view-mode/audio-focus/
  close all work.

### New/changed files in Phase 3
- `src/shared/{ytError,playerLayout,channels}.ts` (pure + channel names)
- `src/main/player/playerManager.ts` — the window, views & bridge
- `src/preload/{player,shell}.ts` — the two view/chrome bridges
- `resources/player/player.html` (full player) + `resources/player/shell.html`
- `src/renderer/src/pages/LiveControl.tsx` + `pages/live/StudentCard.tsx`
- player IPC in `src/main/ipc/index.ts`, admin bridge in `src/preload/index.ts`,
  `runPlayerSmoke` in `src/main/selftest.ts`

## Phase 4 — Watch-time tracking (done)

Tracking runs in the main process, driven by the live status stream that
already flows into `PlayerManager` (so there is no duplicate timing source).

- **Real playback only**: time is counted only during `playing` ticks. Pauses,
  buffering and ended states stop the clock, so they never count.
- **Unique watched ranges**: each forward playback slice is merged into a union
  of `[start,end]` ranges (`src/shared/ranges.ts`), so **seeking ahead or
  rewatching never inflates "% watched"**. `total_seconds_played` is stored
  separately and *does* grow when rewatching.
- **Seek handling**: a position jump larger than the elapsed time (or backwards)
  is treated as a seek — the skipped gap is not filled, and a `seek` event is
  logged.
- **Heartbeat**: progress is sampled every second but **persisted to the DB
  every `heartbeat_interval_seconds` (default 10s)**, plus on pause/stop/close,
  keeping writes light.
- **Completion**: marked when `percent_watched ≥ completion_threshold_percent`
  (default 90%).
- **Resume**: if `resume_from_last_position` is on, a student's video reopens at
  their last position (unless already completed).
- **Events**: `play`, `pause`, `ended`, `buffering`, `error`, `seek` written to
  `events_log`; `watch_sessions` opened on first play and finalised (with
  `ended_at` + `seconds_played`) on video change / window close / quit;
  `watch_progress` holds the cumulative union, %, totals, last position and
  completion per (student, video).
- **Tested**: pure unit tests for the range-merge/coverage/percentage logic
  (`npm test`), plus a deterministic tracking self-test (`CVC_SMOKE=4`) that
  feeds synthetic play/seek/pause sequences and asserts the stored progress,
  completion, session finalisation and seek-event logging.

### New/changed files in Phase 4
- `src/shared/ranges.ts` (+ `src/test/ranges.test.ts`)
- `src/main/player/tracking.ts`, `src/main/services/settings.ts`
- `resumeSeconds` added to `PlayerInit` (player.html seeks on ready);
  tracking wired into `playerManager.ts` + quit handler; `runTrackingSelfTest`

## Phase 5 — Dashboard & reports (done)

- **Dashboard** ([Dashboard.tsx](src/renderer/src/pages/Dashboard.tsx)): total
  & active students, **playing now** (live, auto-refreshes every 8s), watch time
  **today** and **this week**, **completion rate**, **most-watched videos**, and
  two simple charts — **watch time per student** and **completion per group**
  (lightweight accessible bars, no chart dependency).
- **Reports** ([Reports.tsx](src/renderer/src/pages/Reports.tsx)): a row per
  student+video (name, email, group, video, time played, % watched, completed,
  last active). **Filter** by date range, group and video; **sort** by any
  column. Rows without progress but with an active assignment show as 0%.
- **Per-student detail** ([StudentDetailModal.tsx](src/renderer/src/pages/reports/StudentDetailModal.tsx)):
  click any row for that student's progress-per-video, watch-session history,
  and an events timeline (play/pause/seek/ended/error/assigned).
- **Export** to **Excel (.xlsx)** and **CSV** via a native save dialog
  (SheetJS), honouring the current filters.
- **Tested**: a reports/dashboard self-test (`CVC_SMOKE=5`) seeds progress
  through the tracker and asserts dashboard aggregates (completion rate,
  most-watched, per-group completion, today's watch time), report rows and
  filters, and per-student detail — **16 checks pass**.

### New/changed files in Phase 5
- `src/main/services/reports.ts` (dashboard, report, detail, export)
- `src/renderer/src/lib/format.ts`, `src/renderer/src/components/ui/Bars.tsx`
- `Dashboard`, `Reports` pages + `reports/StudentDetailModal.tsx`
- reports IPC in `src/main/ipc/index.ts`, bridge in `src/preload/index.ts`,
  `runReportsSelfTest` in `src/main/selftest.ts`

## Phase 6 — Extras & polish (core done)

**Implemented and tested:**
- **Clear data / "Start new record"** (your request): a Dashboard button clears
  all watch history (sessions, progress, events) while keeping the roster,
  groups and videos. Also available in Settings, alongside **Clear all data**
  (wipes content, keeps settings + password).
- **Backup & restore**: save the whole database to a `.sqlite` file and restore
  from one (validates the SQLite header, closes the player window, swaps the
  file and reloads).
- **Admin login**: a password gate on launch (set on first run). Hashed with
  **Node's built-in `scrypt`** — the brief said bcrypt, but bcrypt is a native
  module this machine can't compile (same reason as sql.js); scrypt is a strong,
  dependency-free KDF. Change password from Settings.
- **Settings page**: default volume, heartbeat interval, completion threshold,
  resume toggle, theme, language, change password, backup/restore, clear data,
  version — all validated in the main process.
- **Light / dark theme**: toggled in Settings, persisted, applied app-wide.
- **Bilingual UI (English / አማርኛ)**: switchable in Settings; navigation,
  dashboard, settings and auth screens translated (framework in place for the
  rest; untranslated keys fall back to English).
- **File logging**: `<userData>/logs/main.log` (rotates at ~2 MB), captures
  uncaught errors.
- **Performance guard**: a low-memory warning when opening many player tabs.
- **App icon + installer**: generated `build/icon.png`; `npm run build:win`
  produces the NSIS installer.
- **Tested**: Phase 6 self-test (`CVC_SMOKE=6`) — 20 checks across scrypt
  hashing/login/change-password, settings validation, and clear-watch /
  clear-all behaviour.

**Deferred (not yet built)** — each is a sizeable feature on its own:
- Quiz checkpoints (pause at a timestamp, ask a question, record the answer)
- Scheduling (start a video for a group at a set time)
- Playlists (auto-advance through a sequence)

### New/changed files in Phase 6
- `src/main/services/{auth,data}.ts`, `settings.ts` (updateSetting), `logger.ts`
- `src/renderer/src/i18n/*`, `context/Theme.tsx`, `AuthGate.tsx`, `Settings` page
- Dashboard "Start new record"; dark-mode CSS in `index.css`; `build/icon.png`
- auth/data/settings IPC + bridge; `runExtrasSelfTest`
