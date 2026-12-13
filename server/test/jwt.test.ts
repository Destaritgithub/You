import { describe, it, expect } from 'vitest'
import { signStudentToken, verifyStudentToken, signAdminToken, verifyAdminToken } from '../src/jwt'

describe('jwt', () => {
  it('round-trips a student token', () => {
    const token = signStudentToken('Abebe@Example.com', 'Abebe')
    const claims = verifyStudentToken(token)
    expect(claims.role).toBe('student')
    expect(claims.sub).toBe('abebe@example.com') // lowercased
    expect(claims.name).toBe('Abebe')
  })

  it('round-trips an admin token', () => {
    expect(verifyAdminToken(signAdminToken()).role).toBe('admin')
  })

  it('rejects a tampered token', () => {
    const token = signStudentToken('a@b.com', 'A')
    expect(() => verifyStudentToken(token + 'x')).toThrow()
  })

  it('does not accept an admin token as a student token (and vice versa)', () => {
    expect(() => verifyStudentToken(signAdminToken())).toThrow()
    expect(() => verifyAdminToken(signStudentToken('a@b.com', 'A'))).toThrow()
  })
})
