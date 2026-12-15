import { ref } from 'vue'
import { scoreFilenameStem } from '@henryavila/titan-chordpro-ui'
import type { model } from '@coderline/alphatab'
import { saveBlob } from './download-score'

export type ScoreAudioExportSource = {
  getScore: () => model.Score | null
  getTrack: () => number
  getStart: () => number
  getEnd: () => number | undefined
  getTranspose: () => number
  getName: () => string
}

function clampSpeed(ratio: number): number {
  if (!Number.isFinite(ratio)) return 1
  return Math.min(1, Math.max(0.25, ratio))
}

/**
 * One solo card's "Baixar áudio do trecho": renders the excerpt offline with
 * the Ouvir sound at the chosen speed and downloads a WAV named after the
 * solo. Any failure (no worker/worklet, SoundFont load error) leaves one
 * line in the menu and downloads nothing.
 */
export function useScoreAudioExport(source: ScoreAudioExportSource) {
  const busy = ref(false)
  const error = ref('')

  async function downloadAudio(speed: number): Promise<void> {
    if (busy.value) return
    const score = source.getScore()
    if (!score) {
      error.value = 'Não foi possível gerar o áudio neste aparelho.'
      return
    }
    busy.value = true
    error.value = ''
    try {
      const { exportExcerptAudio } = await import('./export-audio')
      const safe = clampSpeed(speed)
      const { sampleRate, samples } = await exportExcerptAudio({
        score,
        track: source.getTrack(),
        start: source.getStart(),
        end: source.getEnd(),
        transpose: source.getTranspose(),
        speed: safe,
      })
      const { encodeWav } = await import('./encode-wav')
      const wav = encodeWav(samples, sampleRate)
      const percent = Math.round(safe * 100)
      saveBlob(
        `${scoreFilenameStem(source.getName())} (trecho, ${percent}%).wav`,
        new Blob([wav as BlobPart], { type: 'audio/wav' }),
      )
    } catch {
      error.value = 'Não foi possível gerar o áudio neste aparelho.'
    } finally {
      busy.value = false
    }
  }

  return { audioBusy: busy, audioError: error, downloadAudio }
}

export type ScoreAudioExport = ReturnType<typeof useScoreAudioExport>
