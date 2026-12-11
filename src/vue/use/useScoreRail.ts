import { computed, ref, type Ref } from 'vue'
import type { ScoreBeatMark, ScoreMoment } from '@henryavila/titan-chordpro-ui'
import { scoreRailAt } from '../chart/score-timing'
import type { ScoreBeatSource } from './useMetronome'
import type { ScoreTiming } from '../chart/score-timing'

/**
 * Score time shared by the Partitura band and its beat rail.
 *
 * The rail reads the band's own clock at frame precision, so every beat of a
 * bar shows in order even when a bar is shorter than the once-a-second reading
 * update. While the band is not moving — the count-in, or the click running
 * with Rolar off — the numbers follow the metronome, exactly as they do in the
 * Cifra reading; only a rolling score hands them to the score clock.
 *
 * Only whole numbers leave this composable: the bar and the beat ordinal.
 * Passing the raw per-frame seconds to the page would re-render the whole
 * sheet 60 times a second (see `useAutoScroll`'s once-a-second readout), so
 * the band and the counter subscribe to values that change once per bar/beat.
 */
export function useScoreRail(deps: {
  scoreReading: Ref<boolean>
  /** Fraction of the song played, written every animation frame by the scroll clock. */
  clock: Ref<number>
  seekVersion?: Ref<number>
  /** True while the Partitura playhead is actually moving. */
  scrolling: Ref<boolean>
  moments: Ref<ScoreMoment[]>
  /** Cifra/Letra metronome values, used while the score playhead is still. */
  fallbackBeat: Ref<number>
  fallbackBeats: Ref<number>
}) {
  const seconds = ref<number[]>([])
  const barBeats = ref<number[]>([])
  const barBeatSeconds = ref<number[]>([])
  const barBeatMarks = ref<ScoreBeatMark[][]>([])
  const plays = ref<number[]>([])
  const scoreLive = computed(() => deps.scoreReading.value && deps.scrolling.value)
  const playhead = computed(() => {
    const total = deps.scoreReading.value && deps.clock.value > 0 ? seconds.value.reduce((sum, sec) => sum + sec, 0) : 0
    return total > 0 ? deps.clock.value * total : 0
  })
  const rail = computed(() =>
    scoreRailAt(seconds.value, barBeats.value, plays.value, playhead.value, barBeatSeconds.value, barBeatMarks.value),
  )
  /** Beats before each bar's first mark: the ordinal must not restart at a barline. */
  const beatBase = computed(() => {
    let total = 0
    return barBeatMarks.value.map((marks) => {
      const start = total
      total += marks.length
      return start
    })
  })

  // Flatten the exact marks once per adopted score, retaining every repeat.
  // The clock is sampled by the metronome, not returned as a page-level ref.
  const clickMarks = computed(() => {
    let start = 0
    return barBeatMarks.value.flatMap((marks, bar) => {
      const base = start
      start += seconds.value[bar] ?? 0
      return marks.map((mark) => ({ at: base + mark.at, beat: mark.beat }))
    })
  })
  function metronomeSource(): ScoreBeatSource | null {
    if (!scoreLive.value || !clickMarks.value.length) return null
    return {
      position: playhead.value,
      seekVersion: deps.seekVersion?.value,
      marks: clickMarks.value,
      end: seconds.value.reduce((sum, sec) => sum + sec, 0),
    }
  }

  function adopt(payload: ScoreTiming) {
    seconds.value = payload.seconds
    barBeats.value = payload.beats ?? []
    barBeatSeconds.value = payload.beatSeconds ?? []
    barBeatMarks.value = payload.beatMarks ?? []
    plays.value = payload.plays ?? []
  }

  function clear() {
    seconds.value = []
    barBeats.value = []
    barBeatSeconds.value = []
    barBeatMarks.value = []
    plays.value = []
  }

  /** Click tempo/meter under the linear playhead, or null outside the score. */
  function momentNow(): ScoreMoment | null {
    const list = deps.moments.value
    if (!deps.scoreReading.value || !list.length) return null
    const total = seconds.value.reduce((sum, sec) => sum + sec, 0)
    const t = total > 0 ? deps.clock.value * total : 0
    let current = list[0]!
    for (const moment of list) {
      if (moment.at <= t + 1e-4) current = moment
      else break
    }
    return current
  }

  return {
    seconds,
    metronomeSource,
    playhead,
    /** Excerpt bar under the score clock (integer). -1 at/before the top. */
    barIndex: computed(() => rail.value.bar),
    /** Whole click beats played since the score's first bar (integer). -1 at/before the top. */
    beatOrdinal: computed(() =>
      rail.value.bar >= 0 ? (beatBase.value[rail.value.bar] ?? 0) + rail.value.index : -1,
    ),
    beat: computed(() => (scoreLive.value ? rail.value.beat : deps.fallbackBeat.value)),
    beats: computed(() => (scoreLive.value ? rail.value.beats : deps.fallbackBeats.value)),
    adopt,
    clear,
    momentNow,
  }
}
