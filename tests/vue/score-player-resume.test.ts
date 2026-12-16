import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { midi } from '@coderline/alphatab'

const probe = vi.hoisted(() => ({
  apis: [] as Array<{
    playCalls: number
    playStarts: number[]
    stopCalls: number
    tickSets: number[]
    tickValue: number
    playBeatCalls: number
  }>,
}))

vi.mock('@coderline/alphatab', async (importOriginal) => {
  const real = (await importOriginal()) as Record<string, unknown>
  class Emitter<T> {
    private handlers = new Set<(arg: T) => void>()
    on(cb: (arg: T) => void): () => void {
      this.handlers.add(cb)
      return () => {
        this.handlers.delete(cb)
      }
    }
    fire(arg: T): void {
      for (const h of [...this.handlers]) h(arg)
    }
  }
  class FakePlayerState {
    isReady = false
    isReadyForPlayback = false
    readonly ready = new Emitter<void>()
    readonly readyForPlayback = new Emitter<void>()
    readonly soundFontLoadFailed = new Emitter<unknown>()
    readonly midiLoadFailed = new Emitter<unknown>()
  }
  class FakeApi {
    readonly player = new FakePlayerState()
    readonly error = new Emitter<unknown>()
    readonly playerReady = new Emitter<void>()
    readonly playerStateChanged = new Emitter<{ state: unknown }>()
    readonly playerPositionChanged = new Emitter<{ currentTime: number; currentTick: number }>()
    readonly playedBeatChanged = new Emitter<unknown>()
    tickCache: unknown = null
    playbackRange: { startTick: number; endTick: number } | null = null
    playbackSpeed = 1
    isLooping = false
    masterVolume = 1
    readonly rec = {
      playCalls: 0,
      playStarts: [] as number[],
      stopCalls: 0,
      tickSets: [] as number[],
      tickValue: 0,
      playBeatCalls: 0,
    }
    constructor(
      readonly container: HTMLElement,
      readonly settings: unknown,
    ) {
      probe.apis.push(this.rec)
    }
    get tickPosition(): number {
      return this.rec.tickValue
    }
    set tickPosition(v: number) {
      this.rec.tickValue = v
      this.rec.tickSets.push(v)
    }
    get isReadyForPlayback(): boolean {
      return this.player.isReadyForPlayback
    }
    changeTrackSolo(): void {}
    // Dumb one-shot: records the call, never touches tickPosition. Only
    // the code under test (score-player) may set tickPosition via its setter.
    playBeat(): void {
      this.rec.playBeatCalls++
    }
    // Dumb: only records the tickPosition the code under test left before
    // calling play(). Never moves the playhead itself.
    play(): boolean {
      this.rec.playCalls++
      this.rec.playStarts.push(this.rec.tickValue)
      return true
    }
    pause(): void {}
    stop(): void {
      this.rec.stopCalls++
    }
    destroy(): void {}
    renderScore(excerpt: unknown): void {
      const midi = real.midi as {
        MidiFile: new () => unknown
        MidiFileGenerator: new (score: unknown, a: unknown, b: unknown) => { generate(): void; tickLookup: unknown }
        AlphaSynthMidiFileHandler: new (file: unknown) => unknown
      }
      const file = new midi.MidiFile()
      const gen = new midi.MidiFileGenerator(
        excerpt,
        null,
        new midi.AlphaSynthMidiFileHandler(file),
      )
      gen.generate()
      this.tickCache = gen.tickLookup
      queueMicrotask(() => {
        this.player.isReady = true
        this.player.isReadyForPlayback = true
        this.player.ready.fire(undefined)
        this.player.readyForPlayback.fire(undefined)
        this.playerReady.fire(undefined)
      })
    }
  }
  return { ...(real as object), AlphaTabApi: FakeApi }
})

import { loadNotation } from '../../src/vue/chart/notation-loader'
import { beatStartTick, createScorePlayer } from '../../src/vue/chart/score-player'
import { barOfBeatKey, beatKeysOfTrack, findScoreBeat } from '../../src/vue/chart/score-beat-map'

async function loadFixture(name: string) {
  return loadNotation(new Uint8Array(readFileSync(`fixtures/notation/${name}`)))
}

/** Beats of track 5 inside the 46–49 excerpt (independent of the player copy). */
function excerptKeys(score: Parameters<typeof findScoreBeat>[0], track = 5): string[] {
  return beatKeysOfTrack(score, track).filter((k) => {
    const bar = barOfBeatKey(k as never as `${number}:${number}:${number}:${number}`)
    return bar >= 46 && bar <= 49
  })
}

describe('tap → ▶ and pause → ▶ start ticks (dumb alphaTab double)', () => {
  it('tap beat B then ▶ records Tb', async () => {
    const score = await loadFixture('full-song.gp')
    const player = createScorePlayer({ score, track: 5, start: 46, end: 49 })
    await player.ready
    const rec = probe.apis.at(-1)!
    const keys = excerptKeys(score)
    expect(keys.length).toBeGreaterThan(6)
    const tapped = keys[2]!

    // Independent expectation: the beat's first-pass tick from a fresh
    // lookup over the original score — not from rec.tickValue the product set.
    const file = new midi.MidiFile()
    const gen = new midi.MidiFileGenerator(
      score,
      null,
      new midi.AlphaSynthMidiFileHandler(file),
    )
    gen.generate()
    const expected = beatStartTick(gen.tickLookup, findScoreBeat(score, 5, tapped)!)
    expect(expected).not.toBeNull()

    rec.tickSets.length = 0
    rec.playStarts.length = 0
    expect(player.previewBeat(tapped)).toBe(true)
    // preview arms + seeks: exactly one tick set to the tapped tick.
    expect(rec.tickSets).toEqual([expected])

    rec.tickSets.length = 0
    rec.stopCalls = 0
    expect(player.play()).toBe(true)
    // ▶ consumes the arm (stop rewinds, then re-applies the tapped tick):
    // the recorded start is Tb, not the excerpt start.
    expect(rec.playStarts).toEqual([expected])
    expect(rec.tickSets).toContain(expected)
    const range = player.playbackRange!
    expect(expected).toBeGreaterThanOrEqual(range.startTick)
    expect(expected).toBeLessThan(range.endTick)
    player.destroy()
  })

  it('▶ then engine reaches Tp then pause then ▶ records Tp (not Tb, not excerpt start)', async () => {
    const score = await loadFixture('full-song.gp')
    const player = createScorePlayer({ score, track: 5, start: 46, end: 49 })
    await player.ready
    const rec = probe.apis.at(-1)!
    const keys = excerptKeys(score)
    expect(keys.length).toBeGreaterThan(6)
    const tapped = keys[2]!
    expect(player.previewBeat(tapped)).toBe(true)
    const file = new midi.MidiFile()
    const gen = new midi.MidiFileGenerator(
      score,
      null,
      new midi.AlphaSynthMidiFileHandler(file),
    )
    gen.generate()
    const armedTick = beatStartTick(gen.tickLookup, findScoreBeat(score, 5, tapped)!)!
    rec.tickSets.length = 0
    rec.playStarts.length = 0
    rec.stopCalls = 0
    expect(player.play()).toBe(true)
    expect(rec.playStarts).toEqual([armedTick])

    // The real engine advances tickPosition while sounding and reports it
    // on the position event the bar listens to. Simulate both: move the
    // underlying tick (as the engine would) — the product must resume there.
    const pausedTick = armedTick + 480
    expect(pausedTick).not.toBe(armedTick)
    rec.tickValue = pausedTick
    rec.tickSets.length = 0
    rec.playStarts.length = 0
    rec.stopCalls = 0
    player.pause()

    expect(player.play()).toBe(true)
    // Resume must not stop/rewind: no tick sets, no stop, start is Tp.
    expect(rec.stopCalls).toBe(0)
    expect(rec.tickSets).toHaveLength(0)
    expect(rec.playStarts).toEqual([pausedTick])
    expect(rec.playStarts[0]).not.toBe(armedTick)
    expect(player.playbackRange).not.toBeNull()
    expect(rec.playStarts[0]).not.toBe(player.playbackRange!.startTick)
    player.destroy()
  })

  it('pause at Tp then tap beat C then ▶ records Tc', async () => {
    const score = await loadFixture('full-song.gp')
    const player = createScorePlayer({ score, track: 5, start: 46, end: 49 })
    await player.ready
    const rec = probe.apis.at(-1)!
    const keys = excerptKeys(score)
    expect(keys.length).toBeGreaterThan(6)
    const first = keys[2]!
    const second = keys[5]!
    const file = new midi.MidiFile()
    const gen = new midi.MidiFileGenerator(
      score,
      null,
      new midi.AlphaSynthMidiFileHandler(file),
    )
    gen.generate()
    const firstTick = beatStartTick(gen.tickLookup, findScoreBeat(score, 5, first)!)!
    const secondTick = beatStartTick(gen.tickLookup, findScoreBeat(score, 5, second)!)!
    expect(secondTick).not.toBe(firstTick)

    expect(player.previewBeat(first)).toBe(true)
    expect(player.play()).toBe(true)
    player.pause()
    // Engine advanced a little past the first tap before the new tap lands.
    rec.tickValue = firstTick + 240
    rec.tickSets.length = 0
    rec.playStarts.length = 0
    rec.stopCalls = 0

    expect(player.previewBeat(second)).toBe(true)
    expect(rec.tickSets).toEqual([secondTick])

    rec.tickSets.length = 0
    rec.stopCalls = 0
    expect(player.play()).toBe(true)
    expect(rec.playStarts).toEqual([secondTick])
    expect(rec.tickSets).toContain(secondTick)
    player.destroy()
  })
})
