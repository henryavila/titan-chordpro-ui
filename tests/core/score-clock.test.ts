import { describe, expect, it } from 'vitest'
import { scoreClock, SCORE_TICKS_PER_QUARTER } from '../../src/core/score-clock'
import { songScoreBlock } from '../../src/core/score-reference'
import { buildTimeline } from '../../src/core/timeline'

const bar = (ticks: number, tempos?: { ratio: number; bpm: number }[]) => ({
  ticks,
  beats: 4,
  meter: '4/4',
  ...(tempos ? { tempos } : {}),
})

describe('score clock', () => {
  it('counts a 4/4 bar at 120 as two seconds', () => {
    const quarter = SCORE_TICKS_PER_QUARTER
    const clock = scoreClock([bar(quarter * 4)], 120)
    expect(clock.seconds).toEqual([2])
    expect(clock.moments).toEqual([{ at: 0, bpm: 120, beats: 4, meter: '4/4' }])
  })

  it('keeps each bar on its own seconds', () => {
    const clock = scoreClock([bar(SCORE_TICKS_PER_QUARTER), bar(SCORE_TICKS_PER_QUARTER * 2)], 120)
    expect(clock.seconds[0]).toBeCloseTo(0.5)
    expect(clock.seconds[1]).toBeCloseTo(1)
  })

  it('applies a tempo change in the middle of the bar', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const clock = scoreClock([bar(ticks, [{ ratio: 0.5, bpm: 60 }])], 120)
    expect(clock.seconds[0]).toBeCloseTo(3)
    expect(clock.moments.map((moment) => moment.bpm)).toEqual([120, 60])
    expect(clock.moments[1]?.at).toBeCloseTo(1)
  })

  it('takes a tempo written on the downbeat before the bar is counted', () => {
    const clock = scoreClock([bar(SCORE_TICKS_PER_QUARTER * 4, [{ ratio: 0, bpm: 60 }])], 120)
    expect(clock.seconds[0]).toBeCloseTo(4)
    expect(clock.moments).toEqual([{ at: 0, bpm: 60, beats: 4, meter: '4/4' }])
  })

  it('counts every bar once without a play order', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const clock = scoreClock(
      [bar(ticks), bar(ticks, [{ ratio: 0, bpm: 60 }]), bar(ticks)],
      120,
    )
    expect(clock.seconds.map((sec) => Math.round(sec * 100) / 100)).toEqual([2, 4, 4])
    expect(clock.plays).toEqual([1, 1, 1])
  })

  it('sums the seconds of every play and counts them', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const bars = [bar(ticks), bar(ticks), bar(ticks)]
    const clock = scoreClock(bars, 120, [0, 1, 0, 1, 2])
    expect(clock.seconds.map((sec) => Math.round(sec * 100) / 100)).toEqual([4, 4, 2])
    expect(clock.plays).toEqual([2, 2, 1])
  })

  it('carries a tempo change in play order into the second play of a bar', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const bars = [bar(ticks), bar(ticks, [{ ratio: 0, bpm: 60 }]), bar(ticks)]
    const clock = scoreClock(bars, 120, [0, 1, 0, 1, 2])
    // Bar 0: 2 s at 120, then 4 s at the 60 carried from bar 1.
    expect(clock.seconds.map((sec) => Math.round(sec * 100) / 100)).toEqual([6, 8, 4])
    expect(clock.plays).toEqual([2, 2, 1])
    // Beat marks are offsets inside the bar, so bar 1 starts its own count at
    // 0 even though it sounds six seconds into the page.
    expect(clock.beatMarks[0]!.map((mark) => mark.at)).toEqual([0, 0.5, 1, 1.5, 2, 3, 4, 5])
    expect(clock.beatMarks[1]!.map((mark) => mark.at)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    // Linear page time: the second play of bar 0 starts after its first 2 s.
    expect(clock.moments).toEqual([
      { at: 0, bpm: 120, beats: 4, meter: '4/4' },
      { at: 2, bpm: 60, beats: 4, meter: '4/4' },
    ])
  })

  it('leaves a never-played bar at 0 s and 0 plays', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const bars = [bar(ticks), bar(ticks), bar(ticks)]
    const clock = scoreClock(bars, 120, [0, 2])
    expect(clock.seconds.map((sec) => Math.round(sec * 100) / 100)).toEqual([2, 0, 2])
    expect(clock.plays).toEqual([1, 0, 1])
    expect(clock.beatMarks[1]).toEqual([])
  })

  it('places beat marks on the tempo steps, not on an average beat', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const clock = scoreClock([bar(ticks, [{ ratio: 0.5, bpm: 60 }])], 120)
    // 2s for the first half at 120, 4s for the second at 60: beats 3 and 4
    // start at 1s and 2s, not at 1.5s and 2.25s as equal thirds would.
    expect(clock.beatMarks[0]!.map((mark) => mark.at)).toEqual([0, 0.5, 1, 2])
    expect(clock.beatMarks[0]!.map((mark) => mark.beat)).toEqual([0, 1, 2, 3])
  })

  it('restarts beat 1 at each pass and follows that pass tempo', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const bars = [bar(ticks), bar(ticks, [{ ratio: 0, bpm: 60 }])]
    const clock = scoreClock(bars, 120, [0, 1, 0])
    // Bar 1: 2s at 120, then 4s at the 60 carried from bar 2.
    expect(clock.beatMarks[0]!.map((mark) => mark.at)).toEqual([0, 0.5, 1, 1.5, 2, 3, 4, 5])
    expect(clock.beatMarks[0]!.map((mark) => mark.beat)).toEqual([0, 1, 2, 3, 0, 1, 2, 3])
  })

  it('uses the written beat unit for a fractional pickup', () => {
    const quarter = SCORE_TICKS_PER_QUARTER
    // Three quarters of a 4/4 bar: three beats, at the written quarter length.
    const pickup = { ticks: quarter * 3, beats: 3, meter: '4/4', beatTicks: quarter }
    const clock = scoreClock([pickup], 120)
    expect(clock.seconds[0]).toBeCloseTo(1.5)
    expect(clock.beatMarks[0]!.map((mark) => mark.at)).toEqual([0, 0.5, 1])
  })

  it('places moments of repeated plays in linear time, sorted', () => {
    const ticks = SCORE_TICKS_PER_QUARTER * 4
    const bars = [bar(ticks, [{ ratio: 0.5, bpm: 60 }])]
    const clock = scoreClock(bars, 120, [0, 0])
    // First play: 1 s at 120 then 2 s at 60. Second play carries the 60.
    expect(clock.seconds[0]).toBeCloseTo(7)
    expect(clock.plays).toEqual([2])
    const ats = clock.moments.map((moment) => moment.at)
    expect([...ats].sort((a, b) => a - b)).toEqual(ats)
    expect(clock.moments).toEqual([
      { at: 0, bpm: 120, beats: 4, meter: '4/4' },
      { at: 1, bpm: 60, beats: 4, meter: '4/4' },
    ])
  })
})

describe('song score block', () => {
  const block = (text: string) => ({ kind: 'score' as const, text })

  it('prefers a score that runs to the end of the file', () => {
    const whole = block('{x_titan_score: src="a.gp" track=1 start=1}')
    const excerpt = block('{x_titan_score: src="b.gp" track=1 start=17 end=24}')
    expect(songScoreBlock([excerpt, whole])).toBe(whole)
  })

  it('drops an explicit range once the file is known to be longer', () => {
    const partial = block('{x_titan_score: src="a.gp" track=1 start=1 end=8}')
    expect(songScoreBlock([partial])).toBe(partial)
    expect(songScoreBlock([partial], 8)).toBe(partial)
    expect(songScoreBlock([partial], 40)).toBeNull()
  })
})

describe('timeline exact seconds', () => {
  it('walks a score slice in the seconds it was given', () => {
    const music = { beats: 0, tail: 0, bars: 0, chords: 0, rows: 0 }
    const timeline = buildTimeline(
      [{ top: 40, h: 200, kind: 'score', music, seconds: 8 }],
      { bpm: 120, beatsPerBar: 4, durationSec: null, barPx: 20, doc: 240, viewport: 100 },
    )
    expect(timeline.bars).toBeCloseTo(8)
    expect(timeline.exact).toBeCloseTo(8)
  })
})
