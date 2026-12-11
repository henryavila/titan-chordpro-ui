import type { model } from '@coderline/alphatab'
import { describe, expect, it } from 'vitest'
import { timingFromScore } from '../../src/vue/chart/score-timing'

function bar(actual: number, full: number, tempoRatios: number[], numerator = 2, denominator = 4) {
  return {
    timeSignatureNumerator: numerator,
    timeSignatureDenominator: denominator,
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

  it('counts a pickup only the beats it reaches, at the written beat length', () => {
    // One quarter of anacrusis in 4/4 at 120: half a second, ONE beat, and
    // that beat still lasts a quarter note (0.5s), not a squeezed measure.
    const score = { tempo: 120, masterBars: [bar(960, 3840, [], 4, 4), bar(3840, 3840, [], 4, 4)] } as unknown as model.Score
    const timing = timingFromScore(score, 'trecho', 1)
    expect(timing.beats).toEqual([1, 4])
    expect(timing.beatSeconds[0]).toBeCloseTo(0.5, 6)
    expect(timing.beatSeconds[1]).toBeCloseTo(0.5, 6)
    expect(timing.beatMarks?.[0]).toEqual([{ at: 0, beat: 0 }])
    expect(timing.beatMarks?.[1]?.map((mark) => mark.at)).toEqual([0, 0.5, 1, 1.5])
  })

  it('counts a compound 6/8 bar in two dotted-quarter beats', () => {
    // 6/8 at 120: the bar lasts 1.5s and is felt as TWO beats, each a dotted
    // quarter (0.75s) — not six eighths and not four quarters.
    const score = { tempo: 120, masterBars: [bar(2880, 2880, [], 6, 8)] } as unknown as model.Score
    const timing = timingFromScore(score, 'trecho', 1)
    expect(timing.beats).toEqual([2])
    expect(timing.beatSeconds[0]).toBeCloseTo(0.75, 6)
    expect(timing.beatMarks?.[0]?.map((mark) => mark.at)).toEqual([0, 0.75])
  })

  it('places beats on the bar tempo map instead of an average', () => {
    // 4/4 at 120 changing to 60 halfway: beat 3 starts at 1.0s (not 1.5s,
    // which is where four equal thirds of the 3s bar would put it).
    const score = { tempo: 120, masterBars: [bar(3840, 3840, [0.5], 4, 4)] } as unknown as model.Score
    const timing = timingFromScore(score, 'trecho', 1)
    expect(timing.seconds[0]).toBeCloseTo(3, 6)
    expect(timing.beatMarks?.[0]?.map((mark) => mark.at)).toEqual([0, 0.5, 1, 2])
  })

  it('restarts the beat count on beat 1 when a repeat runs at another tempo', () => {
    // Bar 1 plays at 120, bar 2 then sets 60, and bar 1 repeats at the 60 it
    // inherited: pass 2 starts on beat 1 and its beats are one second apart.
    const score = {
      tempo: 120,
      masterBars: [bar(3840, 3840, [], 4, 4), bar(3840, 3840, [0], 4, 4)],
    } as unknown as model.Score
    const timing = timingFromScore(score, 'trecho', 1, undefined, [0, 1, 0])
    expect(timing.plays).toEqual([2, 1])
    expect(timing.beatMarks?.[0]?.map((mark) => mark.at)).toEqual([0, 0.5, 1, 1.5, 2, 3, 4, 5])
    expect(timing.beatMarks?.[0]?.map((mark) => mark.beat)).toEqual([0, 1, 2, 3, 0, 1, 2, 3])
    // A bar's marks live inside that bar's page time, never at song time: bar
    // 2 is the one that starts later, and its first mark must still be 0.
    expect(timing.beatMarks?.[1]?.map((mark) => mark.at)).toEqual([0, 1, 2, 3])
  })
})
