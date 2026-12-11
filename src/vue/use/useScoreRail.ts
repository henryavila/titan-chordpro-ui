import { computed, ref, type Ref } from 'vue'
import type { ScoreMoment } from '@henryavila/titan-chordpro-ui'
import { barAt, scoreRailAt } from '../chart/score-timing'
import type { ScoreTiming } from '../chart/score-timing'

/**
 * Score time shared by the Partitura band and its beat rail.
 *
 * The band walks the linear page time of the drawn systems; the rail has to
 * read the same clock, otherwise it counts a free-running metronome beat that
 * never returns to 1 when the bars change. `seconds`, `beats` and `plays` are
 * the published score timing in excerpt order.
 */
export function useScoreRail(deps: {
  scoreReading: Ref<boolean>
  progress: Ref<number>
  moments: Ref<ScoreMoment[]>
  /** Cifra/Letra metronome values, used when the Partitura is not the reading. */
  fallbackBeat: Ref<number>
  fallbackBeats: Ref<number>
}) {
  const seconds = ref<number[]>([])
  const barBeats = ref<number[]>([])
  const plays = ref<number[]>([])
  const playhead = computed(() => {
    const total = deps.scoreReading.value && deps.progress.value > 0 ? seconds.value.reduce((sum, sec) => sum + sec, 0) : 0
    return total > 0 ? deps.progress.value * total : 0
  })
  /** Bar currently painted by the band, and the playhead where it entered. */
  let lastBar = -1
  let barAnchor = 0
  const rail = computed(() => {
    const t = playhead.value
    const bar = barAt(seconds.value, t)
    if (bar !== lastBar) {
      lastBar = bar
      barAnchor = t
    }
    return scoreRailAt(seconds.value, barBeats.value, plays.value, t, barAnchor)
  })

  function adopt(payload: ScoreTiming) {
    seconds.value = payload.seconds
    barBeats.value = payload.beats ?? []
    plays.value = payload.plays ?? []
  }

  function clear() {
    seconds.value = []
    barBeats.value = []
    plays.value = []
    lastBar = -1
  }

  /** Click tempo/meter under the linear playhead, or null outside Partitura. */
  function momentNow(): ScoreMoment | null {
    const list = deps.moments.value
    if (!deps.scoreReading.value || !list.length) return null
    const total = seconds.value.reduce((sum, sec) => sum + sec, 0)
    const t = total > 0 ? deps.progress.value * total : 0
    let current = list[0]!
    for (const moment of list) {
      if (moment.at <= t + 1e-4) current = moment
      else break
    }
    return current
  }

  return {
    seconds,
    playhead,
    beat: computed(() => (deps.scoreReading.value ? rail.value.beat : deps.fallbackBeat.value)),
    beats: computed(() => (deps.scoreReading.value ? rail.value.beats : deps.fallbackBeats.value)),
    adopt,
    clear,
    momentNow,
  }
}
