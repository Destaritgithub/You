import { config as loadEnv } from 'dotenv'

loadEnv()

const isProd = process.env.NODE_ENV === 'production'

function required(name: string, devFallback: string): string {
  const v = process.env[name]
  if (v && v.trim() !== '') return v
  if (isProd) {
    // Fail fast in production rather than run with an insecure default.
    throw new Error(`Missing required environment variable ${name}`)
  }
  // eslint-disable-next-line no-console
  console.warn(`[config] ${name} not set — using an INSECURE development default.`)
  return devFallback
}

/** Comma-separated list of allowed browser origins for CORS (student page + admin). */
function parseOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS
  if (!raw || raw.trim() === '') return [] // empty => reflect any (dev); see cors setup
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export const config = {
  isProd,
  // Default avoids Windows' commonly-reserved 8080. Hosts set PORT themselves.
  port: Number(process.env.PORT ?? 5123),

  // Secret used to sign student/admin JWTs.
  jwtSecret: required('JWT_SECRET', 'dev-insecure-jwt-secret-change-me'),

  // Shared secret the desktop admin presents (over HTTPS) to obtain an admin JWT.
  adminToken: required('ADMIN_TOKEN', 'dev-admin-token'),

  // The code students type/scan to reach the right class.
  classCode: process.env.CLASS_CODE ?? 'CLASS123',

  corsOrigins: parseOrigins(),

  // JWT lifetimes.
  studentTokenTtl: process.env.STUDENT_TOKEN_TTL ?? '12h',
  adminTokenTtl: process.env.ADMIN_TOKEN_TTL ?? '12h',

  // Email / Google verification (wired up in phase R2). Declared here so the
  // config surface is stable.
  email: {
    provider: (process.env.EMAIL_PROVIDER ?? 'console') as 'console' | 'smtp' | 'resend',
    from: process.env.EMAIL_FROM ?? 'Class Video Control <no-reply@example.com>',
    resendApiKey: process.env.RESEND_API_KEY ?? '',
    smtp: {
      host: process.env.SMTP_HOST ?? '',
      port: Number(process.env.SMTP_PORT ?? 587),
      user: process.env.SMTP_USER ?? '',
      pass: process.env.SMTP_PASS ?? ''
    }
  },
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? '',

  // Dev-only bypass so the join flow can be tested without a Google client ID.
  // Always OFF in production. In dev it is ON unless ALLOW_DEV_LOGIN=false.
  allowDevLogin: !isProd && (process.env.ALLOW_DEV_LOGIN ?? 'true') !== 'false',

  // Let any Google-verified student self-register (sign up) on first sign-in,
  // instead of requiring the admin to add their email first. Default ON.
  allowSelfSignup: (process.env.ALLOW_SELF_SIGNUP ?? 'true') !== 'false'
}

export type AppConfig = typeof config
