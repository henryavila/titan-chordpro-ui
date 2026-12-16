import { describe, expect, it } from 'vitest'
import { barAt } from '../../src/vue/chart/score-timing'

describe('barAt', () => {
  it('returns -1 at or before the top', () => {
    expect(barAt([2, 2], 0)).toBe(-1)
    expect(barAt([2, 2], -0.5)).toBe(-1)
  })

  it('finds the bar containing the playhead', () => {
    expect(barAt([2, 2, 2], 0.5)).toBe(0)
    expect(barAt([2, 2, 2], 2.5)).toBe(1)
    expect(barAt([2, 2, 2], 5.5)).toBe(2)
  })

  it('moves to the later bar on an exact boundary', () => {
    expect(barAt([2, 2, 2], 2)).toBe(1)
    expect(barAt([2, 2, 2], 4)).toBe(2)
  })

  it('stays on the last bar at and beyond the end', () => {
    expect(barAt([2, 2], 4)).toBe(1)
    expect(barAt([2, 2], 99)).toBe(1)
  })

  it('skips zero-length bars', () => {
    expect(barAt([2, 0, 2], 0.5)).toBe(0)
    expect(barAt([2, 0, 2], 2)).toBe(2)
    expect(barAt([2, 0, 2], 3)).toBe(2)
  })

  it('returns -1 when nothing was played', () => {
    expect(barAt([], 1)).toBe(-1)
    expect(barAt([0, 0], 1)).toBe(-1)
  })
})
