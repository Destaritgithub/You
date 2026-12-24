import { describe, it, expect, beforeEach } from 'vitest'
import { store } from '../src/store'

describe('store', () => {
  beforeEach(() => store.reset())

  it('only allows emails on the roster (case-insensitive)', () => {
    store.setRoster([{ email: 'Sara@Example.com', name: 'Sara' }])
    expect(store.isAllowed('sara@example.com')).toBe(true)
    expect(store.isAllowed('SARA@EXAMPLE.COM')).toBe(true)
    expect(store.isAllowed('nobody@example.com')).toBe(false)
  })

  it('keeps verified/online status across a roster refresh', () => {
    store.setRoster([{ email: 'a@x.com', name: 'A' }])
    store.markVerified('a@x.com')
    store.setOnline('a@x.com', true, 'phone')
    // Admin pushes an updated roster (same email, new name)
    store.setRoster([{ email: 'a@x.com', name: 'A (edited)' }, { email: 'b@x.com', name: 'B' }])
    const a = store.get('a@x.com')!
    expect(a.name).toBe('A (edited)')
    expect(a.verified).toBe(true)
    expect(a.online).toBe(true)
    expect(a.deviceType).toBe('phone')
    expect(store.get('b@x.com')!.verified).toBe(false)
  })

  it('sets assignment and status', () => {
    store.setRoster([{ email: 'a@x.com', name: 'A' }])
    store.setAssignment('a@x.com', 'dQw4w9WgXcQ')
    expect(store.get('a@x.com')!.videoId).toBe('dQw4w9WgXcQ')
    store.updateStatus('a@x.com', { state: 'playing', position: 12, duration: 100, visible: true })
    const a = store.get('a@x.com')!
    expect(a.state).toBe('playing')
    expect(a.position).toBe(12)
  })

  it('self-signup registers and survives an admin roster refresh', () => {
    const s = store.register('new@x.com', 'New Kid')
    expect(s.verified).toBe(true)
    expect(s.selfSignup).toBe(true)
    // Admin pushes a roster that does NOT include the self-signup.
    store.setRoster([{ email: 'a@x.com', name: 'A' }])
    expect(store.isAllowed('new@x.com')).toBe(true) // preserved
    expect(store.isAllowed('a@x.com')).toBe(true)
    // Registering an email the admin already has just marks verified.
    const a = store.register('a@x.com', 'A')
    expect(a.selfSignup).toBe(false)
    expect(a.verified).toBe(true)
  })

  it('offline clears playing state', () => {
    store.setRoster([{ email: 'a@x.com', name: 'A' }])
    store.updateStatus('a@x.com', { state: 'playing' })
    store.setOnline('a@x.com', false)
    expect(store.get('a@x.com')!.state).toBe('offline')
    expect(store.get('a@x.com')!.online).toBe(false)
  })
})
