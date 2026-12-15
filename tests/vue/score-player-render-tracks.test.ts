import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

/** Records what the player really renders (second `renderScore` argument). */
const probe = vi.hoisted(() => ({
  renders: [] as Array<{ tracks: unknown }>,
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
    countInVolume = 0
    constructor(
      readonly container: HTMLElement,
      readonly settings: unknown,
    ) {}
    get tickPosition(): number {
      return 0
    }
    set tickPosition(_v: number) {}
    get isReadyForPlayback(): boolean {
      return this.player.isReadyForPlayback
    }
    changeTrackMute(): void {}
    changeTrackSolo(): void {}
    playBeat(): void {}
    play(): boolean {
      return true
    }
    pause(): void {}
    stop(): void {}
    destroy(): void {}
    renderScore(_excerpt: unknown, trackIndexes?: number[]): void {
      probe.renders.push({ tracks: trackIndexes })
      const midiApi = real.midi as {
        MidiFile: new () => unknown
        MidiFileGenerator: new (score: unknown, a: unknown, b: unknown) => { generate(): void; tickLookup: unknown }
        AlphaSynthMidiFileHandler: new (file: unknown) => unknown
      }
      const file = new midiApi.MidiFile()
      const gen = new midiApi.MidiFileGenerator(
        _excerpt,
        null,
        new midiApi.AlphaSynthMidiFileHandler(file),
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
import { createScorePlayer } from '../../src/vue/chart/score-player'

async function loadFixture(name: string) {
  return loadNotation(new Uint8Array(readFileSync(`fixtures/notation/${name}`)))
}

describe('createScorePlayer renders what the reading asks for', () => {
  it('renders every track for the whole-song reading, one for a solo excerpt', async () => {
    const score = await loadFixture('full-song.gp')
    const count = score.tracks.length
    expect(count).toBeGreaterThan(1)

    probe.renders.length = 0
    const song = createScorePlayer({ score, track: 5, start: 1, isolateTrack: false })
    await song.ready
    // Rendering only the reading track here (e.g. hardcoding `[track - 1]`
    // at the render call) fails: the whole band must reach the engine.
    expect(probe.renders).toHaveLength(1)
    expect(probe.renders[0]!.tracks).toEqual(Array.from({ length: count }, (_, i) => i))
    song.destroy()

    probe.renders.length = 0
    const solo = createScorePlayer({ score, track: 5, start: 46, end: 49 })
    await solo.ready
    expect(probe.renders).toHaveLength(1)
    expect(probe.renders[0]!.tracks).toEqual([4])
    solo.destroy()
  })
})
