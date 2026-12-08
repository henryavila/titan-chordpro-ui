import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { midi, model } from '@coderline/alphatab'
import { loadNotation } from '../../src/vue/chart/notation-loader'
import {
  computePlaybackRange,
  createScorePlayer,
  scorePlayerAvailable,
  type MasterBarTick,
} from '../../src/vue/chart/score-player'

function fixtureMasterBarTicks(score: model.Score): MasterBarTick[] {
  const file = new midi.MidiFile()
  const generator = new midi.MidiFileGenerator(
    score,
    null,
    new midi.AlphaSynthMidiFileHandler(file),
  )
  generator.generate()
  return generator.tickLookup.masterBars.map((lookup) => ({
    index: lookup.masterBar.index,
    start: lookup.start,
    end: lookup.end,
  }))
}

async function loadFixture(name: string): Promise<model.Score> {
  return loadNotation(new Uint8Array(readFileSync(`fixtures/notation/${name}`)))
}

describe('computePlaybackRange', () => {
  it('computes startTick from start and endTick from bar end + 1 on full-song.gp', async () => {
    const score = await loadFixture('full-song.gp')
    const ticks = fixtureMasterBarTicks(score)
    expect(ticks.length).toBeGreaterThanOrEqual(4)

    const bar1 = ticks[0]!
    const bar2 = ticks[1]!
    const bar3 = ticks[2]!
    expect(computePlaybackRange(ticks, 1, 2)).toEqual({
      startTick: bar1.start,
      endTick: bar3.start,
    })
    expect(computePlaybackRange(ticks, 2, 2)).toEqual({
      startTick: bar2.start,
      endTick: bar3.start,
    })
  })

  it('uses the single bar end tick on single-bar notes.gp', async () => {
    const score = await loadFixture('notes.gp')
    const ticks = fixtureMasterBarTicks(score)
    expect(ticks).toHaveLength(1)
    expect(computePlaybackRange(ticks, 1, 1)).toEqual({
      startTick: ticks[0]!.start,
      endTick: ticks[0]!.end,
    })
    expect(computePlaybackRange(ticks, 1)).toEqual({
      startTick: ticks[0]!.start,
      endTick: ticks[0]!.end,
    })
  })

  it('uses the final bar end tick when end reaches the last bar or is omitted', async () => {
    const score = await loadFixture('full-song.gp')
    const ticks = fixtureMasterBarTicks(score)
    const last = ticks[ticks.length - 1]!
    const totalBars = score.masterBars.length

    expect(computePlaybackRange(ticks, 2, totalBars)).toEqual({
      startTick: ticks[1]!.start,
      endTick: last.end,
    })
    expect(computePlaybackRange(ticks, 2)).toEqual({
      startTick: ticks[1]!.start,
      endTick: last.end,
    })
    expect(computePlaybackRange(ticks, 1)).toEqual({
      startTick: ticks[0]!.start,
      endTick: last.end,
    })
  })

  it('handles repeated master bars using start of start and start of end + 1 after start', async () => {
    const score = await loadFixture('repeat-alternate-endings.gp')
    const ticks = fixtureMasterBarTicks(score)
    // Bar 1..2 repeats before reaching bar 3 (index 2).
    const firstBar0 = ticks.find((b) => b.index === 0)!
    const bar2AfterStart = ticks.find((b) => b.index === 2 && b.start > firstBar0.start)!
    expect(computePlaybackRange(ticks, 1, 2)).toEqual({
      startTick: firstBar0.start,
      endTick: bar2AfterStart.start,
    })
  })

  it('returns null for empty ticks or out-of-range bars', async () => {
    const score = await loadFixture('notes.gp')
    const ticks = fixtureMasterBarTicks(score)
    expect(computePlaybackRange([], 1, 1)).toBeNull()
    expect(computePlaybackRange(ticks, 0, 1)).toBeNull()
    expect(computePlaybackRange(ticks, 3, 2)).toBeNull()
    expect(computePlaybackRange(ticks, 999, 1000)).toBeNull()
  })
})

describe('scorePlayerAvailable', () => {
  it('returns false without throwing when Web Worker or Web Audio is unavailable', async () => {
    await expect(scorePlayerAvailable()).resolves.toBe(false)
  })
})

describe('createScorePlayer validation', () => {
  it('rejects invalid track or bar bounds without mutating the score', async () => {
    const score = await loadFixture('notes.gp')
    const before = model.JsonConverter.scoreToJson(score)
    expect(() => createScorePlayer({ score, track: 99, start: 1 })).toThrow()
    expect(() => createScorePlayer({ score, track: 1, start: 999 })).toThrow()
    expect(() => createScorePlayer({ score, track: 1, start: 2, end: 1 })).toThrow()
    expect(model.JsonConverter.scoreToJson(score)).toBe(before)
  })
})
