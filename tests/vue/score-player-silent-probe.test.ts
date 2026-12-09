import { afterEach, describe, expect, it, vi } from 'vitest'
import { scorePlayerAvailable, waitForAudibleProgress } from '../../src/vue/chart/score-player'

const probe = vi.hoisted(() => ({
  /** masterVolume observed on the probe api every time play() runs. */
  volumesAtPlay: [] as number[],
  /** When false the fake worklet never advances: the probe must report false. */
  progress: true,
}))

vi.mock('@coderline/alphatab', () => {
  class Emitter<T> {
    private handlers = new Set<(arg: T) => void>()
    on(cb: (arg: T) => void): () => void {
      this.handlers.add(cb)
      return () => {
        this.handlers.delete(cb)
      }
    }
    fire(arg: T): void {
      for (const handler of [...this.handlers]) handler(arg)
    }
  }

  class Settings {
    core: Record<string, unknown> = {}
    player: Record<string, unknown> = {}
    display: Record<string, unknown> = {}
    notation: Record<string, unknown> = {}
  }

  const PlayerMode = { EnabledSynthesizer: 'enabled-synthesizer' }
  const ScrollMode = { Off: 'off' }
  const FontFileFormat = { Woff2: 'woff2' }

  class FakePlayer {
    isReady = false
    isReadyForPlayback = false
    readonly ready = new Emitter<void>()
    readonly readyForPlayback = new Emitter<void>()
    readonly soundFontLoadFailed = new Emitter<unknown>()
    readonly midiLoadFailed = new Emitter<unknown>()
  }

  class AlphaTabApi {
    readonly player = new FakePlayer()
    readonly error = new Emitter<unknown>()
    readonly playerPositionChanged = new Emitter<{ currentTime: number; currentTick: number }>()
    masterVolume = 1
    constructor(
      readonly container: HTMLElement,
      readonly settings: Settings,
    ) {
      queueMicrotask(() => {
        this.player.isReady = true
        this.player.ready.fire(undefined)
      })
    }
    tex(_tex: string): void {
      queueMicrotask(() => {
        this.player.isReadyForPlayback = true
        this.player.readyForPlayback.fire(undefined)
      })
    }
    play(): boolean {
      probe.volumesAtPlay.push(this.masterVolume)
      if (probe.progress) {
        queueMicrotask(() => {
          this.playerPositionChanged.fire({ currentTime: 120, currentTick: 480 })
        })
      }
      return true
    }
    pause(): void {}
    stop(): void {}
    destroy(): void {}
  }

  return { AlphaTabApi, Settings, PlayerMode, ScrollMode, FontFileFormat }
})

type MutableWindow = Record<string, unknown>

function armBrowserAudio(): void {
  vi.stubGlobal('Worker', class {})
  const win = window as unknown as MutableWindow
  win.AudioContext = class {}
  win.AudioWorkletNode = class {}
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true })
}

afterEach(() => {
  vi.unstubAllGlobals()
  const win = window as unknown as MutableWindow
  delete win.AudioContext
  delete win.AudioWorkletNode
})

function fakeAudibleApi(): {
  api: {
    playerPositionChanged: { on(cb: (args: unknown) => void): () => void }
    error: { on(cb: (args: unknown) => void): () => void }
  }
  firePosition(args: { currentTime: number; currentTick: number; isSeek?: boolean }): void
} {
  const posHandlers = new Set<(args: { currentTime: number; currentTick: number; isSeek?: boolean }) => void>()
  const errHandlers = new Set<(args: unknown) => void>()
  return {
    api: {
      playerPositionChanged: {
        on(cb: (args: unknown) => void): () => void {
          const typed = cb as (args: { currentTime: number; currentTick: number; isSeek?: boolean }) => void
          posHandlers.add(typed)
          return () => {
            posHandlers.delete(typed)
          }
        },
      },
      error: {
        on(cb: (args: unknown) => void): () => void {
          errHandlers.add(cb)
          return () => {
            errHandlers.delete(cb)
          }
        },
      },
    },
    firePosition(args) {
      for (const handler of [...posHandlers]) handler(args)
    },
  }
}

describe('scorePlayerAvailable silent probe', () => {
  it('starts the one-note probe with master volume 0', async () => {
    armBrowserAudio()
    probe.progress = true
    probe.volumesAtPlay.length = 0

    await expect(scorePlayerAvailable()).resolves.toBe(true)

    expect(probe.volumesAtPlay.length).toBeGreaterThan(0)
    for (const volume of probe.volumesAtPlay) expect(volume).toBe(0)
  })

  it('reports false when the worklet never advances', async () => {
    armBrowserAudio()
    probe.progress = false
    probe.volumesAtPlay.length = 0

    await expect(scorePlayerAvailable()).resolves.toBe(false)

    expect(probe.volumesAtPlay.length).toBeGreaterThan(0)
    for (const volume of probe.volumesAtPlay) expect(volume).toBe(0)
  })
})

/**
 * ALPHATAB-CL1-F03: the `!args.isSeek` guard in the audible probe must be
 * covered — a seek (repositioning to the range start) with advancing time
 * is not audible progress. Without the guard this seek-only case resolves
 * true; with it, it times out false.
 */
describe('waitForAudibleProgress seek guard', () => {
  it('ignores seeks with advancing time (stays false)', async () => {
    const { api, firePosition } = fakeAudibleApi()
    const pending = waitForAudibleProgress(api as never, 30)
    firePosition({ currentTime: 120, currentTick: 480, isSeek: true })
    await expect(pending).resolves.toBe(false)
  })

  it('resolves true on non-seek advancing time', async () => {
    const { api, firePosition } = fakeAudibleApi()
    const pending = waitForAudibleProgress(api as never, 30)
    firePosition({ currentTime: 120, currentTick: 480, isSeek: false })
    await expect(pending).resolves.toBe(true)
  })

  it('resolves true when isSeek is missing (legacy non-seek event)', async () => {
    const { api, firePosition } = fakeAudibleApi()
    const pending = waitForAudibleProgress(api as never, 30)
    firePosition({ currentTime: 120, currentTick: 480 })
    await expect(pending).resolves.toBe(true)
  })
})
