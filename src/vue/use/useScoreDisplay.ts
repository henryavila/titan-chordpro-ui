import { inject, ref, type InjectionKey } from 'vue'
import { browserStore, readUserPreferences, updateUserPreferences, type ChartStore } from '@henryavila/titan-chordpro-ui'

/** Screen-only ways to see a solo. The PDF keeps the TAB/Partitura choice. */
export type ScoreDisplay = {
  combined: boolean
  songBook: boolean
  slash: boolean
  chordDiagrams: boolean
}

export function createScoreDisplayPreference(store: ChartStore) {
  const read = (): ScoreDisplay => {
    const prefs = readUserPreferences(store)
    return {
      combined: prefs.scoreCombined ?? false,
      songBook: prefs.scoreSongBook ?? false,
      slash: prefs.scoreSlash ?? false,
      chordDiagrams: prefs.scoreChordDiagrams ?? false,
    }
  }
  const value = ref<ScoreDisplay>(read())
  function set(patch: Partial<ScoreDisplay>) {
    value.value = { ...value.value, ...patch }
    updateUserPreferences(store, {
      scoreCombined: value.value.combined,
      scoreSongBook: value.value.songBook,
      scoreSlash: value.value.slash,
      scoreChordDiagrams: value.value.chordDiagrams,
    })
  }
  return { value, set }
}

export const scoreDisplayKey: InjectionKey<ReturnType<typeof createScoreDisplayPreference>> = Symbol('score-display')
export function useScoreDisplay() {
  return inject(scoreDisplayKey, undefined) ?? createScoreDisplayPreference(browserStore())
}
