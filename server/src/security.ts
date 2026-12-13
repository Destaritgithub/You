import rateLimit from 'express-rate-limit'
import cors, { type CorsOptions } from 'cors'
import { config } from './config'

/** CORS for Express + Socket.IO. Empty CORS_ORIGINS reflects any origin (dev). */
export function corsOptions(): CorsOptions {
  if (config.corsOrigins.length === 0) {
    return { origin: true, credentials: true }
  }
  return {
    origin: (origin, cb) => {
      // Allow non-browser clients (no Origin header, e.g. the desktop over Node).
      if (!origin || config.corsOrigins.includes(origin)) cb(null, true)
      else cb(new Error('Not allowed by CORS'))
    },
    credentials: true
  }
}

export function socketCorsOrigin(): true | string[] {
  return config.corsOrigins.length === 0 ? true : config.corsOrigins
}

export const corsMiddleware = cors(corsOptions())

/** General limiter for the API surface. */
export const apiLimiter = rateLimit({
  windowMs: 60_000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false
})

/** Tight limiter for admin login attempts. */
export const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, try again later.' }
})

/**
 * Strict limiter for requesting a verification code (phase R2): a few per
 * window per IP, to prevent email-bombing and brute force.
 */
export const verifyRequestLimiter = rateLimit({
  windowMs: 10 * 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many code requests. Please wait a few minutes.' }
})
