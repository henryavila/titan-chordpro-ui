import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { midi, model } from '@coderline/alphatab'
import { loadNotation } from '../../src/vue/chart/notation-loader'
import { beatKeyOf, findScoreBeat } from '../../src/vue/chart/score-beat-map'
import {
  applyTrackMixToEngine,
  beatOnTrackAtTick,
  beatStartTick,
  computePlaybackRange,
  createScorePlayer,
  guardWorkletPauseRace,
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

describe('beatOnTrackAtTick', () => {
  function tickLookup(score: model.Score): midi.MidiTickLookup {
    const file = new midi.MidiFile()
    const generator = new midi.MidiFileGenerator(
      score,
      null,
      new midi.AlphaSynthMidiFileHandler(file),
    )
    generator.generate()
    return generator.tickLookup
  }

  function voiceZeroBeats(score: model.Score, track: number): model.Beat[] {
    const out: model.Beat[] = []
    const target = score.tracks[track - 1]!
    for (const staff of target.staves)
      for (const bar of staff.bars)
        for (const voice of bar.voices) {
          if (voice.index !== 0) continue
          for (const beat of voice.beats) out.push(beat)
        }
    return out
  }

  it('maps another track’s beat tick to the reading track’s sounding beat', async () => {
    const score = await loadFixture('full-song.gp')
    const cache = tickLookup(score)
    // Track 1 subdivides 0-based master bar 5 while track 5 holds a single
    // beat there: the whole-song cursor must stay on the reading track
    // instead of vanishing between bar starts.
    const incoming = voiceZeroBeats(score, 1).find((b) => beatKeyOf(b) === '5:0:0:2')!
    expect(incoming).toBeDefined()
    const tick = beatStartTick(cache, incoming)
    expect(tick).not.toBeNull()
    const translated = beatOnTrackAtTick(score, cache, 5, tick!)
    expect(translated).not.toBeNull()
    expect(beatKeyOf(translated!)).toBe('5:0:0:0')
    // The translated key resolves on the reading track, like the drawn systems do.
    expect(findScoreBeat(score, 5, beatKeyOf(translated!))).toBe(translated)
  })

  it('keeps bar starts on the bar-start beat and clamps the song start', async () => {
    const score = await loadFixture('full-song.gp')
    const cache = tickLookup(score)
    const downbeat = voiceZeroBeats(score, 1).find((b) => beatKeyOf(b) === '6:0:0:0')!
    expect(downbeat).toBeDefined()
    const translated = beatOnTrackAtTick(score, cache, 5, beatStartTick(cache, downbeat)!)
    expect(translated && beatKeyOf(translated)).toBe('6:0:0:0')
    const first = beatOnTrackAtTick(score, cache, 5, 0)
    expect(first && beatKeyOf(first)).toBe('0:0:0:0')
  })

  it('returns null for an unknown track or a non-finite tick', async () => {
    const score = await loadFixture('full-song.gp')
    const cache = tickLookup(score)
    expect(beatOnTrackAtTick(score, cache, 99, 19200)).toBeNull()
    expect(beatOnTrackAtTick(score, cache, 5, Number.NaN)).toBeNull()
  })
})

describe('applyTrackMixToEngine', () => {
  it('forwards mute/solo to alphaTab with the file track objects', async () => {
    const score = await loadFixture('full-song.gp')
    const live = { changeTrackMute: vi.fn(), changeTrackSolo: vi.fn() }
    applyTrackMixToEngine(live, score, new Map([[5, true], [3, false]]), new Map([[2, true]]))
    expect(live.changeTrackMute).toHaveBeenCalledWith([score.tracks[4]], true)
    expect(live.changeTrackMute).toHaveBeenCalledWith([score.tracks[2]], false)
    expect(live.changeTrackSolo).toHaveBeenCalledWith([score.tracks[1]], true)
    expect(live.changeTrackMute).toHaveBeenCalledTimes(2)
    expect(live.changeTrackSolo).toHaveBeenCalledTimes(1)
  })

  it('skips track indexes missing from the file', async () => {
    const score = await loadFixture('notes.gp')
    const live = { changeTrackMute: vi.fn(), changeTrackSolo: vi.fn() }
    applyTrackMixToEngine(live, score, new Map([[99, true]]), new Map([[99, true]]))
    expect(live.changeTrackMute).not.toHaveBeenCalled()
    expect(live.changeTrackSolo).not.toHaveBeenCalled()
  })
})

describe('guardWorkletPauseRace', () => {
  /**
   * Fake alphaTab output with alphaTab's async worklet semantics: every
   * play() schedules its own creation, and each pending creation starts the
   * CURRENT node when it lands. A real node throws when started twice, like
   * WebKit's AudioBufferSourceNode.
   */
  function overlappingOutput() {
    const starts: string[] = []
    let pending: Array<() => void> = []
    let nodes = 0
    const box: { source: { start: () => void } | null; pauseCalls: number } = {
      source: null,
      pauseCalls: 0,
    }
    const output = {
      get source() {
        return box.source
      },
      play() {
        nodes += 1
        const id = `node-${nodes}`
        box.source = {
          start: () => {
            starts.push(id)
            if (starts.filter((s) => s === id).length > 1) {
              throw new Error('Cannot call start more than once.')
            }
          },
        }
        pending.push(() => box.source?.start())
      },
      pause() {
        box.pauseCalls += 1
      },
    }
    return { output, starts, pauseCalls: () => box.pauseCalls, flush: () => pending.splice(0).forEach((fn) => fn()) }
  }

  it('starts the current node only once when play calls overlap', () => {
    const { output, starts, flush } = overlappingOutput()
    guardWorkletPauseRace({ output })
    output.play()
    output.pause()
    output.play()
    expect(() => flush()).not.toThrow()
    expect(starts).toHaveLength(1)
  })

  it('still starts a fresh node after a settled play', () => {
    const { output, starts, pauseCalls, flush } = overlappingOutput()
    guardWorkletPauseRace({ output })
    output.play()
    flush()
    output.pause()
    output.play()
    flush()
    expect(starts).toHaveLength(2)
    expect(pauseCalls()).toBe(1)
  })
})
