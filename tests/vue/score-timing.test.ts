import type { model } from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { timingFromScore } from '../../src/vue/chart/score-timing'

function bar(actual: number, full: number, tempoRatios: number[]) {
  return {
    timeSignatureNumerator: 2,
    timeSignatureDenominator: 4,
    calculateDuration: (respectAnacrusis = true) => respectAnacrusis ? actual : full,
    tempoAutomations: tempoRatios.map((ratioPosition, i) => ({ ratioPosition, value: 60 + i })),
  }
}

describe('score timing', () => {
  it('reads a pickup tempo position against the full metre, not the short bar', () => {
    // alphaTab stores 0.5 for the middle of a 2/4 bar, even when the pickup
    // only plays the last three eighths (1440 of 1920 ticks).
    const score = { tempo: 120, masterBars: [bar(1440, 1920, [0.5])] } as unknown as model.Score
    const timing = timingFromScore(score, 'trecho', 1)
    expect(timing.seconds[0]).toBeCloseTo(1)
    expect(timing.moments[1]?.at).toBeCloseTo(0.5)
    expect(timing.moments[1]?.bpm).toBe(60)
  })

  it('leaves a full bar tempo position untouched', () => {
    const score = { tempo: 120, masterBars: [bar(1920, 1920, [0.5])] } as unknown as model.Score
    const timing = timingFromScore(score, 'trecho', 1)
    expect(timing.seconds[0]).toBeCloseTo(1.5)
    expect(timing.moments[1]?.at).toBeCloseTo(0.5)
  })
})
