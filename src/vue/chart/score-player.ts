import type { AlphaTabApi, midi, model } from '@coderline/alphatab'
import {
  buildExcerptApiSettings,
  computePlaybackRange,
  copyScoreForExcerpt,
  createHiddenScoreHost,
  loadScoreEngine,
  playerWorkerOf,
  SCORE_WORKER_TIMEOUT_MS,
  waitForPlaybackReady,
  waitForPlayerEvent,
  type ExcerptPlaybackRange,
  type MasterBarTick,
} from './score-engine'
import { excerptTrack } from './notation-loader'

export { computePlaybackRange } from './score-engine'
export type { ExcerptPlaybackRange, MasterBarTick } from './score-engine'
import { beatKeyOf, findScoreBeat, type ScoreBeatKey } from './score-beat-map'

export type ScorePlayerState = 'paused' | 'playing'

/**
 * What the Ouvir bar plays: the MIDI synthesizer (`'synth'`, default) or the
 * file's own embedded recording with its sync points (`'recording'`,
 * `PlayerMode.EnabledBackingTrack`). Recording only exists for a Guitar Pro 8
 * file carrying both — see `scoreHasRecording`.
 */
export type ScorePlayerSource = 'synth' | 'recording'

/**
 * The live alphaTab engine behind the player (`api.actualPlayerMode`):
 * the file's own audio (`'backing-track'`, `PlayerMode.EnabledBackingTrack`)
 * or the MIDI synthesizer (`'synthesizer'`, `PlayerMode.EnabledSynthesizer`).
 * Read from the player, never from the requested source, so the bar can
 * prove which engine is really sounding.
 */
export type ScorePlayerEngine = 'backing-track' | 'synthesizer'

export type ScorePlayerPosition = {
  ms: number
  tick: number
  /** The playhead was repositioned (a tap), not advanced by playback. */
  isSeek: boolean
}

/**
 * Harness-only snapshot of the live alphaTab player behind the Ouvir bar:
 * `timePosition`/`tickPosition` come straight from the live `AlphaTabApi`,
 * `audioTime`/`audioRate` from the backing-track `<audio>` element alphaTab
 * drives (blob URL), so browser tests can prove the excerpt range, speed and
 * loop instead of asserting that buttons are enabled.
 */
export type ScorePlayerDebug = {
  timePosition: number
  tickPosition: number
  playbackSpeed: number
  isLooping: boolean
  rangeStart: number | null
  rangeEnd: number | null
  audioTime: number | null
  audioRate: number | null
}

/**
 * The backing-track `<audio>` element owned by this player's own alphaTab
 * instance (its output), never a global query: with two Gravação bars open,
 * the first blob `<audio>` in the document belongs to the other bar and its
 * frozen time would hold this bar on "Carregando som…". Returns null for the
 * synthesizer output (which has no audio element) and while tearing down.
 *
 * Exported for tests: proves each bar reads its own media time.
 */
export function playerBackingTrackAudio(api: unknown): HTMLAudioElement | null {
  try {
    const output = (api as { player?: { output?: { audioElement?: unknown } } } | null | undefined)
      ?.player?.output
    const el = output?.audioElement
    if (typeof HTMLAudioElement !== 'undefined' && el instanceof HTMLAudioElement) return el
  } catch {
    // Keep the harness snapshot null-safe while tearing down.
  }
  return null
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
  /**
   * `'synth'` (default) sounds the excerpt on the MIDI synthesizer;
   * `'recording'` plays the file's own embedded audio from the excerpt's
   * start bar to its end bar (as mapped by the sync points) with the cursor
   * following the recording. The recording ignores transposition. The caller
   * should only offer it when `scoreHasRecording(score)` is true.
   */
  source?: ScorePlayerSource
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
  /** Which sound this player produces (chosen at creation). */
  readonly soundSource: ScorePlayerSource
  /**
   * Harness-only snapshot of the live alphaTab player (see `ScorePlayerDebug`).
   * Null-safe: -1/NaN-free so `page.evaluate` polling never throws.
   */
  readonly debug: ScorePlayerDebug
  /**
   * The engine alphaTab really runs (`api.actualPlayerMode`), or null before
   * the player is ready. Reading the live mode — not the requested source —
   * keeps a misconfigured player from reporting the recording while the
   * synthesizer sounds.
   */
  readonly engineMode: ScorePlayerEngine | null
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
   * Whole-song Faixas: 1-based file track index → flag, both true and false
   * so the band is really heard again. Solo-card excerpts still render and
   * sound only the reading track (the whole-song reading passes
   * `isolateTrack:false`); direct calls are still stored while the engine
   * loads and forwarded to the live engine once ready, even when the player
   * was created with isolation. The Ouvir bar shows no Faixas on a solo
   * excerpt, so the isolated sound is unchanged from the musician's side.
   * Wraps `AlphaTabApi.changeTrackMute` / `changeTrackSolo` (alphaTab 1.8.4).
   */
  setTrackMute(track: number, mute: boolean): void
  setTrackSolo(track: number, solo: boolean): void
  onState(cb: (state: ScorePlayerState) => void): () => void
  onPosition(cb: (position: ScorePlayerPosition) => void): () => void
  onBeat(cb: (beat: model.Beat) => void): () => void
  destroy(): void
}

const AVAILABILITY_TIMEOUT_MS = SCORE_WORKER_TIMEOUT_MS

/** Minimal alphaTex (one note) so the probe has a score to generate MIDI from. */
const AVAILABILITY_TEX = '3.3.4'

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
    const { alpha, assets } = await loadScoreEngine()
    const { bravura, sonivox } = assets
    container = createHiddenScoreHost()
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
    worker = playerWorkerOf(player)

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

/**
 * Audible-start probe for the Ouvir availability check: resolves true once
 * non-seek position time advances past zero. A seek (repositioning to the
 * range start) is not audible progress. (The WAV export never calls it; the
 * two share only `SCORE_WORKER_TIMEOUT_MS` via `score-engine.ts`.)
 *
 * Exported for tests: proves the seek guard, so removing `!args.isSeek`
 * fails the seek-only case below instead of silently passing.
 */
export function waitForAudibleProgress(api: AlphaTabApi, timeoutMs: number): Promise<boolean> {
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
      // A seek (repositioning to the range start) is not audible progress.
      if (!args.isSeek && args.currentTime > 0) finish(true)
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
 * Whole-song track selection: a solo excerpt renders and sounds only its
 * reading track; the whole-song Partitura reading renders every track.
 * Exported for tests: proves the live player gets the whole band, so an
 * isolated-track regression (rendering only the reading track) fails.
 */
export function playbackTrackIndexes(trackCount: number, trackIndex: number, isolate: boolean): number[] {
  if (isolate) return [trackIndex]
  return Array.from({ length: trackCount }, (_, i) => i)
}

/**
 * Whole-song Partitura: every track sounds, so the chart transposition moves
 * all of them (the shared `buildExcerptApiSettings` helper only moves the
 * reading track). No-op for solo excerpts and for an untransposed chart.
 * Exported for tests: proves the transposition reaches every track.
 */
export function applyWholeSongTransposition(
  settings: { notation: { transpositionPitches: number[] } },
  trackCount: number,
  semis: number,
  isolate: boolean,
): void {
  if (!isolate && semis !== 0) {
    settings.notation.transpositionPitches = Array.from({ length: trackCount }, () => semis)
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
  /** Recording mode plays the file's own audio; the synth path is default. */
  const recording = options.source === 'recording'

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
  /** alphaTab enum values for the live mode check (set once the engine loads). */
  let backingTrackMode: number | null = null
  let synthesizerMode: number | null = null
  /** The player's private excerpt copy and its 0-based track, for beat lookup. */
  let copy: model.Score | null = null
  const trackIndex = options.track - 1

  const stateListeners = new Set<(state: ScorePlayerState) => void>()
  const positionListeners = new Set<(position: ScorePlayerPosition) => void>()
  const beatListeners = new Set<(beat: model.Beat) => void>()

  const ready = (async () => {
    const { alpha, assets } = await loadScoreEngine()
    const sfUrl = options.soundFontUrl ?? assets.sonivox
    backingTrackMode = alpha.PlayerMode.EnabledBackingTrack as unknown as number
    synthesizerMode = alpha.PlayerMode.EnabledSynthesizer as unknown as number

    if (destroyed) throw new Error('Tocador destruído antes de iniciar.')

    // Private rendering/playback copy: keep caller's score intact.
    const excerpt = copyScoreForExcerpt(alpha, options.score, options.track, options.start, options.end)
    copy = excerpt

    const targetTrack = excerpt.tracks[trackIndex]
    if (!targetTrack) throw new Error('A faixa escolhida não existe neste arquivo.')

    const settings = buildExcerptApiSettings(alpha, assets, {
      start: options.start,
      end: options.end,
      track: options.track,
      trackCount: excerpt.tracks.length,
      transpose: options.transpose,
      soundFontUrl: sfUrl,
      mode: recording ? 'recording' : 'synth',
    })

    // Whole-song Partitura: every track sounds, so the chart transposition
    // moves all of them (the shared helper only moves the reading track).
    applyWholeSongTransposition(settings, excerpt.tracks.length, options.transpose ?? 0, isolate)

    container = createHiddenScoreHost()
    api = new alpha.AlphaTabApi(container, settings)
    exposeEngineForHarness(api, container)
    const alphaPlayer = api.player
    if (!alphaPlayer) {
      throw new Error('Tocador indisponível neste navegador.')
    }
    guardWorkletPauseRace(alphaPlayer)
    worker = playerWorkerOf(alphaPlayer)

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
          if (!recording && excerpt.tracks.length > 1) {
            api.changeTrackSolo([targetTrack], true)
          }
        } else {
          applyTrackMix(api, excerpt)
        }
        api.playbackSpeed = desiredSpeed
        api.isLooping = desiredLoop
        // The recording has no count-in: its time axis belongs to the file.
        api.countInVolume = !recording && desiredCountIn ? 1 : 0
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
          isSeek: args.isSeek === true,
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

      api!.renderScore(excerpt, playbackTrackIndexes(excerpt.tracks.length, trackIndex, isolate))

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
    soundSource: recording ? 'recording' : 'synth',
    get engineMode() {
      try {
        const mode = api?.actualPlayerMode as unknown as number | undefined
        if (mode === undefined || mode === null) return null
        if (backingTrackMode !== null && mode === backingTrackMode) return 'backing-track'
        if (synthesizerMode !== null && mode === synthesizerMode) return 'synthesizer'
        return null
      } catch {
        return null
      }
    },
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
    get debug() {
      let timePosition = -1
      let tickPosition = -1
      try {
        if (api) {
          timePosition = api.timePosition
          tickPosition = api.tickPosition
        }
      } catch {
        // Keep the harness snapshot null-safe while tearing down.
      }
      const range = (() => {
        try {
          return api?.playbackRange ?? null
        } catch {
          return null
        }
      })()
      const audio = playerBackingTrackAudio(api)
      return {
        timePosition,
        tickPosition,
        playbackSpeed: (() => {
          try {
            return api ? api.playbackSpeed : desiredSpeed
          } catch {
            return desiredSpeed
          }
        })(),
        isLooping: (() => {
          try {
            return api ? api.isLooping : desiredLoop
          } catch {
            return desiredLoop
          }
        })(),
        rangeStart: range ? range.startTick : null,
        rangeEnd: range ? range.endTick : null,
        audioTime: audio ? audio.currentTime * 1000 : null,
        audioRate: audio ? audio.playbackRate : null,
      }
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
      if (!recording) {
        api.playBeat(found.beat)
      }
      // In recording mode there is no synth one-shot (the backing-track
      // output fakes the SoundFont as loaded but sounds nothing): the tap
      // only moves the playhead and arms the next ▶ from there.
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
      if (!destroyed && api) api.countInVolume = !recording && desiredCountIn ? 1 : 0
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
