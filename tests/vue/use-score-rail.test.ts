import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useScoreRail } from '../../src/vue/use/useScoreRail'
import type { ScoreTiming } from '../../src/vue/chart/score-timing'

function timing(patch: Partial<ScoreTiming> = {}): ScoreTiming {
  return {
    text: '',
    barCount: 2,
    seconds: [2.5, 2.5],
    beats: [4, 4],
    beatSeconds: [0.625, 0.625],
    plays: [1, 1],
    moments: [],
    start: 1,
    ...patch,
  }
}

function railWith(patch: Partial<ScoreTiming> = {}) {
  const scoreReading = ref(true)
  const scrolling = ref(true)
  const clock = ref(0)
  const rail = useScoreRail({
    scoreReading,
    clock,
    scrolling,
    moments: ref([]),
    fallbackBeat: ref(0),
    fallbackBeats: ref(4),
  })
  rail.adopt(timing(patch))
  return { scoreReading, scrolling, clock, rail }
}

describe('useScoreRail', () => {
  it('follows the metronome while the score playhead is still (count-in, Rolar off)', () => {
    // Fresh load: no score time has passed, the click is already on its second
    // beat during the count-in. The rail must not pin itself to beat 1.
    const fallbackBeat = ref(1)
    const fallbackBeats = ref(3)
    const rail = useScoreRail({
      scoreReading: ref(true),
      clock: ref(0),
      scrolling: ref(false),
      moments: ref([]),
      fallbackBeat,
      fallbackBeats,
    })
    rail.adopt(timing())
    expect(rail.beat.value).toBe(1)
    expect(rail.beats.value).toBe(3)
    // Starting the roll hands the numbers back to the score clock: a quarter
    // into the song is the third beat of the bar, not the click's second.
    const scrolling = ref(true)
    const scoreClock = ref(0.25)
    const live = useScoreRail({
      scoreReading: ref(true),
      clock: scoreClock,
      scrolling,
      moments: ref([]),
      fallbackBeat,
      fallbackBeats,
    })
    live.adopt(timing())
    expect(live.beat.value).toBe(2)
    expect(live.beats.value).toBe(4)
    expect(live.playhead.value).toBeCloseTo(1.25, 6)
  })

  it('reads the frame-precise score clock, not the once-a-second progress', () => {
    const { clock, rail } = railWith()
    // 0.25 of 5s = 1.25s into a 2.5s bar with a 0.625s beat → third beat.
    clock.value = 0.25
    expect(rail.beat.value).toBe(2)
    clock.value = 0.5
    expect(rail.beat.value).toBe(0)
    expect(rail.playhead.value).toBeCloseTo(2.5, 6)
    // Entering bar 2 in the middle still shows the sounding beat.
    clock.value = 0.56
    expect(rail.beat.value).toBe(0)
    clock.value = 0.7
    expect(rail.beat.value).toBe(1)
  })

  it('stops a pickup on the beats that bar really has', () => {
    const { clock, rail } = railWith({
      seconds: [0.5, 2.5],
      beats: [1, 4],
      beatSeconds: [0.5, 0.625],
      plays: [1, 1],
    })
    // 0.5s pickup then 2.5s bar: 3s in total.
    clock.value = 0.4 / 3
    expect(rail.beat.value).toBe(0)
    expect(rail.beats.value).toBe(1)
    clock.value = 0.6 / 3
    expect(rail.beat.value).toBe(0)
    expect(rail.beats.value).toBe(4)
  })
})
