import jwt from 'jsonwebtoken'
import { config } from './config'
import type { AdminClaims, StudentClaims } from './types'

export function signStudentToken(email: string, name: string): string {
  const payload: Omit<StudentClaims, 'sub'> = { role: 'student', name }
  return jwt.sign(payload, config.jwtSecret, {
    subject: email.toLowerCase(),
    expiresIn: config.studentTokenTtl as jwt.SignOptions['expiresIn']
  })
}

export function verifyStudentToken(token: string): StudentClaims {
  const decoded = jwt.verify(token, config.jwtSecret)
  if (typeof decoded !== 'object' || decoded === null) throw new Error('Invalid token')
  const d = decoded as jwt.JwtPayload
  if (d.role !== 'student' || typeof d.sub !== 'string') throw new Error('Not a student token')
  return { sub: d.sub, role: 'student', name: typeof d.name === 'string' ? d.name : '' }
}

export function signAdminToken(): string {
  const payload: AdminClaims = { role: 'admin' }
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.adminTokenTtl as jwt.SignOptions['expiresIn']
  })
}

export function verifyAdminToken(token: string): AdminClaims {
  const decoded = jwt.verify(token, config.jwtSecret)
  if (typeof decoded !== 'object' || decoded === null) throw new Error('Invalid token')
  const d = decoded as jwt.JwtPayload
  if (d.role !== 'admin') throw new Error('Not an admin token')
  return { role: 'admin' }
}
