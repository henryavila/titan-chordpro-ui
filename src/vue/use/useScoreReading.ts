import { ref, type Ref } from 'vue'
import type { Lens } from '@henryavila/titan-chordpro-ui'

/**
 * Whole-song Ouvir sounding right now. A module singleton (like
 * `scorePlaybackUnsupported`) so the dock can park Rolar without event
 * plumbing through every chart layer. Only the whole-song Partitura reading
 * ever sets it; solo cards keep their own bar and Rolar.
 */
export const songListenPlaying = ref(false)

/** Accessible reason shown while the whole-song Ouvir parks Rolar. */
export const SONG_LISTEN_OFF_LABEL = 'Desligado enquanto Ouvir toca'

/** Zoom steps of the score reading. 0 is the fit-to-screen width. */
export const SCORE_ZOOMS = [0, 1.1, 1.3, 1.5, 2] as const

/**
 * Reading switch between cifra, letra and partitura, plus the score zoom.
 *
 * Cifra restores the chord lane the musician was on (`chordLens`); letra and
 * partitura leave it alone so going back lands where it was. Type size
 * (`bias`) only moves outside the score reading — inside it, +/- walks the
 * zoom steps.
 */
export function useScoreReading(deps: {
  partituraOn: Ref<boolean>
  partituraAvailable: Ref<boolean>
  scoreReading: Ref<boolean>
  lens: Ref<Lens>
  chordLens: Ref<Exclude<Lens, 'letra'>>
  setLens: (value: Lens) => void
  scoreZoom: Ref<number>
  bias: Ref<number>
}) {
  function showCifra() {
    deps.partituraOn.value = false
    deps.setLens(deps.chordLens.value)
  }

  function showLetra() {
    deps.partituraOn.value = false
    deps.setLens('letra')
  }

  function showPartitura() {
    if (!deps.partituraAvailable.value) return
    deps.partituraOn.value = true
  }

  function toggleReading() {
    if (deps.scoreReading.value) showCifra()
    else if (deps.lens.value === 'letra') showCifra()
    else showLetra()
  }

  function stepScoreZoom(dir: -1 | 1) {
    const at = SCORE_ZOOMS.indexOf(deps.scoreZoom.value as (typeof SCORE_ZOOMS)[number])
    const i = at < 0 ? 0 : at
    deps.scoreZoom.value = SCORE_ZOOMS[Math.max(0, Math.min(SCORE_ZOOMS.length - 1, i + dir))]!
  }

  function smallerReading() {
    if (deps.scoreReading.value) stepScoreZoom(-1)
    else deps.bias.value = Math.max(-3, deps.bias.value - 1)
  }

  function biggerReading() {
    if (deps.scoreReading.value) stepScoreZoom(1)
    else deps.bias.value = Math.min(5, deps.bias.value + 1)
  }

  return { showCifra, showLetra, showPartitura, toggleReading, stepScoreZoom, smallerReading, biggerReading }
}
