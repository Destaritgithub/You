import { describe, it, expect } from 'vitest'
import {
  mergeRanges,
  addInterval,
  coverage,
  percentWatched,
  parseRanges,
  serializeRanges,
  type Range
} from '../shared/ranges'

describe('mergeRanges', () => {
  it('merges overlapping ranges', () => {
    expect(mergeRanges([[0, 10], [5, 15]])).toEqual([[0, 15]])
  })
  it('merges adjacent/touching ranges', () => {
    expect(mergeRanges([[0, 1], [1, 2], [2, 3]])).toEqual([[0, 3]])
  })
  it('keeps disjoint ranges and sorts them', () => {
    expect(mergeRanges([[20, 30], [0, 5]])).toEqual([[0, 5], [20, 30]])
  })
  it('drops zero-length and inverted ranges', () => {
    expect(mergeRanges([[5, 5], [10, 8]])).toEqual([])
  })
  it('handles nested ranges', () => {
    expect(mergeRanges([[0, 100], [10, 20]])).toEqual([[0, 100]])
  })
})

describe('addInterval', () => {
  it('adds and merges a new interval', () => {
    const r = addInterval([[0, 10]], 8, 20)
    expect(r).toEqual([[0, 20]])
  })
  it('ignores non-positive intervals', () => {
    expect(addInterval([[0, 10]], 5, 5)).toEqual([[0, 10]])
    expect(addInterval([[0, 10]], 9, 3)).toEqual([[0, 10]])
  })
  it('simulates normal 1-second playback into one contiguous range', () => {
    let r: Range[] = []
    for (let t = 0; t < 10; t++) r = addInterval(r, t, t + 1)
    expect(r).toEqual([[0, 10]])
    expect(coverage(r)).toBe(10)
  })
  it('does not inflate coverage when rewatching the same part', () => {
    let r: Range[] = [[0, 30]]
    r = addInterval(r, 0, 10) // rewatch first 10s
    expect(coverage(r)).toBe(30) // unique coverage unchanged
  })
})

describe('coverage & percentWatched', () => {
  it('sums unique coverage', () => {
    expect(coverage([[0, 10], [20, 25]])).toBe(15)
    expect(coverage([[0, 10], [5, 15]])).toBe(15)
  })
  it('computes clamped percentage', () => {
    expect(percentWatched([[0, 45]], 90)).toBe(50)
    expect(percentWatched([[0, 90]], 90)).toBe(100)
    expect(percentWatched([[0, 200]], 90)).toBe(100) // clamped
    expect(percentWatched([], 90)).toBe(0)
    expect(percentWatched([[0, 10]], 0)).toBe(0) // unknown duration
  })
})

describe('serialize/parse round-trip', () => {
  it('round-trips ranges through JSON', () => {
    const r: Range[] = [[0, 10], [10, 20]]
    expect(parseRanges(serializeRanges(r))).toEqual([[0, 20]])
  })
  it('parse is defensive against junk', () => {
    expect(parseRanges(null)).toEqual([])
    expect(parseRanges('not json')).toEqual([])
    expect(parseRanges('{"a":1}')).toEqual([])
    expect(parseRanges('[[1,2],["x",3],[4]]')).toEqual([[1, 2]])
  })
})
