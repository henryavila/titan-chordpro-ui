import { describe, expect, it } from 'vitest'
import { scoreRailAt } from '../../src/vue/chart/score-timing'

/** Zero-based beats actually shown while walking `t` at a 60 fps step. */
function beatsSeen(
  seconds: readonly number[],
  beats: readonly number[],
  plays: readonly number[],
  beatSeconds: readonly number[],
  until: number,
  step = 1 / 60,
): number[] {
  const seen: number[] = []
  for (let t = step; t <= until; t += step) {
    const beat = scoreRailAt(seconds, beats, plays, t, beatSeconds).beat
    if (seen[seen.length - 1] !== beat) seen.push(beat)
  }
  return seen
}

describe('scoreRailAt', () => {
  it('has no bar at or before the top', () => {
    expect(scoreRailAt([2, 2], [4, 4], [1, 1], 0)).toEqual({ bar: -1, beat: 0, beats: 4, index: 0 })
    expect(scoreRailAt([2, 2], [3, 3], [1, 1], -0.5)).toEqual({ bar: -1, beat: 0, beats: 3, index: 0 })
  })

  it('counts the beat of the current bar and returns to 1 on the barline', () => {
    const seconds = [2, 2, 2]
    const beats = [4, 4, 4]
    const plays = [1, 1, 1]
    const beatSeconds = [0.5, 0.5, 0.5]
    expect(scoreRailAt(seconds, beats, plays, 0.1, beatSeconds).beat).toBe(0)
    expect(scoreRailAt(seconds, beats, plays, 0.6, beatSeconds).beat).toBe(1)
    expect(scoreRailAt(seconds, beats, plays, 1.1, beatSeconds).beat).toBe(2)
    expect(scoreRailAt(seconds, beats, plays, 1.6, beatSeconds).beat).toBe(3)
    // The band moves to bar 2 exactly at 2s: the rail is already back at 1.
    expect(scoreRailAt(seconds, beats, plays, 2, beatSeconds)).toEqual({ bar: 1, beat: 0, beats: 4, index: 0 })
  })

  it('reads the sounding beat when the playhead enters the middle of a bar', () => {
    // Dragging to 1.3s into a 2.5s 4/4 bar is beat 3 (0-based 2), measured
    // from the barline — not a fresh count from the first frame seen there.
    const seconds = [2.5, 2.5]
    const beats = [4, 4]
    const beatSeconds = [0.625, 0.625]
    expect(scoreRailAt(seconds, beats, [1, 1], 2.5 + 1.3, beatSeconds).beat).toBe(2)
    expect(scoreRailAt(seconds, beats, [1, 1], 2.5 + 2.4, beatSeconds).beat).toBe(3)
    // Moving back inside the same bar keeps the real beat, never clamps to 1.
    expect(scoreRailAt(seconds, beats, [1, 1], 2.5 + 1.9, beatSeconds).beat).toBe(3)
    expect(scoreRailAt(seconds, beats, [1, 1], 2.4, beatSeconds).beat).toBe(3)
  })

  it('keeps a pickup beat as written: the beat duration does not shrink with the bar', () => {
    // One quarter of anacrusis in 4/4: a single beat at 0.5s, then a full bar.
    const seconds = [0.5, 2.5]
    const beats = [1, 4]
    const plays = [1, 1]
    const beatSeconds = [0.5, 0.625]
    expect(scoreRailAt(seconds, beats, plays, 0.1, beatSeconds)).toEqual({ bar: 0, beat: 0, beats: 1, index: 0 })
    expect(scoreRailAt(seconds, beats, plays, 0.4, beatSeconds)).toEqual({ bar: 0, beat: 0, beats: 1, index: 0 })
    expect(scoreRailAt(seconds, beats, plays, 0.5, beatSeconds)).toEqual({ bar: 1, beat: 0, beats: 4, index: 0 })
    expect(scoreRailAt(seconds, beats, plays, 0.5 + 0.7, beatSeconds).beat).toBe(1)

    // Two eighths of pickup fill one and a half quarter beats: it still shows
    // beats 1 and 2 at the written beat length.
    const half = scoreRailAt([0.75, 2.5], [2, 4], [1, 1], 0.7, [0.5, 0.625])
    expect(half).toEqual({ bar: 0, beat: 1, beats: 2, index: 1 })
  })

  it('shows every beat in order at a fast tempo', () => {
    // 0.5s bar at 240 BPM: a beat every 0.125s, well under the one-second
    // progress tick that used to skip beats.
    const seconds = [0.5, 0.5, 0.5]
    const beats = [4, 4, 4]
    const plays = [1, 1, 1]
    const beatSeconds = [0.125, 0.125, 0.125]
    expect(beatsSeen(seconds, beats, plays, beatSeconds, 1.5)).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3])
  })

  it('honours the bar time signature instead of a song-wide four', () => {
    const rail = scoreRailAt([3, 3], [3, 3], [1, 1], 2.1)
    expect(rail).toEqual({ bar: 0, beat: 2, beats: 3, index: 2 })
  })

  it('cycles the beat once per play while a repeated bar holds the band', () => {
    // One 4/4 bar played four times: 8s of page time, 16 click beats.
    const seconds = [8]
    const beats = [4]
    const plays = [4]
    const beatSeconds = [0.5]
    expect(scoreRailAt(seconds, beats, plays, 0.4, beatSeconds).beat).toBe(0)
    expect(scoreRailAt(seconds, beats, plays, 0.6, beatSeconds).beat).toBe(1)
    expect(scoreRailAt(seconds, beats, plays, 1.9, beatSeconds).beat).toBe(3)
    // Second pass starts with 1 while the band is still on the same bar.
    expect(scoreRailAt(seconds, beats, plays, 2.1, beatSeconds).beat).toBe(0)
    expect(scoreRailAt(seconds, beats, plays, 7.9, beatSeconds).beat).toBe(3)
  })

  it('skips zero-length bars and keeps the bar their own meter', () => {
    expect(scoreRailAt([0, 2], [4, 3], [1, 1], 1.4)).toEqual({ bar: 1, beat: 2, beats: 3, index: 2 })
  })

  it('restarts a repeated fractional pickup on beat 1 at each pass', () => {
    // Two passes of a 1.5-beat pickup: pass 1 runs 0–0.75s, pass 2 starts there.
    // The written beats are 0.5s apart, so pass 2's beat 1 lands at 0.75s —
    // the average-length fallback below puts beat 2 there instead.
    const marks = [[
      { at: 0, beat: 0 },
      { at: 0.5, beat: 1 },
      { at: 0.75, beat: 0 },
      { at: 1.25, beat: 1 },
    ]]
    expect(scoreRailAt([1.5], [2], [2], 0.75, [0.5], marks)).toEqual({ bar: 0, beat: 0, beats: 2, index: 2 })
    expect(scoreRailAt([1.5], [2], [2], 0.74, [0.5], marks).beat).toBe(1)
    expect(scoreRailAt([1.5], [2], [2], 0.75, [0.5]).beat).toBe(1)
  })
})
