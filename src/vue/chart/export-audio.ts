import type { AlphaTabApi, model, synth } from '@coderline/alphatab'
import {
  buildExcerptApiSettings,
  computePlaybackRange,
  copyScoreForExcerpt,
  createHiddenScoreHost,
  loadScoreEngine,
  playerWorkerOf,
  type MasterBarTick,
} from './score-engine'

export type ScoreAudioExportOptions = {
  score: model.Score
  /** 1-based track index. */
  track: number
  /** 1-based start master bar. */
  start: number
  /** 1-based inclusive end master bar (defaults to the end of the score). */
  end?: number
  /** Partitura transposition in semitones (pitch follows Partitura; frets do not change pitch). */
  transpose?: number
  /** Playback speed ratio (0.25–1), like Ouvir. No count-in, no metronome, one pass. */
  speed?: number
  /** Optional SoundFont URL override (defaults to sonivox.sf3 next to the bundle). */
  soundFontUrl?: string
}

export type ScoreAudioExport = {
  sampleRate: number
  /** Interleaved stereo float samples in [-1, 1]. */
  samples: Float32Array
}

const EXPORT_SAMPLE_RATE = 44100
/** Audio synthesized per worker round-trip; the caller yields to the event loop between chunks. */
const EXPORT_CHUNK_MS = 2000

function clampSpeed(ratio: number | undefined): number {
  if (ratio === undefined) return 1
  if (!Number.isFinite(ratio)) return 1
  return Math.min(1, Math.max(0.25, ratio))
}

/**
 * The offline exporter (`AlphaTabApi.exportAudio`, since alphaTab 1.6) has no
 * speed knob: `AudioExportOptions` carries range, volumes and transposition,
 * never a tempo scale. So the isolated copy itself plays slower at a lower
 * tempo — the same pitch stretched in time, like Ouvir at that speed.
 */
function applySpeedToTempo(
  alpha: typeof import('@coderline/alphatab'),
  score: model.Score,
  speed: number,
): void {
  // Score.tempo is a derived getter (the first tempo automation, or 120),
  // so only the automations are scaled — same pitch stretched in time.
  const initial = score.tempo > 0 ? score.tempo : 120
  for (const bar of score.masterBars) {
    for (const automation of bar.tempoAutomations) automation.value *= speed
  }
  const first = score.masterBars[0]
  if (first && !first.tempoAutomations.some((automation) => automation.ratioPosition === 0)) {
    // No explicit tempo at the downbeat: pin the carried tempo, scaled.
    const automation = new alpha.model.Automation()
    automation.type = alpha.model.AutomationType.Tempo
    automation.value = initial * speed
    automation.ratioPosition = 0
    first.tempoAutomations.unshift(automation)
  }
}

function soloVolumes(trackCount: number, track: number): Map<number, number> {
  const volumes = new Map<number, number>()
  for (let i = 0; i < trackCount; i++) {
    if (i !== track - 1) volumes.set(i, 0)
  }
  return volumes
}

function waitForExportReady(
  api: AlphaTabApi,
  player: NonNullable<AlphaTabApi['player']>,
  start: number,
  end: number | undefined,
): Promise<{ startTick: number; endTick: number }> {
  return new Promise((resolve, reject) => {
    let settled = false
    let rendered = false
    let playable = false
    const finish = (result: { startTick: number; endTick: number } | Error) => {
      if (settled) return
      settled = true
      unregRendered()
      unregPlayable()
      unregSfError()
      unregMidiError()
      unregError()
      if (result instanceof Error) reject(result)
      else resolve(result)
    }
    const maybeDone = () => {
      if (!rendered || !playable) return
      const lookup = api.tickCache
      if (!lookup) {
        finish(new Error('Não foi possível preparar o trecho para o áudio.'))
        return
      }
      const ticks: MasterBarTick[] = lookup.masterBars.map((b) => ({
        index: b.masterBar.index,
        start: b.start,
        end: b.end,
      }))
      const range = computePlaybackRange(ticks, start, end)
      if (!range) {
        finish(new Error('Não foi possível preparar o trecho para o áudio.'))
        return
      }
      finish(range)
    }
    const unregRendered = api.playerReady.on(() => {
      rendered = true
      maybeDone()
    })
    const unregPlayable = player.readyForPlayback.on(() => {
      playable = true
      maybeDone()
    })
    const unregSfError = player.soundFontLoadFailed.on((err) => finish(err))
    const unregMidiError = player.midiLoadFailed.on((err) => finish(err))
    const unregError = api.error.on((err) => finish(err))
    if (api.isReadyForPlayback) {
      rendered = true
      playable = true
      maybeDone()
    }
  })
}

/**
 * Renders the excerpt to raw audio with the Ouvir sound — same track, same
 * bars, repeats in play order, chart transposition, chosen speed — through
 * alphaTab 1.8.4's offline export (`AlphaTabApi.exportAudio`), faster than
 * real time, without ever sounding. The SoundFont comes from the api that
 * already loaded it, so it downloads once per page.
 */
export async function exportExcerptAudio(
  options: ScoreAudioExportOptions,
): Promise<ScoreAudioExport> {
  if (!Number.isInteger(options.start) || options.start < 1) {
    throw new Error('O compasso inicial deve ser um número inteiro a partir de 1.')
  }
  if (options.end !== undefined && (!Number.isInteger(options.end) || options.end < options.start)) {
    throw new Error('O último compasso deve vir depois do primeiro.')
  }
  const speed = clampSpeed(options.speed)

  const { alpha, assets } = await loadScoreEngine()
  // Private isolated copy: the caller's score keeps its tempo and links.
  const copy = copyScoreForExcerpt(alpha, options.score, options.track, options.start, options.end)
  applySpeedToTempo(alpha, copy, speed)

  const settings = buildExcerptApiSettings(alpha, assets, {
    start: options.start,
    end: options.end,
    track: options.track,
    trackCount: copy.tracks.length,
    transpose: options.transpose,
    soundFontUrl: options.soundFontUrl,
  })

  let container: HTMLDivElement | null = createHiddenScoreHost()
  let api: AlphaTabApi | null = null
  let exporter: synth.IAudioExporter | null = null
  try {
    api = new alpha.AlphaTabApi(container, settings)
    const alphaPlayer = api.player
    if (!alphaPlayer) throw new Error('Tocador indisponível neste navegador.')

    const ready = waitForExportReady(api, alphaPlayer, options.start, options.end)
    api.renderScore(copy, [options.track - 1])
    const range = await ready

    const exportOptions: synth.AudioExportOptions = {
      sampleRate: EXPORT_SAMPLE_RATE,
      useSyncPoints: true,
      masterVolume: 1,
      metronomeVolume: 0,
      playbackRange: range,
      trackVolume: soloVolumes(copy.tracks.length, options.track),
      trackTranspositionPitches: new Map(),
    }
    exporter = await api.exportAudio(exportOptions)

    const parts: Float32Array[] = []
    let total = 0
    for (;;) {
      const chunk = await exporter.render(EXPORT_CHUNK_MS)
      if (!chunk) break
      parts.push(chunk.samples)
      total += chunk.samples.length
      // Long excerpts synthesize in many chunks: yield so the page stays alive.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    const samples = new Float32Array(total)
    let offset = 0
    for (const part of parts) {
      samples.set(part, offset)
      offset += part.length
    }
    return { sampleRate: EXPORT_SAMPLE_RATE, samples }
  } finally {
    try {
      exporter?.destroy()
    } catch {
      // Ignore exporter teardown errors.
    }
    try {
      api?.destroy()
    } catch {
      // Ignore teardown errors.
    }
    try {
      playerWorkerOf(api?.player)?.terminate()
    } catch {
      // Ignore worker teardown errors.
    }
    container?.remove()
    container = null
  }
}
