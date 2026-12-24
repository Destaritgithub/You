import type { DeviceType, RemoteState, RemoteStudent, RosterEntryInput } from './types'

/**
 * In-memory state for one running class. The desktop admin is the source of
 * truth for the roster and assignments and pushes them up (phase R4); the
 * server keeps just enough to authorise joins, route commands and relay live
 * status. Verification + watch events are reported back to the admin, which
 * persists them, so losing this on a restart only means students re-join.
 */
class Store {
  private students = new Map<string, RemoteStudent>()

  private static key(email: string): string {
    return email.trim().toLowerCase()
  }

  /**
   * Replace the roster from the admin's list, keeping live/verified status for
   * emails that remain. Self-registered students not in the admin's list are
   * preserved (so a sync can't drop someone who just signed up).
   */
  setRoster(entries: RosterEntryInput[]): void {
    const next = new Map<string, RemoteStudent>()
    for (const e of entries) {
      const key = Store.key(e.email)
      if (!key) continue
      const prev = this.students.get(key)
      next.set(key, {
        email: key,
        name: e.name,
        groupId: e.groupId ?? null,
        groupName: e.groupName ?? null,
        videoId: e.videoId ?? null,
        verified: prev?.verified ?? false,
        selfSignup: prev?.selfSignup ?? false,
        online: prev?.online ?? false,
        deviceType: prev?.deviceType ?? 'unknown',
        state: prev?.state ?? 'offline',
        position: prev?.position ?? 0,
        duration: prev?.duration ?? 0,
        visible: prev?.visible ?? false,
        lastSeen: prev?.lastSeen ?? null
      })
    }
    // Keep self-signups the admin's list doesn't include yet.
    for (const [key, s] of this.students) {
      if (s.selfSignup && !next.has(key)) next.set(key, s)
    }
    this.students = next
  }

  /**
   * Register a student who signed up themselves (first Google sign-in). If the
   * admin already has them, just mark verified. Returns the student.
   */
  register(email: string, name: string): RemoteStudent {
    const key = Store.key(email)
    const existing = this.students.get(key)
    if (existing) {
      existing.verified = true
      return existing
    }
    const student: RemoteStudent = {
      email: key,
      name: name || key,
      groupId: null,
      groupName: null,
      videoId: null,
      verified: true,
      selfSignup: true,
      online: false,
      deviceType: 'unknown',
      state: 'offline',
      position: 0,
      duration: 0,
      visible: false,
      lastSeen: null
    }
    this.students.set(key, student)
    return student
  }

  get(email: string): RemoteStudent | undefined {
    return this.students.get(Store.key(email))
  }

  /** Is this email registered by the admin (and therefore allowed to join)? */
  isAllowed(email: string): boolean {
    return this.students.has(Store.key(email))
  }

  all(): RemoteStudent[] {
    return [...this.students.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  markVerified(email: string): RemoteStudent | undefined {
    const s = this.get(email)
    if (s) s.verified = true
    return s
  }

  setAssignment(email: string, videoId: string | null): RemoteStudent | undefined {
    const s = this.get(email)
    if (s) s.videoId = videoId
    return s
  }

  setOnline(email: string, online: boolean, deviceType?: DeviceType): RemoteStudent | undefined {
    const s = this.get(email)
    if (!s) return undefined
    s.online = online
    if (deviceType) s.deviceType = deviceType
    s.lastSeen = Date.now()
    if (!online) s.state = 'offline'
    return s
  }

  updateStatus(
    email: string,
    patch: Partial<Pick<RemoteStudent, 'state' | 'position' | 'duration' | 'visible' | 'videoId'>>
  ): RemoteStudent | undefined {
    const s = this.get(email)
    if (!s) return undefined
    // Assign only keys that are actually present, so an undefined field never
    // clobbers existing state.
    const target = s as unknown as Record<string, unknown>
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) target[k] = v
    }
    s.lastSeen = Date.now()
    return s
  }

  snapshot(): RemoteStudent[] {
    return this.all()
  }

  reset(): void {
    this.students.clear()
  }
}

export const store = new Store()
export { Store }
export type { RemoteState }
