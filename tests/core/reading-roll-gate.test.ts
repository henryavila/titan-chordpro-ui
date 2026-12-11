import { describe, expect, it } from 'vitest'
import { readingRollEnabled } from '../../src/core'

const base = {
  scoreReading: false,
  scoreClockReady: false,
  hasDuration: false,
  scrollRoom: 0,
}

describe('readingRollEnabled', () => {
  it('keeps Rolar live in the Partitura reading even when the score fits', () => {
    expect(
      readingRollEnabled({ ...base, scoreReading: true, scoreClockReady: true }),
    ).toBe(true)
  })

  it('still waits for the score clock in the Partitura reading', () => {
    expect(readingRollEnabled({ ...base, scoreReading: true })).toBe(false)
  })

  it('greys Rolar out on a Cifra/Letra chart that fits the frame', () => {
    expect(
      readingRollEnabled({ ...base, hasDuration: true, scrollRoom: 0 }),
    ).toBe(false)
    expect(
      readingRollEnabled({ ...base, hasDuration: true, scrollRoom: 1 }),
    ).toBe(false)
  })

  it('runs Rolar on a chart with paper and a declared duration', () => {
    expect(
      readingRollEnabled({ ...base, hasDuration: true, scrollRoom: 400 }),
    ).toBe(true)
  })

  it('never rolls a Cifra/Letra chart without {duration:}', () => {
    expect(readingRollEnabled({ ...base, scrollRoom: 400 })).toBe(false)
  })
})
