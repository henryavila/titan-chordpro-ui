import { describe, expect, it } from 'vitest'
import { scoreRailAt } from '../../src/vue/chart/score-timing'

describe('scoreRailAt', () => {
  it('has no bar at or before the top', () => {
    expect(scoreRailAt([2, 2], [4, 4], [1, 1], 0)).toEqual({ bar: -1, beat: 0, beats: 4 })
    expect(scoreRailAt([2, 2], [3, 3], [1, 1], -0.5)).toEqual({ bar: -1, beat: 0, beats: 3 })
  })

  it('counts the beat of the current bar and returns to 1 on the barline', () => {
    const seconds = [2, 2, 2]
    const beats = [4, 4, 4]
    const plays = [1, 1, 1]
    expect(scoreRailAt(seconds, beats, plays, 0.1).beat).toBe(0)
    expect(scoreRailAt(seconds, beats, plays, 0.6).beat).toBe(1)
    expect(scoreRailAt(seconds, beats, plays, 1.1).beat).toBe(2)
    expect(scoreRailAt(seconds, beats, plays, 1.6).beat).toBe(3)
    // The band moves to bar 2 exactly at 2s: the rail is already back at 1.
    expect(scoreRailAt(seconds, beats, plays, 2)).toEqual({ bar: 1, beat: 0, beats: 4 })
  })

  it('can anchor the first beat where the band entered the bar', () => {
    // The scroll clock paints bar 2 late (2.7s instead of 2s). Anchoring
    // there keeps the rail on 1 in the same frame the band moves.
    expect(scoreRailAt([2, 2], [4, 4], [1, 1], 2.7, 2.7)).toEqual({ bar: 1, beat: 0, beats: 4 })
    expect(scoreRailAt([2, 2], [4, 4], [1, 1], 3.2, 2.7).beat).toBe(1)
  })

  it('honours the bar time signature instead of a song-wide four', () => {
    const rail = scoreRailAt([3, 3], [3, 3], [1, 1], 2.1)
    expect(rail).toEqual({ bar: 0, beat: 2, beats: 3 })
  })

  it('cycles the beat once per play while a repeated bar holds the band', () => {
    // One 4/4 bar played four times: 8s of page time, 16 click beats.
    const seconds = [8]
    const beats = [4]
    const plays = [4]
    expect(scoreRailAt(seconds, beats, plays, 0.4).beat).toBe(0)
    expect(scoreRailAt(seconds, beats, plays, 0.6).beat).toBe(1)
    expect(scoreRailAt(seconds, beats, plays, 1.9).beat).toBe(3)
    // Second pass starts with 1 while the band is still on the same bar.
    expect(scoreRailAt(seconds, beats, plays, 2.1).beat).toBe(0)
    expect(scoreRailAt(seconds, beats, plays, 7.9).beat).toBe(3)
  })

  it('skips zero-length bars and keeps the bar their own meter', () => {
    expect(scoreRailAt([0, 2], [4, 3], [1, 1], 1.4)).toEqual({ bar: 1, beat: 2, beats: 3 })
  })
})
