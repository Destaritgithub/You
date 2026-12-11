import { describe, it, expect } from 'vitest'

// Phase 1 smoke test so `npm test` runs green from day one.
// The real unit tests (YouTube URL parser in Phase 2, watched-ranges merge in
// Phase 4) are added alongside those modules.
describe('phase 1 smoke test', () => {
  it('runs the test runner', () => {
    expect(1 + 1).toBe(2)
  })
})
