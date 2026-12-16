import { describe, expect, it } from 'vitest'
import { transposeKeySignature } from '../../src/vue/chart/notation-renderer'

describe('transposeKeySignature', () => {
  it('moves along the circle of fifths with the shorter spelling', () => {
    expect(transposeKeySignature(0, 0, false)).toBe(0)
    expect(transposeKeySignature(0, 2, false)).toBe(2)
    expect(transposeKeySignature(0, 1, false)).toBe(-5)
  })

  it('spells the tritone with sharps unless flats is true', () => {
    expect(transposeKeySignature(0, 6, false)).toBe(6)
    expect(transposeKeySignature(0, 6, true)).toBe(-6)
  })
})
