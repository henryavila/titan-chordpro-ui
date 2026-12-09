import type { AlphaTabApi, midi, model } from '@coderline/alphatab'

/**
 * Font and SoundFont URLs resolve lazily: importing this module (e.g.
 * through the Vue entry) fetches nothing — they load on the first ▶ tap.
 *
 * The SoundFont ships as its own file next to the built bundle
 * (`dist/vue/sonivox.sf3`, copied there by scripts/pack-vue.ts): resolving
 * it with `new URL(..., import.meta.url)` keeps a 1 MB download out of
 * `dist/vue/index.js`, and Vite and webpack 5 hosts treat that sibling file
 * as an asset. First-party builds (demo, browser harness) override it with a
 * `transform` hook to a served path — see scripts/vite-sonivox.ts.
 * `soundFontUrl` still overrides it.
 */
declare const __TITAN_SONIVOX_URL__: string | undefined

function defaultSonivoxUrl(): string {
  if (typeof __TITAN_SONIVOX_URL__ === 'string' && __TITAN_SONIVOX_URL__) {
    return __TITAN_SONIVOX_URL__
  }
  return new URL(/* @vite-ignore */ './sonivox.sf3', import.meta.url).href
}

async function engineAssets(): Promise<{ bravura: string; sonivox: string }> {
  const [bravura] = await Promise.all([
    import('@coderline/alphatab/font/Bravura.woff2?url'),
  ])
  return { bravura: bravura.default, sonivox: defaultSonivoxUrl() }
}
import { excerptTrack, isolateExcerpt } from './notation-loader'
import { beatKeyOf, findScoreBeat, type ScoreBeatKey } from './score-beat-map'

export type MasterBarTick = {
  index: number
  start: number
  end: number
}

export type ExcerptPlaybackRange = {
  startTick: number
  endTick: number
}

export type ScorePlayerState = 'paused' | 'playing'

export type ScorePlayerPosition = {
  ms: number
  tick: number
}

export type ScorePlayerOptions = {
  score: model.Score
  /** 1-based track index. */
  track: number
  /** 1-based start master bar. */
  start: number
  /** 1-based inclusive end master bar (defaults to the end of the score). */
  end?: number
  /** Partitura transposition in semitones (pitch follows Partitura; frets do not change pitch). */
  transpose?: number
  /**
   * Solo-card excerpts isolate one track (default). The whole-song Partitura
   * reading passes false: every track renders and sounds, and the chart
   * transposition applies to all of them.
   */
  isolateTrack?: boolean
  /** Optional SoundFont URL override (defaults to sonivox.sf3 next to the bundle). */
  soundFontUrl?: string
}

export type ScorePlayer = {
  readonly ready: Promise<void>
  readonly tickCache: midi.MidiTickLookup | null
  /** The excerpt bounds currently enforced by the player (null until ready). */
  readonly playbackRange: ExcerptPlaybackRange | null
  /** The playback speed ratio currently applied (0.25–1). */
  readonly playbackSpeed: number
  /** Whether looping the excerpt is currently on. */
  readonly isLooping: boolean
  play(): boolean
  pause(): void
  stop(): void
  /**
   * One-shot: plays only this beat's notes (alphaTab `playBeat`) and arms the
   * next ▶ from it. Returns false when the beat is unknown or not ready.
   */
  previewBeat(key: ScoreBeatKey): boolean
  /**
   * Moves the playhead to this beat, keeping the current playing state.
   * Returns false when the beat is unknown or not ready.
   */
  seekBeat(key: ScoreBeatKey): boolean
  setSpeed(ratio: number): void
  setLoop(on: boolean): void
  setCountIn(on: boolean): void
  /**
   * Whole-song Faixas (no-op on a solo excerpt, which isolates one track).
   * 1-based file track index; stored while the engine loads, applied live after.
   * Wraps `AlphaTabApi.changeTrackMute` / `changeTrackSolo` (alphaTab 1.8.4).
   */
  setTrackMute(track: number, mute: boolean): void
  setTrackSolo(track: number, solo: boolean): void
  onState(cb: (state: ScorePlayerState) => void): () => void
  onPosition(cb: (position: ScorePlayerPosition) => void): () => void
  onBeat(cb: (beat: model.Beat) => void): () => void
  destroy(): void
}

const AVAILABILITY_TIMEOUT_MS = 10000

/** Minimal alphaTex (one note) so the probe has a score to generate MIDI from. */
const AVAILABILITY_TEX = '3.3.4'

/**
 * Pure helper computing the MIDI tick playback range for a 1-based bar excerpt.
 * Starts at the first occurrence of `start` and ends at the start tick of
 * `end + 1` (or the end tick of the final bar when `end` is omitted or last).
 */
export function computePlaybackRange(
  masterBars: readonly MasterBarTick[],
  start: number,
  end?: number,
): ExcerptPlaybackRange | null {
  if (!masterBars.length || !Number.isInteger(start) || start < 1) return null
  if (end !== undefined && (!Number.isInteger(end) || end < start)) return null

  const startIndex = start - 1
  const firstIdx = masterBars.findIndex((bar) => bar.index === startIndex)
  if (firstIdx < 0) return null
  const first = masterBars[firstIdx]!

  if (end !== undefined) {
    const nextIndex = end
    const nextBar = masterBars.find(
      (bar, i) => i > firstIdx && bar.index === nextIndex,
    )
    if (nextBar && nextBar.start > first.start) {
      return { startTick: first.start, endTick: nextBar.start }
    }
    const endIndex = end - 1
    let lastEndBar: MasterBarTick | undefined
    for (let i = firstIdx; i < masterBars.length; i++) {
      if (masterBars[i]!.index === endIndex) lastEndBar = masterBars[i]
    }
    if (!lastEndBar || lastEndBar.end <= first.start) return null
    return { startTick: first.start, endTick: lastEndBar.end }
  }

  const last = masterBars[masterBars.length - 1]!
  if (last.end <= first.start) return null
  return { startTick: first.start, endTick: last.end }
}

function createHiddenHost(): HTMLDivElement {
  const container = document.createElement('div')
  container.setAttribute('aria-hidden', 'true')
  container.dataset.titanChordproScorePlayer = ''
  Object.assign(container.style, {
    position: 'fixed',
    left: '-9999px',
    top: '0',
    width: '640px',
    height: '1px',
    overflow: 'hidden',
    opacity: '0',
    pointerEvents: 'none',
  })
  document.body.appendChild(container)
  return container
}

function hasBrowserAudioSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (typeof Worker === 'undefined') return false
  const win = window as unknown as {
    AudioContext?: unknown
    webkitAudioContext?: unknown
  }
  if (!win.AudioContext && !win.webkitAudioContext) return false
  const hasWorklet = window.isSecureContext && 'AudioWorkletNode' in window
  const hasScriptProcessor = 'ScriptProcessorNode' in window
  return hasWorklet || hasScriptProcessor
}

function getWorkerFromPlayer(player: unknown): Worker | undefined {
  const wrapper = player as { instance?: { worker?: Worker } } | null | undefined
  return wrapper?.instance?.worker
}

/**
 * In WebKit, calling pause/stop/destroy before alphaTab's async audioWorklet.addModule
 * resolves calls AudioBufferSourceNode.stop(0) before start(0) and throws InvalidStateError.
 * Defer output pause until the pending source has started.
 *
 * Exported for tests: the browser suite cannot drive alphaTab's worklet
 * timing, so the unit tests below pin the overlapping-play behaviour with
 * a fake output.
 */
export function guardWorkletPauseRace(player: unknown): void {
  const output = (player as { output?: unknown } | null | undefined)?.output as
    | {
        play?: () => void
        pause?: () => void
        destroy?: () => void
        source?: AudioBufferSourceNode | null
      }
    | undefined
  if (!output || typeof output.play !== 'function' || typeof output.pause !== 'function') return

  const origPlay = output.play.bind(output)
  const origPause = output.pause.bind(output)
  const origDestroy = typeof output.destroy === 'function' ? output.destroy.bind(output) : null

  let pendingStart = false
  let pauseDeferred = false
  let outputDestroyed = false
  /**
   * Nodes already started. Every output.play() schedules its own async
   * worklet creation, and every pending creation starts the CURRENT node —
   * so a pause (or a paused tap) followed by play while the worklet still
   * spins up starts the same node twice and throws "Cannot call start more
   * than once". The first start wins; the stale continuations stay silent.
   */
  const started = new WeakSet<AudioBufferSourceNode>()

  output.play = () => {
    pauseDeferred = false
    pendingStart = true
    origPlay()
    const src = output.source
    if (!src) {
      pendingStart = false
      return
    }
    const origStart = src.start.bind(src)
    src.start = (...args: Parameters<AudioBufferSourceNode['start']>) => {
      pendingStart = false
      if (started.has(src)) return
      const res = origStart(...args)
      started.add(src)
      if (pauseDeferred || outputDestroyed) {
        pauseDeferred = false
        queueMicrotask(() => {
          try {
            origPause()
          } catch {
            // Context may already be closed after destroy().
          }
        })
      }
      return res
    }
  }

  output.pause = () => {
    if (pendingStart) {
      pauseDeferred = true
      return
    }
    origPause()
  }

  if (origDestroy) {
    output.destroy = () => {
      outputDestroyed = true
      origDestroy()
    }
  }
}

/**
 * Checks whether alphaTab's worker-based synthesizer can start in this host.
 * The probe renders one note with the bundled SoundFont and starts playback
 * with the master volume at 0, so it only reports available when the worker
 * comes up, the SoundFont loads
 * and the audio worklet actually produces samples. A broken worklet reports
 * playing with no audio, hence waiting for `player.ready` alone is not enough.
 * Returns false without throwing when the environment or bundler plugin is missing.
 * Call it after a user gesture: a suspended AudioContext cannot advance playback.
 */
export async function scorePlayerAvailable(): Promise<boolean> {
  if (!hasBrowserAudioSupport()) return false
  let container: HTMLDivElement | null = null
  let api: AlphaTabApi | null = null
  let worker: Worker | undefined
  const deadline = Date.now() + AVAILABILITY_TIMEOUT_MS
  const remaining = () => Math.max(0, deadline - Date.now())
  try {
    const alpha = await import('@coderline/alphatab')
    const { bravura, sonivox } = await engineAssets()
    container = createHiddenHost()
    const settings = new alpha.Settings()
    settings.core.useWorkers = false
    settings.core.enableLazyLoading = false
    settings.core.engine = 'svg'
    settings.core.smuflFontSources = new Map([[alpha.FontFileFormat.Woff2, bravura]])
    settings.player.playerMode = alpha.PlayerMode.EnabledSynthesizer
    settings.player.enableCursor = false
    settings.player.enableUserInteraction = false
    settings.player.scrollMode = alpha.ScrollMode.Off
    settings.player.soundFont = sonivox

    api = new alpha.AlphaTabApi(container, settings)
    const player = api.player
    if (!player) return false
    worker = getWorkerFromPlayer(player)

    // The worker and the audio output must come up (the bundler plugin serves them).
    if (!(await waitForPlayerEvent(player, remaining(), worker, api))) return false

    // One note so the worker generates MIDI and the SoundFont finishes loading.
    api.tex(AVAILABILITY_TEX)
    if (!(await waitForPlaybackReady(player, remaining(), worker, api))) return false

    // Start the audio worklet silently and require audible progress: without it
    // the player reports playing with no audio. Master volume 0 keeps the
    // one-note probe inaudible while the worklet still has to advance.
    api.masterVolume = 0
    api.play()
    const audible = await waitForAudibleProgress(api, remaining())
    try {
      api.pause()
      api.stop()
    } catch {
      // Ignore teardown errors after the probe playback.
    }
    return audible
  } catch {
    return false
  } finally {
    try {
      api?.destroy()
    } catch {
      // Ignore cleanup errors when probing unavailable workers.
    }
    try {
      worker?.terminate()
    } catch {
      // Ignore worker termination errors.
    }
    container?.remove()
  }
}

function waitForPlayerEvent(
  player: NonNullable<AlphaTabApi['player']>,
  timeoutMs: number,
  worker: Worker | undefined,
  api: AlphaTabApi,
): Promise<boolean> {
  if (player.isReady) return Promise.resolve(true)
  if (timeoutMs <= 0) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unregReady()
      unregError()
      worker?.removeEventListener('error', onWorkerError)
      resolve(ok)
    }
    const onWorkerError = () => finish(false)
    const unregReady = player.ready.on(() => finish(true))
    const unregError = api.error.on(() => finish(false))
    worker?.addEventListener('error', onWorkerError)
    const timer = setTimeout(() => finish(false), timeoutMs)
    if (player.isReady) finish(true)
  })
}

function waitForPlaybackReady(
  player: NonNullable<AlphaTabApi['player']>,
  timeoutMs: number,
  worker: Worker | undefined,
  api: AlphaTabApi,
): Promise<boolean> {
  if (player.isReadyForPlayback) return Promise.resolve(true)
  if (timeoutMs <= 0) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unregReady()
      unregSfError()
      unregMidiError()
      unregError()
      worker?.removeEventListener('error', onWorkerError)
      resolve(ok)
    }
    const onWorkerError = () => finish(false)
    const unregReady = player.readyForPlayback.on(() => finish(true))
    const unregSfError = player.soundFontLoadFailed.on(() => finish(false))
    const unregMidiError = player.midiLoadFailed.on(() => finish(false))
    const unregError = api.error.on(() => finish(false))
    worker?.addEventListener('error', onWorkerError)
    const timer = setTimeout(() => finish(false), timeoutMs)
    if (player.isReadyForPlayback) finish(true)
  })
}

function waitForAudibleProgress(api: AlphaTabApi, timeoutMs: number): Promise<boolean> {
  if (timeoutMs <= 0) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unregPosition()
      unregError()
      resolve(ok)
    }
    const unregPosition = api.playerPositionChanged.on((args) => {
      if (args.currentTime > 0) finish(true)
    })
    const unregError = api.error.on(() => finish(false))
    const timer = setTimeout(() => finish(false), timeoutMs)
  })
}

function clampSpeed(ratio: number): number {
  if (!Number.isFinite(ratio)) return 1
  return Math.min(1, Math.max(0.25, ratio))
}

/**
 * Pure helper: the tick at which a beat starts playing (first occurrence in
 * play order, so repeats resolve to their first pass). Used to arm the next
 * ▶ after a tap. Returns null when the beat is not in the lookup.
 */
export function beatStartTick(
  tickCache: midi.MidiTickLookup,
  beat: model.Beat,
): number | null {
  let tick: number | null = null
  try {
    const start = tickCache.getBeatStart(beat)
    if (Number.isFinite(start)) tick = start
  } catch {
    // Fall through to the master-bar scan below.
  }
  if (tick === null) {
    const master = Number(beatKeyOf(beat).split(':')[0])
    const entry = tickCache.masterBars.find((b) => b.masterBar.index === master)
    if (!entry) return null
    tick = entry.start + (beat.playbackStart ?? 0)
  }
  return Number.isFinite(tick) ? tick : null
}

/**
 * Whole-song cursor: alphaTab's `playedBeatChanged` reports a beat of the
 * rendered tracks while the Partitura reading draws the reading track, so a
 * raw key (`master:voice:beat`) only coincides at bar starts and the cursor
 * vanished for the rest of each bar. Map the incoming beat's tick to the
 * reading track's sounding beat: the latest one at or before the tick (the
 * first beat when the tick precedes it). Returns null for an unknown track
 * or tick, letting the caller keep the incoming beat.
 */
export function beatOnTrackAtTick(
  score: model.Score,
  tickCache: midi.MidiTickLookup,
  track: number,
  tick: number,
): model.Beat | null {
  const target = score.tracks[track - 1]
  if (!target || !Number.isFinite(tick)) return null
  let best: model.Beat | null = null
  let bestStart = -Infinity
  let first: model.Beat | null = null
  let firstStart = Infinity
  for (const staff of target.staves)
    for (const bar of staff.bars)
      for (const voice of bar.voices)
        for (const beat of voice.beats) {
          let start: number | null = null
          try {
            const at = tickCache.getBeatStart(beat)
            if (Number.isFinite(at)) start = at
          } catch {
            // Beats outside the lookup keep the caller-side fallback.
          }
          if (start === null) continue
          if (start < firstStart) {
            firstStart = start
            first = beat
          }
          if (start <= tick && start > bestStart) {
            bestStart = start
            best = beat
          }
        }
  return best ?? first
}

/**
 * Whole-song Faixas: forwards the mute/solo maps (1-based file track index
 * → flag, both true and false so the band is really heard again) to
 * alphaTab 1.8.4's track API. Exported for tests: proves the file's Track
 * objects reach the engine, not just the bar's Vue state.
 */
export function applyTrackMixToEngine(
  live: {
    changeTrackMute(tracks: model.Track[], mute: boolean): void
    changeTrackSolo(tracks: model.Track[], solo: boolean): void
  },
  song: model.Score,
  muted: ReadonlyMap<number, boolean>,
  soloed: ReadonlyMap<number, boolean>,
): void {
  for (const [track, mute] of muted) {
    const target = song.tracks[track - 1]
    if (target) live.changeTrackMute([target], mute)
  }
  for (const [track, solo] of soloed) {
    const target = song.tracks[track - 1]
    if (target) live.changeTrackSolo([target], solo)
  }
}

/**
 * Browser-harness hook (opt-in only, never part of the public package): when
 * the harness sets `globalThis.__TITAN_SCORE_ENGINE_HOOK__ = true` before
 * load, the live AlphaTabApi instance is reachable from the hidden host as
 * `(host as any).__titanScoreApi` (and in `__TITAN_SCORE_ENGINES__`). The
 * unit tests keep using the pure `applyTrackMixToEngine` helper; the browser
 * spec spies on this live instance to prove the Faixas mix really reached
 * alphaTab 1.8.4 (`changeTrackMute`/`changeTrackSolo` post channel
 * mute/solo to the synth worker and leave `playbackInfo` untouched, so the
 * spec records the calls instead of reading `playbackInfo`).
 */
function exposeEngineForHarness(api: AlphaTabApi, host: HTMLDivElement): void {
  try {
    const g = globalThis as unknown as Record<string, unknown>
    if (g['__TITAN_SCORE_ENGINE_HOOK__'] !== true) return
    ;(host as unknown as Record<string, unknown>).__titanScoreApi = api
    const list = (g['__TITAN_SCORE_ENGINES__'] as AlphaTabApi[] | undefined) ?? []
    list.push(api)
    g['__TITAN_SCORE_ENGINES__'] = list
  } catch {
    // Test hook only — never break playback.
  }
}

export function createScorePlayer(options: ScorePlayerOptions): ScorePlayer {
  if (!Number.isInteger(options.start) || options.start < 1) {
    throw new Error('O compasso inicial deve ser um número inteiro a partir de 1.')
  }
  if (options.end !== undefined && (!Number.isInteger(options.end) || options.end < options.start)) {
    throw new Error('O último compasso deve vir depois do primeiro.')
  }
  excerptTrack(options.score, options.track, options.start, options.end)

  let destroyed = false
  let readySettled = false
  let isReady = false
  let desiredSpeed = 1
  let desiredLoop = false
  let desiredCountIn = false
  /** Whole-song Faixas: 1-based file track index → muted/soloed. Stored while
   * the engine loads, applied once the private copy exists (and live after). */
  const desiredMute = new Map<number, boolean>()
  const desiredSolo = new Map<number, boolean>()
  /** Solo-card excerpts isolate one track; the whole-song reading plays them all. */
  const isolate = options.isolateTrack !== false
  /** Last position armed by a paused tap: consumed by the next ▶, so a later
   * pause → ▶ resumes where it paused unless a new tap re-arms it. */
  let armedTick: number | null = null
  let api: AlphaTabApi | null = null
  let container: HTMLDivElement | null = null
  let worker: Worker | undefined
  /** The player's private excerpt copy and its 0-based track, for beat lookup. */
  let copy: model.Score | null = null
  const trackIndex = options.track - 1

  const stateListeners = new Set<(state: ScorePlayerState) => void>()
  const positionListeners = new Set<(position: ScorePlayerPosition) => void>()
  const beatListeners = new Set<(beat: model.Beat) => void>()

  const ready = (async () => {
    const [alpha, assets] = await Promise.all([
      import('@coderline/alphatab'),
      engineAssets(),
    ])
    const sfUrl = options.soundFontUrl ?? assets.sonivox

    if (destroyed) throw new Error('Tocador destruído antes de iniciar.')

    // Private rendering/playback copy: keep caller's score intact.
    const excerpt = isolateExcerpt(
      alpha.model.JsonConverter.jsObjectToScore(
        alpha.model.JsonConverter.scoreToJsObject(options.score),
      ),
      options.start,
      options.end,
    )
    copy = excerpt

    const targetTrack = excerpt.tracks[trackIndex]
    if (!targetTrack) throw new Error('A faixa escolhida não existe neste arquivo.')

    const settings = new alpha.Settings()
    settings.core.useWorkers = false
    settings.core.enableLazyLoading = false
    settings.core.engine = 'svg'
    settings.core.smuflFontSources = new Map([[alpha.FontFileFormat.Woff2, assets.bravura]])
    settings.display.startBar = options.start
    settings.display.barCount =
      options.end === undefined ? -1 : options.end - options.start + 1

    const semis = options.transpose ?? 0
    if (semis !== 0) {
      settings.notation.transpositionPitches = copy.tracks.map((_, i) =>
        !isolate || i === trackIndex ? semis : 0,
      )
    }

    settings.player.playerMode = alpha.PlayerMode.EnabledSynthesizer
    settings.player.enablePlayer = true
    settings.player.enableCursor = false
    settings.player.enableAnimatedBeatCursor = false
    settings.player.enableElementHighlighting = false
    settings.player.enableUserInteraction = false
    settings.player.scrollMode = alpha.ScrollMode.Off
    settings.player.soundFont = sfUrl

    container = createHiddenHost()
    api = new alpha.AlphaTabApi(container, settings)
    exposeEngineForHarness(api, container)
    const alphaPlayer = api.player
    if (!alphaPlayer) {
      throw new Error('Tocador indisponível neste navegador.')
    }
    guardWorkletPauseRace(alphaPlayer)
    worker = getWorkerFromPlayer(alphaPlayer)

    await new Promise<void>((resolve, reject) => {
      const finish = (err?: unknown) => {
        if (readySettled) return
        readySettled = true
        unregReady()
        unregSfError()
        unregMidiError()
        unregError()
        worker?.removeEventListener('error', onWorkerError)
        if (err) {
          reject(err instanceof Error ? err : new Error(String(err)))
        } else {
          resolve()
        }
      }

      const applyPlaybackConfiguration = () => {
        if (!api || destroyed) return
        const lookup = api.tickCache
        if (lookup) {
          const ticks: MasterBarTick[] = lookup.masterBars.map((b) => ({
            index: b.masterBar.index,
            start: b.start,
            end: b.end,
          }))
          const range = computePlaybackRange(ticks, options.start, options.end)
          if (range) api.playbackRange = range
        }
        if (isolate) {
          if (excerpt.tracks.length > 1) {
            api.changeTrackSolo([targetTrack], true)
          }
        } else {
          applyTrackMix(api, excerpt)
        }
        api.playbackSpeed = desiredSpeed
        api.isLooping = desiredLoop
        api.countInVolume = desiredCountIn ? 1 : 0
      }

      const unregReady = api!.playerReady.on(() => {
        if (destroyed) {
          finish(new Error('Tocador destruído antes de iniciar.'))
          return
        }
        isReady = true
        applyPlaybackConfiguration()
        finish()
      })
      const unregSfError = alphaPlayer.soundFontLoadFailed.on((err) => finish(err))
      const unregMidiError = alphaPlayer.midiLoadFailed.on((err) => finish(err))
      const unregError = api!.error.on((err) => finish(err))
      const onWorkerError = () =>
        finish(new Error('Não foi possível iniciar o sintetizador de áudio.'))
      worker?.addEventListener('error', onWorkerError)

      api!.playerStateChanged.on((args) => {
        if (destroyed) return
        const next: ScorePlayerState =
          args.state === alpha.synth.PlayerState.Playing ? 'playing' : 'paused'
        for (const cb of stateListeners) cb(next)
      })

      api!.playerPositionChanged.on((args) => {
        if (destroyed) return
        const pos: ScorePlayerPosition = {
          ms: args.currentTime,
          tick: args.currentTick,
        }
        for (const cb of positionListeners) cb(pos)
      })

      api!.playedBeatChanged.on((beat) => {
        if (destroyed) return
        // Whole-song: the engine reports a beat of the rendered tracks, so
        // translate its tick to the reading track before the cursor looks it
        // up among the drawn systems (solo excerpts isolate one track: as-is).
        let out = beat
        if (!isolate && copy) {
          const cache = api!.tickCache
          if (cache) {
            const tick = beatStartTick(cache, beat)
            if (tick !== null) out = beatOnTrackAtTick(copy, cache, trackIndex + 1, tick) ?? beat
          }
        }
        for (const cb of beatListeners) cb(out)
      })

      api!.renderScore(
        excerpt,
        isolate ? [trackIndex] : excerpt.tracks.map((_, i) => i),
      )

      if (api!.isReadyForPlayback) {
        isReady = true
        applyPlaybackConfiguration()
        finish()
      }
    })
  })()

  // Prevent unhandled rejection when caller destroys early without awaiting ready.
  ready.catch(() => {})

  /** Forward the stored Faixas mix to the live engine (alphaTab 1.8.4 track API). */
  function applyTrackMix(live: AlphaTabApi, song: model.Score): void {
    applyTrackMixToEngine(live, song, desiredMute, desiredSolo)
  }

  /**
   * Musical position → the player's own beat and its tick, clamped into the
   * excerpt so the next ▶ starts there (still inside the excerpt).
   */
  function locate(key: ScoreBeatKey): { beat: model.Beat; tick: number } | null {
    if (destroyed || !api || !isReady || !copy) return null
    const beat = findScoreBeat(copy, trackIndex + 1, key)
    const cache = api.tickCache
    if (!beat || !cache) return null
    const tick = beatStartTick(cache, beat)
    if (tick === null) return null
    const range = api.playbackRange
    if (range) {
      return {
        beat,
        tick: Math.min(
          Math.max(tick, range.startTick),
          Math.max(range.startTick, range.endTick - 1),
        ),
      }
    }
    return { beat, tick }
  }

  return {
    ready,
    get tickCache() {
      return api?.tickCache ?? null
    },
    get playbackRange() {
      const range = api?.playbackRange
      return range ? { startTick: range.startTick, endTick: range.endTick } : null
    },
    get playbackSpeed() {
      return api ? api.playbackSpeed : desiredSpeed
    },
    get isLooping() {
      return api ? api.isLooping : desiredLoop
    },
    play() {
      if (destroyed || !api || !isReady) return false
      // A paused tap arms the next ▶ once: the preview one-shot reports no
      // state and silently eats play while it sounds, so stop it first and
      // re-arm the tapped position (stop() rewinds to the range start). The
      // arm is consumed here, so pause → ▶ afterwards resumes where it
      // paused unless a new tap re-arms it — no clock involved.
      if (armedTick !== null) {
        const tick = armedTick
        try {
          api.stop()
          api.tickPosition = tick
        } catch {
          return false
        }
        if (api.play()) {
          armedTick = null
          return true
        }
        return false
      }
      return api.play()
    },
    pause() {
      if (destroyed || !api || !isReady) return
      api.pause()
    },
    previewBeat(key) {
      if (destroyed || !api || !isReady) return false
      const found = locate(key)
      if (!found) return false
      api.playBeat(found.beat)
      armedTick = found.tick
      try {
        api.tickPosition = found.tick
      } catch {
        // The one-shot already sounded; the next ▶ keeps the old position.
      }
      return true
    },
    seekBeat(key) {
      if (destroyed || !api || !isReady) return false
      const found = locate(key)
      if (!found) return false
      try {
        api.tickPosition = found.tick
      } catch {
        return false
      }
      return true
    },
    stop() {
      if (destroyed || !api || !isReady) return
      api.stop()
    },
    setSpeed(ratio: number) {
      desiredSpeed = clampSpeed(ratio)
      if (!destroyed && api) api.playbackSpeed = desiredSpeed
    },
    setLoop(on: boolean) {
      desiredLoop = Boolean(on)
      if (!destroyed && api) api.isLooping = desiredLoop
    },
    setCountIn(on: boolean) {
      desiredCountIn = Boolean(on)
      if (!destroyed && api) api.countInVolume = desiredCountIn ? 1 : 0
    },
    setTrackMute(track: number, mute: boolean) {
      const next = Boolean(mute)
      desiredMute.set(track, next)
      // One track only: re-applying the whole map here turns every Faixas tap
      // into O(tracks²) engine calls (hundreds of worker messages that jank
      // the follow). The full map is applied once, when the engine is ready.
      if (!destroyed && api && isReady && copy) {
        applyTrackMixToEngine(api, copy, new Map([[track, next]]), new Map())
      }
    },
    setTrackSolo(track: number, solo: boolean) {
      const next = Boolean(solo)
      desiredSolo.set(track, next)
      if (!destroyed && api && isReady && copy) {
        applyTrackMixToEngine(api, copy, new Map(), new Map([[track, next]]))
      }
    },
    onState(cb) {
      stateListeners.add(cb)
      return () => {
        stateListeners.delete(cb)
      }
    },
    onPosition(cb) {
      positionListeners.add(cb)
      return () => {
        positionListeners.delete(cb)
      }
    },
    onBeat(cb) {
      beatListeners.add(cb)
      return () => {
        beatListeners.delete(cb)
      }
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      isReady = false
      stateListeners.clear()
      positionListeners.clear()
      beatListeners.clear()
      try {
        api?.destroy()
      } catch {
        // Ignore teardown errors.
      }
      try {
        worker?.terminate()
      } catch {
        // Ignore worker teardown errors.
      }
      api = null
      worker = undefined
      container?.remove()
      container = null
    },
  }
}
