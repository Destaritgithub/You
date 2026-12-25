import type { SqlJsConnection } from './sqljs-driver'

// A migration is a numbered step that moves the schema forward by exactly one
// version. We store the current version in SQLite's built-in `user_version`
// pragma, so migrations run once and only once, in order.
interface Migration {
  version: number
  name: string
  up: (db: SqlJsConnection) => void
}

const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial-schema',
    up: (db) => {
      db.exec(`
        CREATE TABLE groups (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL UNIQUE,
          description TEXT
        );

        CREATE TABLE students (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          full_name  TEXT NOT NULL,
          email      TEXT NOT NULL UNIQUE,
          phone      TEXT,
          group_id   INTEGER REFERENCES groups(id) ON DELETE SET NULL,
          notes      TEXT,
          is_active  INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX idx_students_group ON students(group_id);
        CREATE INDEX idx_students_active ON students(is_active);

        CREATE TABLE videos (
          id               INTEGER PRIMARY KEY AUTOINCREMENT,
          title            TEXT NOT NULL,
          youtube_url      TEXT NOT NULL,
          youtube_id       TEXT NOT NULL,
          duration_seconds INTEGER,
          thumbnail_url    TEXT,
          created_at       TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE assignments (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          video_id    INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
          is_active   INTEGER NOT NULL DEFAULT 1,
          assigned_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX idx_assignments_student ON assignments(student_id);
        -- Only one active assignment per student (enforced at the DB level).
        CREATE UNIQUE INDEX idx_assignments_one_active
          ON assignments(student_id) WHERE is_active = 1;

        CREATE TABLE watch_sessions (
          id             INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id     INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          video_id       INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
          started_at     TEXT NOT NULL DEFAULT (datetime('now')),
          ended_at       TEXT,
          seconds_played REAL NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_watch_sessions_student ON watch_sessions(student_id);

        CREATE TABLE watch_progress (
          student_id           INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          video_id             INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
          watched_ranges       TEXT NOT NULL DEFAULT '[]',
          percent_watched      REAL NOT NULL DEFAULT 0,
          total_seconds_played REAL NOT NULL DEFAULT 0,
          last_position        REAL NOT NULL DEFAULT 0,
          completed            INTEGER NOT NULL DEFAULT 0,
          updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (student_id, video_id)
        );

        CREATE TABLE events_log (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          video_id   INTEGER REFERENCES videos(id) ON DELETE SET NULL,
          type       TEXT NOT NULL,
          position   REAL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX idx_events_student ON events_log(student_id);
        CREATE INDEX idx_events_type ON events_log(type);

        CREATE TABLE settings (
          key   TEXT PRIMARY KEY,
          value TEXT
        );
      `)

      // Seed sensible default settings. The admin password hash stays empty
      // until it is set on first run (Phase 6).
      const seed = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
      const defaults: Record<string, string> = {
        admin_password_hash: '',
        default_volume: '100',
        heartbeat_interval_seconds: '10',
        completion_threshold_percent: '90',
        resume_from_last_position: '0',
        theme: 'light',
        language: 'en'
      }
      for (const [key, value] of Object.entries(defaults)) {
        seed.run(key, value)
      }
    }
  },
  {
    version: 2,
    name: 'case-insensitive-group-names',
    up: (db) => {
      // The column-level UNIQUE on groups.name is case-sensitive. Group names
      // should be unique regardless of case ("Grade 10 A" == "grade 10 a"), so
      // add a case-insensitive unique index.
      db.exec('CREATE UNIQUE INDEX idx_groups_name_nocase ON groups(name COLLATE NOCASE)')
    }
  },
  {
    version: 3,
    name: 'watch-source',
    up: (db) => {
      // Record whether watch time came from a local PC tab or a remote device
      // (phone/web). 'local' keeps existing rows behaving as before.
      db.exec("ALTER TABLE watch_sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'local'")
      db.exec("ALTER TABLE watch_progress ADD COLUMN last_source TEXT NOT NULL DEFAULT 'local'")
    }
  },
  {
    version: 4,
    name: 'student-self-registered',
    up: (db) => {
      // Mark students who signed themselves up on their phone (Google sign-in)
      // vs. those the admin added. They are managed identically; this is only
      // so the admin can see at a glance where a student came from.
      db.exec('ALTER TABLE students ADD COLUMN self_registered INTEGER NOT NULL DEFAULT 0')
      // Backfill rows imported before this flag existed.
      db.exec(
        "UPDATE students SET self_registered = 1 WHERE notes = 'Self-registered via Google'"
      )
    }
  },
  {
    version: 5,
    name: 'video-playlists',
    up: (db) => {
      // A videos row can now represent a whole YouTube playlist. 'video' keeps
      // existing rows behaving exactly as before; 'playlist' rows store the
      // playlist id in playlist_id (and in youtube_id for dedup convenience).
      db.exec("ALTER TABLE videos ADD COLUMN kind TEXT NOT NULL DEFAULT 'video'")
      db.exec('ALTER TABLE videos ADD COLUMN playlist_id TEXT')
    }
  }
]

/**
 * Run every migration whose version is greater than the database's current
 * user_version, in order, each in its own transaction.
 */
export function runMigrations(db: SqlJsConnection): void {
  const current = db.pragma('user_version', { simple: true }) as number
  const pending = migrations
    .filter((m) => m.version > current)
    .sort((a, b) => a.version - b.version)

  for (const migration of pending) {
    const tx = db.transaction(() => {
      migration.up(db)
      // user_version only accepts a literal, so we build the pragma string.
      db.pragma(`user_version = ${migration.version}`)
    })
    tx()
    // eslint-disable-next-line no-console
    console.log(`[db] applied migration ${migration.version} (${migration.name})`)
  }
}
