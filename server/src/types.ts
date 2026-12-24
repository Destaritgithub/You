// Shared server-side types for Remote Students mode.

export type DeviceType = 'phone' | 'tablet' | 'desktop' | 'unknown'

export type RemoteState =
  | 'offline'
  | 'joined' // connected, audio unlocked, no video playing yet
  | 'loading'
  | 'cued'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error'

/** A student the admin has registered, mirrored on the server for this class. */
export interface RemoteStudent {
  email: string // unique identity (lowercased)
  name: string
  groupId: number | null
  groupName: string | null
  videoId: string | null // assigned YouTube id (null = none)
  verified: boolean // true after email/Google verification
  selfSignup: boolean // joined via self-registration (not added by the admin)
  online: boolean
  deviceType: DeviceType
  state: RemoteState
  position: number // seconds
  duration: number
  visible: boolean // page visible/foreground
  lastSeen: number | null // epoch ms
}

/** What the admin sees for each student (safe subset). */
export type RemoteStudentView = RemoteStudent

export interface RosterEntryInput {
  email: string
  name: string
  groupId?: number | null
  groupName?: string | null
  videoId?: string | null
}

/** A playback command an admin sends to one or more students. */
export type RemoteCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'restart' }
  | { type: 'seek'; seconds: number }
  | { type: 'setVolume'; volume: number }
  | { type: 'mute' }
  | { type: 'unmute' }
  | { type: 'loadVideo'; videoId: string; autoplay?: boolean }

/** Who a command targets. */
export type CommandTarget =
  | { kind: 'all' }
  | { kind: 'group'; groupId: number }
  | { kind: 'student'; email: string }

/** Status a student reports up (heartbeat / on change). */
export interface StudentStatusMsg {
  state: RemoteState
  position: number
  duration: number
  visible: boolean
  videoId: string | null
}

// Claims carried in the signed tokens.
export interface StudentClaims {
  sub: string // email
  role: 'student'
  name: string
}
export interface AdminClaims {
  role: 'admin'
}
