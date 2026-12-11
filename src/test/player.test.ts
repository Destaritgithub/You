import { describe, it, expect } from 'vitest'
import { gridDimensions, gridLayout } from '../shared/playerLayout'
import { ytErrorMessage, isEmbedBlocked, EMBED_BLOCKED_MESSAGE } from '../shared/ytError'

describe('gridDimensions', () => {
  it('chooses near-square grids', () => {
    expect(gridDimensions(1)).toEqual({ cols: 1, rows: 1 })
    expect(gridDimensions(2)).toEqual({ cols: 2, rows: 1 })
    expect(gridDimensions(4)).toEqual({ cols: 2, rows: 2 })
    expect(gridDimensions(5)).toEqual({ cols: 3, rows: 2 })
    expect(gridDimensions(9)).toEqual({ cols: 3, rows: 3 })
    expect(gridDimensions(10)).toEqual({ cols: 4, rows: 3 })
  })
  it('handles zero', () => {
    expect(gridDimensions(0)).toEqual({ cols: 0, rows: 0 })
  })
})

describe('gridLayout', () => {
  it('returns one rect per tile, all inside the stage', () => {
    const rects = gridLayout(4, 1000, 800, 10)
    expect(rects).toHaveLength(4)
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.width).toBeLessThanOrEqual(1000)
      expect(r.y + r.height).toBeLessThanOrEqual(800)
      expect(r.width).toBeGreaterThan(0)
      expect(r.height).toBeGreaterThan(0)
    }
  })
  it('does not overlap tiles horizontally in a row', () => {
    const rects = gridLayout(2, 1000, 500, 10)
    expect(rects[0].x + rects[0].width).toBeLessThanOrEqual(rects[1].x)
  })
  it('returns empty for degenerate inputs', () => {
    expect(gridLayout(0, 100, 100)).toEqual([])
    expect(gridLayout(3, 0, 100)).toEqual([])
  })
})

describe('ytErrorMessage', () => {
  it('maps known codes', () => {
    expect(ytErrorMessage(2)).toMatch(/invalid video id/i)
    expect(ytErrorMessage(5)).toMatch(/html5/i)
    expect(ytErrorMessage(100)).toMatch(/removed or is private/i)
    expect(ytErrorMessage(101)).toBe(EMBED_BLOCKED_MESSAGE)
    expect(ytErrorMessage(150)).toBe(EMBED_BLOCKED_MESSAGE)
  })
  it('has a fallback for unknown codes', () => {
    expect(ytErrorMessage(999)).toMatch(/code 999/)
  })
  it('flags embed-blocked codes', () => {
    expect(isEmbedBlocked(101)).toBe(true)
    expect(isEmbedBlocked(150)).toBe(true)
    expect(isEmbedBlocked(100)).toBe(false)
  })
})
