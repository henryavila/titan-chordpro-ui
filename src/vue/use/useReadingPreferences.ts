import { provide } from 'vue'
import { createTabRhythmPreference, tabRhythmKey } from './useTabRhythm'
import { createNoteNamesPreference, noteNamesKey } from './useNoteNames'
import { createScoreDisplayPreference, scoreDisplayKey } from './useScoreDisplay'
import type { ChartStore } from '@henryavila/titan-chordpro-ui'

/** Device reading choices shared by every solo on this mount. */
export function provideReadingPreferences(store: ChartStore) {
  const tabRhythm = createTabRhythmPreference(store)
  provide(tabRhythmKey, tabRhythm)
  provide(noteNamesKey, createNoteNamesPreference(store))
  provide(scoreDisplayKey, createScoreDisplayPreference(store))
  return tabRhythm
}
