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

  /** Replace the roster. Keeps live/verified status for emails that remain. */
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
        online: prev?.online ?? false,
        deviceType: prev?.deviceType ?? 'unknown',
        state: prev?.state ?? 'offline',
        position: prev?.position ?? 0,
        duration: prev?.duration ?? 0,
        visible: prev?.visible ?? false,
        lastSeen: prev?.lastSeen ?? null
      })
    }
    this.students = next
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
