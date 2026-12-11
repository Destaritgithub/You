# Class Video Control

A Windows desktop app for teachers/admins to assign YouTube videos to students
and control playback (play, pause, restart, seek, volume, mute) for one student,
a group, or everyone at once — while recording exactly how much each student
watched.

Built with **Electron + TypeScript**, **React + Tailwind CSS**, **SQLite**
(via `sql.js`), a tiny local **Express** server for the YouTube player page,
and the **YouTube IFrame Player API**.

> This project is built in phases. **Phase 1 (foundation)** is complete. See
> [PHASES.md](PHASES.md) for what each phase delivers.

> **Note on the database engine.** The original plan used `better-sqlite3`, a
> native module that must be compiled with a C++ toolchain + Python. The
> development machine has neither, so building it is impossible here. We
> therefore use **`sql.js`** — the real SQLite engine compiled to WebAssembly.
> It needs **no native build at all**, stores data in the same single
> `.sqlite` file (a standard SQLite file any tool can open), and runs on any
> machine with just Node. See [PHASES.md](PHASES.md) for how to switch back to
> native `better-sqlite3` later if you install the build tools.

---

## 1. What you need first (one-time setup)

Just **Node.js 20 or newer** — check with `node -v`. No C++ compiler, no
Python, no native build tools. 🎉

---

## 2. Install

Open a terminal in this folder and run:

```bash
npm install
```

This downloads all dependencies. There is **no native compilation step**, so it
works on a plain Node install.

---

## 3. Run in development

```bash
npm run dev
```

This launches the app with hot-reload. You should see the **Class Video Control**
window with a sidebar (Dashboard, Students, Groups, Videos, Live Control,
Reports, Settings) and a Dashboard showing green status cards.

---

## 4. Build the Windows installer

```bash
npm run build:win
```

The installer (`Class Video Control-0.1.0-setup.exe`) is written to the `dist/`
folder. Run it to install the app like any normal Windows program.

To get an unpacked build without an installer (faster, for testing):

```bash
npm run build:unpack
```

---

## 5. Other useful commands

| Command             | What it does                                        |
| ------------------- | --------------------------------------------------- |
| `npm run typecheck` | Type-checks the main, preload and renderer code     |
| `npm test`          | Runs the unit tests (Vitest)                         |
| `npm run build`     | Compiles the app without packaging an installer      |

---

## 5a. First run & everyday use

- On first launch you'll be asked to **set an admin password** (stored hashed;
  no password reset — keep it safe). It's asked again each time the app starts.
- **Settings** (sidebar) covers default volume, heartbeat interval, completion
  threshold, resume-from-last-position, **theme** (light/dark), **language**
  (English / አማርኛ), change password, and **backup / restore / clear data**.
- **Dashboard → Start new record** clears all watch history so you can begin a
  fresh recording session (students, groups and videos are kept).

## 6. Where is my data?

The SQLite database lives in your Windows user data folder, **not** next to the
app, so it survives updates:

```
C:\Users\<you>\AppData\Roaming\class-video-control\class-video-control.sqlite
```

The exact path is shown on the Dashboard under **Paths → Database file**.

---

## 7. Project structure

```
src/
  main/                 Electron main process (Node)
    index.ts            App entry: window, autoplay switch, startup order
    db/
      index.ts          SQLite connection + lifecycle
      sqljs-driver.ts   sql.js (WASM) engine with a better-sqlite3-like API
      migrations.ts     Versioned schema migrations + default settings
    server/
      playerServer.ts   Local Express server for the YouTube player page
    ipc/
      index.ts          Validated IPC handlers
  preload/
    index.ts            Typed, sandboxed bridge exposed as window.api
    index.d.ts          Types for window.api
  renderer/             React + Tailwind admin UI
    index.html
    src/
      App.tsx           Sidebar + page switching
      components/       Sidebar, placeholders
      pages/            Dashboard + one page per sidebar item
  shared/
    types.ts            Types shared between main and renderer
  test/                 Vitest tests
resources/
  player/
    player.html         The page served to each student's isolated tab
```

---

## 8. Troubleshooting

- **App opens but the Dashboard "Database" card is grey / shows an error** →
  Check the terminal for a `[db]` error. The WASM file is loaded from
  `node_modules/sql.js/dist/sql-wasm.wasm`; if `node_modules` is incomplete,
  run `npm install` again.
- **Blank window in `npm run dev`** → Make sure no other process is using the
  Vite dev port; close and re-run `npm run dev`.
- **`npm run build:win` fails with "Cannot create symbolic link … a required
  privilege is not held"** → This is electron-builder extracting its bundled
  signing tool (which contains macOS symlinks); Windows blocks symlink creation
  unless you either **turn on Developer Mode** (Settings → Privacy & security →
  For developers → Developer Mode) **or run the terminal as Administrator**, then
  re-run `npm run build:win`. The app itself still packages to
  `dist\win-unpacked\` (a ready-to-run folder) and `npm run build:unpack`
  produces that folder without needing the installer step.
- **YouTube player shows nothing (later phases)** → The player must be served
  over `http://127.0.0.1` (this app does that automatically); it will not work
  from a `file://` path.

---

## 9. Security notes

- `contextIsolation: true`, `nodeIntegration: false` — the UI cannot touch Node
  directly; it only sees the small typed API in the preload script.
- All IPC inputs are validated in the main process.
- **No student passwords are ever requested or stored.** Students are not signed
  into Google/YouTube; their email is only their identity inside this app.
