import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

const probe = vi.hoisted(() => ({
  apis: [] as Array<{
    playCalls: number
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
    readonly rec = { playCalls: 0, stopCalls: 0, tickSets: [] as number[], tickValue: 0, playBeatCalls: 0 }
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
    playBeat(): void {
      this.rec.playBeatCalls++
    }
    play(): boolean {
      this.rec.playCalls++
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
import { createScorePlayer } from '../../src/vue/chart/score-player'
import { beatKeysOfTrack } from '../../src/vue/chart/score-beat-map'

async function loadFixture(name: string) {
  return loadNotation(new Uint8Array(readFileSync(`fixtures/notation/${name}`)))
}

describe('F02: pause resumes where it paused', () => {
  it('▶ after a pause resumes instead of restarting from the tapped beat', async () => {
    const score = await loadFixture('full-song.gp')
    const player = createScorePlayer({ score, track: 5, start: 46, end: 49 })
    await player.ready
    const keys = beatKeysOfTrack(score, 5)
    const tapped = keys[2]!
    expect(player.previewBeat(tapped)).toBe(true)
    const rec = probe.apis.at(-1)!
    const armedTick = rec.tickValue

    rec.stopCalls = 0
    rec.tickSets.length = 0
    expect(player.play()).toBe(true)
    expect(rec.tickSets).toContain(armedTick)

    rec.tickValue = armedTick + 480
    player.pause()

    rec.stopCalls = 0
    rec.tickSets.length = 0
    expect(player.play()).toBe(true)
    expect(rec.stopCalls).toBe(0)
    expect(rec.tickSets).not.toContain(armedTick)
    player.destroy()
  })

  it('▶ after a new tap starts from that tap', async () => {
    const score = await loadFixture('full-song.gp')
    const player = createScorePlayer({ score, track: 5, start: 46, end: 49 })
    await player.ready
    const keys = beatKeysOfTrack(score, 5)
    const first = keys[2]!
    const second = keys[5]!
    expect(player.previewBeat(first)).toBe(true)
    expect(player.play()).toBe(true)
    const rec = probe.apis.at(-1)!
    player.pause()
    rec.tickValue += 240

    expect(player.previewBeat(second)).toBe(true)
    const secondTick = rec.tickValue
    rec.stopCalls = 0
    rec.tickSets.length = 0
    expect(player.play()).toBe(true)
    expect(rec.tickSets).toContain(secondTick)
    player.destroy()
  })
})
