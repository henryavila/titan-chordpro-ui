import type { AlphaTabApi, model, Settings } from '@coderline/alphatab'
import { excerptTrack, isolateExcerpt } from './notation-loader'

export type ScoreEngineAssets = {
  bravura: string
  sonivox: string
}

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

export async function loadScoreEngine(): Promise<{
  alpha: typeof import('@coderline/alphatab')
  assets: ScoreEngineAssets
}> {
  const [alpha, bravura] = await Promise.all([
    import('@coderline/alphatab'),
    import('@coderline/alphatab/font/Bravura.woff2?url'),
  ])
  return { alpha, assets: { bravura: bravura.default, sonivox: defaultSonivoxUrl() } }
}

export function createHiddenScoreHost(): HTMLDivElement {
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

export type MasterBarTick = {
  index: number
  start: number
  end: number
}

export type ExcerptPlaybackRange = {
  startTick: number
  endTick: number
}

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

/**
 * A private rendering/playback copy of the score holding the excerpt bars:
 * the caller's score is never modified. Validates the reference first, so a
 * bad track or bar range fails before any asset loads.
 *
 * The Json round-trip drops the embedded recording (`BackingTrack.rawAudioFile`
 * is `@json_ignore`); the sync-point automations survive it. Re-attaching the
 * backing track here keeps the Gravação player on the same isolated excerpt
 * as the Sintetizador one, so bar indexes (and the cursor keys built on them)
 * need no re-basing.
 */
export function copyScoreForExcerpt(
  alpha: typeof import('@coderline/alphatab'),
  score: model.Score,
  track: number,
  start: number,
  end?: number,
): model.Score {
  excerptTrack(score, track, start, end)
  const copy = isolateExcerpt(
    alpha.model.JsonConverter.jsObjectToScore(
      alpha.model.JsonConverter.scoreToJsObject(score),
    ),
    start,
    end,
  )
  if (score.backingTrack?.rawAudioFile?.length) {
    copy.backingTrack = score.backingTrack
  }
  const targetTrack = copy.tracks[track - 1]
  if (!targetTrack) throw new Error('A faixa escolhida não existe neste arquivo.')
  return copy
}

export type ExcerptApiSettings = {
  /** 1-based start master bar. */
  start: number
  /** 1-based inclusive end master bar (defaults to the end of the score). */
  end?: number
  /** 1-based reference track. */
  track: number
  /** How many tracks the (copied) score holds, so every other track stays at 0. */
  trackCount: number
  /** Partitura transposition in semitones (pitch follows Partitura; frets do not change pitch). */
  transpose?: number
  /** Optional SoundFont URL override (defaults to sonivox.sf3 next to the bundle). */
  soundFontUrl?: string
  /**
   * `'synth'` plays the excerpt on the MIDI synthesizer; `'recording'` plays
   * the file's own embedded audio (`score.backingTrack`) following its sync
   * points (`MasterBar.syncPoints`, via `api.updateSyncPoints`). Recording
   * ignores transposition: the audio is fixed, so the pitch stays original.
   */
  mode?: 'synth' | 'recording'
}

/**
 * The hidden-player settings shared by Ouvir and the audio download: the SVG
 * engine draws into a hidden host, the excerpt bars stay visible, the chart
 * transposition moves the pitch, and the bundled SoundFont sounds the synth.
 * In recording mode the player runs `PlayerMode.EnabledBackingTrack` instead:
 * no SoundFont is needed (the backing-track output fakes it as loaded), the
 * excerpt range still comes from `api.playbackRange`, and `playbackSpeed`
 * still applies — the alphaTab backing-track output forwards it to the audio
 * element's `playbackRate`.
 */
export function buildExcerptApiSettings(
  alpha: typeof import('@coderline/alphatab'),
  assets: ScoreEngineAssets,
  options: ExcerptApiSettings,
): Settings {
  const settings = new alpha.Settings()
  settings.core.useWorkers = false
  settings.core.enableLazyLoading = false
  settings.core.engine = 'svg'
  settings.core.smuflFontSources = new Map([[alpha.FontFileFormat.Woff2, assets.bravura]])
  settings.display.startBar = options.start
  settings.display.barCount =
    options.end === undefined ? -1 : options.end - options.start + 1

  const recording = options.mode === 'recording'
  const semis = recording ? 0 : (options.transpose ?? 0)
  if (semis !== 0) {
    settings.notation.transpositionPitches = Array.from(
      { length: Math.max(options.trackCount, options.track) },
      (_, i) => (i === options.track - 1 ? semis : 0),
    )
  }

  settings.player.playerMode = recording
    ? alpha.PlayerMode.EnabledBackingTrack
    : alpha.PlayerMode.EnabledSynthesizer
  settings.player.enablePlayer = true
  settings.player.enableCursor = false
  settings.player.enableAnimatedBeatCursor = false
  settings.player.enableElementHighlighting = false
  settings.player.enableUserInteraction = false
  settings.player.scrollMode = alpha.ScrollMode.Off
  settings.player.soundFont = options.soundFontUrl ?? assets.sonivox
  return settings
}

/** The worker and the audio output must come up within this long (Ouvir probe and WAV export share it). */
export const SCORE_WORKER_TIMEOUT_MS = 10000

/**
 * Waits for the alphaTab player worklet to come up, sharing the timeout and
 * worker-`error` detection between the Ouvir probe and the offline WAV
 * export. Returns false (never throws) when the host lacks the bundler
 * plugin or the worker fails — e.g. a 404 on `alphaTab.worker.mjs`.
 */
export function waitForPlayerEvent(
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

export function waitForPlaybackReady(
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

/** The worker behind an alphaTab web player, for explicit teardown. */
export function playerWorkerOf(player: unknown): Worker | undefined {
  const wrapper = player as { instance?: { worker?: Worker } } | null | undefined
  return wrapper?.instance?.worker
}
