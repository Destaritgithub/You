import { OAuth2Client } from 'google-auth-library'
import { config } from './config'

let client: OAuth2Client | null = null
function googleClient(): OAuth2Client {
  if (!client) client = new OAuth2Client(config.googleClientId)
  return client
}

export interface GoogleIdentity {
  email: string
  name: string
  emailVerified: boolean
}

export class AuthError extends Error {
  status: number
  constructor(message: string, status = 401) {
    super(message)
    this.status = status
  }
}

/**
 * Verify a Google Identity Services ID token (the "credential" string the
 * Sign-In button returns) and extract the identity. Audience must match our
 * configured client id.
 */
export async function verifyGoogleCredential(credential: string): Promise<GoogleIdentity> {
  if (!config.googleClientId) {
    throw new AuthError('Google sign-in is not configured on the server', 503)
  }
  if (!credential || typeof credential !== 'string') {
    throw new AuthError('Missing Google credential', 400)
  }
  let payload
  try {
    const ticket = await googleClient().verifyIdToken({
      idToken: credential,
      audience: config.googleClientId
    })
    payload = ticket.getPayload()
  } catch {
    throw new AuthError('Could not verify your Google sign-in', 401)
  }
  if (!payload?.email) throw new AuthError('Google account has no email', 401)
  return {
    email: payload.email.toLowerCase(),
    name: payload.name ?? payload.email,
    emailVerified: payload.email_verified === true
  }
}
