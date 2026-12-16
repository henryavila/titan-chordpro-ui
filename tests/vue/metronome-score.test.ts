import { computed, effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { memoryStore, readStrumPatterns, scoreClock } from '../../src/core'
import { useMetronomeStrum } from '../../src/vue/use/useMetronomeStrum'
import { useStrumSound } from '../../src/vue/use/useStrumSound'
import { useScoreRail } from '../../src/vue/use/useScoreRail'
import { metronomePulseHit, useMetronome } from '../../src/vue/use/useMetronome'

beforeEach(() => vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'setInterval', 'clearInterval'] }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

function setup(position = 0, countIn = false) {
  // Clock units, not a fabricated ChordPro song: a fractional pickup repeated
  // twice, a repeated 1/4 bar, then 3/4 with a tempo change inside its last beat.
  const clock = scoreClock([
    { ticks: 1440, beatTicks: 960, beats: 4, meter: '4/4' },
    { ticks: 960, beats: 1, meter: '1/4' },
    { ticks: 2880, beats: 3, meter: '3/4', tempos: [{ ratio: 5 / 6, bpm: 60 }] },
  ], 120, [0, 0, 1, 1, 2])
  const total = clock.seconds.reduce((a, b) => a + b, 0)
  const scrolling = ref(false)
  const scoreReading = ref(true)
  let origin = 0
  const now = ref(0)
  setInterval(() => { now.value = performance.now() }, 1)
  const offset = ref(position)
  const seekVersion = ref(0)
  const songClock = computed(() => (offset.value + (scrolling.value ? (now.value - origin) / 1000 : 0)) / total)
  const played: { at: number; accent: boolean }[] = []
  vi.stubGlobal('AudioContext', class {
    state = 'running'; currentTime = 0; destination = {}
    close() {} resume() {}
    createOscillator() { return { type: '', frequency: { setValueAtTime: (hz: number) => played.push({ at: performance.now(), accent: hz === 1568 }) }, connect() {}, start() {}, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
  })
  const m = useMetronome({
    songKey: ref('clock-unit'), tempo: ref(120), time: ref('4/4'), store: memoryStore(), scrolling, scrollable: ref(true),
    onFollowStart: () => { origin = performance.now(); scrolling.value = true },
    onFollowStop: () => { scrolling.value = false }, onPanelClose() {},
    scoreSource: () => rail.metronomeSource(),
  })
  const rail = useScoreRail({ scoreReading, scrolling, clock: songClock, moments: ref(clock.moments), fallbackBeat: m.beat, fallbackBeats: m.bar, seekVersion })
  rail.adopt({ ...clock, text: '', barCount: 3, beats: [2, 1, 3], beatSeconds: [0.5, 0.5, 0.5], start: 1 })
  m.countInOn.value = countIn
  m.setSound(true)
  return { m, rail, played, scoreReading, scrolling, seek: (seconds: number) => { offset.value = seconds; origin = performance.now(); seekVersion.value++ } }
}

it('clicks the real marks, accents every pickup/pass and follows an intra-beat tempo change', () => {
  const { m, played } = setup()
  m.start()
  vi.advanceTimersByTime(4500)
  // 0, .5, .75, 1.25 (pickup); 1.5, 2 (one-beat repeats);
  // 2.5, 3, 3.5 (3/4). Its final beat ends at 4.25, not 4.
  expect(played.map(p => p.accent)).toEqual([true, false, true, false, true, true, true, false, false])
  const due = [0, 500, 750, 1250, 1500, 2000, 2500, 3000, 3500]
  played.forEach((click, i) => {
    expect(click.at).toBeGreaterThanOrEqual(due[i]!)
    expect(click.at - due[i]!).toBeLessThanOrEqual(17) // one animation frame
  })
  m.dispose()
})

it('resumes mid-beat without a click, then pulses and clicks the next score beat in phase', () => {
  const { m, rail, played } = setup(2.8)
  m.start()
  expect(m.beat.value).toBe(rail.beat.value)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('')
  vi.advanceTimersByTime(32)
  expect(played).toHaveLength(0)
  expect(m.beat.value).toBe(rail.beat.value)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('')
  vi.advanceTimersByTime(192) // score 3.024, beat 2; free clock would still be beat 1
  expect(played.map(p => p.accent)).toEqual([false])
  expect(m.beat.value).toBe(1)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('n')
  vi.advanceTimersByTime(272)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('')
  vi.advanceTimersByTime(240)
  expect(played.map(p => p.accent)).toEqual([false, false])
  // Changed tempo in the middle of beat 3: its actual duration is .75s.
  vi.advanceTimersByTime(256)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('n')
  m.dispose()
})

it('keeps the count-in and hands over without an extra free-running accent mid-bar', () => {
  const { m, played } = setup(2.8, true)
  m.start()
  vi.advanceTimersByTime(2032)
  expect(played.map(p => p.accent)).toEqual([true, false, false, false])
  expect(m.countIn.value).toBe(0)
  vi.advanceTimersByTime(208)
  expect(played.map(p => p.accent)).toEqual([true, false, false, false, false])
  m.dispose()
})

it.each([true, false])('releases every run: next plain start clicks beat 1 (score reading %s)', (reading) => {
  const { m, played, scoreReading, scrolling } = setup()
  m.start()
  vi.advanceTimersByTime(800)
  expect(played.map(p => p.accent)).toEqual([true, false, true])
  m.stop()
  scoreReading.value = reading
  scrolling.value = false
  m.follow.value = false
  played.length = 0
  m.start()
  vi.advanceTimersByTime(32)
  expect(played.map(p => p.accent)).toEqual([true])
  expect(m.beat.value).toBe(0)
  m.dispose()
})

it('joining exactly on a non-downbeat schedules that beat, without a fresh accent', () => {
  const { m, played } = setup(3)
  m.start()
  expect(m.beat.value).toBe(1)
  vi.advanceTimersByTime(32)
  expect(played.map(p => p.accent)).toEqual([false])
  expect(m.beat.value).toBe(1)
  m.dispose()
})

it('releasing the score preserves the current beat and remaining phase', () => {
  const { m, played, scoreReading } = setup(2.8)
  m.start()
  vi.advanceTimersByTime(240) // beat 2 began at score second 3
  scoreReading.value = false
  played.length = 0
  vi.advanceTimersByTime(32)
  expect(played).toHaveLength(0)
  expect(m.beat.value).toBe(1)
  vi.advanceTimersByTime(480)
  expect(played.map(p => p.accent)).toEqual([false])
  expect(m.beat.value).toBe(2)
  m.dispose()
})

it.each([0.2, 3.2])('seek to %s reanchors the cursor and waits for the next real mark', (target) => {
  const { m, played, seek } = setup()
  m.start()
  vi.advanceTimersByTime(1800)
  seek(target)
  played.length = 0
  vi.advanceTimersByTime(32)
  expect(played).toHaveLength(0)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('')
  vi.advanceTimersByTime(304)
  expect(played.map(p => p.accent)).toEqual([false])
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('n')
  vi.advanceTimersByTime(target > 3 ? 360 : 120)
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('')
  m.dispose()
})

it('backwards seek does not lose the next pickup downbeat or its repeated one-beat accents', () => {
  const { m, played, seek } = setup()
  m.start()
  vi.advanceTimersByTime(1800)
  seek(0.6)
  played.length = 0
  vi.advanceTimersByTime(32)
  expect(played).toHaveLength(0)
  vi.advanceTimersByTime(128)
  expect(played.map(p => p.accent)).toEqual([true]) // next pickup pass at .75
  expect(metronomePulseHit(true, m.beat.value, m.beatClock.value)).toBe('1')
  vi.advanceTimersByTime(1264)
  expect(played.map(p => p.accent)).toEqual([true, false, true, true])
  m.dispose()
})

it.each([true, false])('Partitura never feeds batida, then restores the free-clock scheduler (linked: %s)', async (linked) => {
  const { m, scoreReading } = setup()
  m.follow.value = linked
  const strumSound = useStrumSound()
  // Spy on the boundary: no score beat may reach the batida scheduler at all.
  const sync = vi.spyOn(strumSound, 'sync')
  const scope = effectScope()
  const pattern = readStrumPatterns(readFileSync('fixtures/sda/005-tua-vontade.cho', 'utf8')).patterns[0]!
  expect(pattern.slots.length).toBeGreaterThan(0)
  scope.run(() => useMetronomeStrum({ met: m, strumSound, strumPattern: ref(pattern), scoreReading }))
  strumSound.enabled.value = true
  m.start()
  await nextTick()
  for (let frame = 0; frame < 64; frame++) {
    vi.advanceTimersByTime(16)
    await nextTick()
  }
  expect(m.scoreDriven.value).toBe(linked)
  expect(sync).not.toHaveBeenCalled()
  expect(strumSound.enabled.value).toBe(true) // reader preference is retained
  scoreReading.value = false
  vi.advanceTimersByTime(16)
  await nextTick()
  expect(m.scoreDriven.value).toBe(false)
  expect(sync).toHaveBeenLastCalledWith(m.beatClock.value, pattern, 4, 120)
  m.nudgeBpm(20)
  await nextTick()
  expect(sync).toHaveBeenLastCalledWith(m.beatClock.value, pattern, 4, 140)
  scope.stop()
  strumSound.dispose()
  m.dispose()
})

it('Cifra tempo changes keep the original free-clock deadlines and first click on every later run', () => {
  const { m, played, scoreReading } = setup()
  scoreReading.value = false
  m.follow.value = false
  m.start()
  vi.advanceTimersByTime(32)
  expect(played.map(p => p.accent)).toEqual([true])
  m.nudgeBpm(-60) // 60 BPM; the already scheduled beat still lands at .5s
  vi.advanceTimersByTime(480)
  expect(played.map(p => p.accent)).toEqual([true, false])
  vi.advanceTimersByTime(992)
  expect(played.map(p => p.accent)).toEqual([true, false, false])
  expect(played.map(p => p.at)).toEqual([16, 512, 1504])
  m.stop()
  played.length = 0
  m.start()
  vi.advanceTimersByTime(32)
  expect(played.map(p => p.accent)).toEqual([true])
  m.dispose()
})
