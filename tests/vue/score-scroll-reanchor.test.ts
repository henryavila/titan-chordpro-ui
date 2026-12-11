import { readFileSync } from 'node:fs'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { memoryStore, parse, scrollAtPlayhead } from '../../src/core'
import { loadNotation, playOrder } from '../../src/vue/chart/notation-loader'
import { timingFromScore } from '../../src/vue/chart/score-timing'
import { useAutoScroll } from '../../src/vue/use/useAutoScroll'
import { useScoreRail } from '../../src/vue/use/useScoreRail'
import { metronomePulseHit, useMetronome } from '../../src/vue/use/useMetronome'

beforeEach(() => vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('a real scroll event reanchors the score click even when dragged forward across a beat mark', async () => {
  const score = await loadNotation(new Uint8Array(readFileSync('fixtures/notation/full-song.gp')))
  const timing = timingFromScore(score, '', 1, undefined, await playOrder(score))
  const total = timing.seconds.reduce((a, b) => a + b, 0)
  const nextBeat = timing.beatMarks![0]![1]!.at
  const target = nextBeat * 1.2
  const followingBeat = timing.beatMarks![0]![2]!.at
  const el = document.createElement('div')
  const system = document.createElement('div')
  system.dataset.scoreSystem = ''
  system.dataset.scoreSeconds = String(total)
  el.append(system)
  Object.defineProperties(el, { scrollHeight: { value: 1000000 }, clientHeight: { value: 100 } })
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: 0 } as DOMRect)
  vi.spyOn(system, 'getBoundingClientRect').mockImplementation(() => ({ top: -el.scrollTop, height: 1000000 } as DOMRect))
  const played: number[] = []
  vi.stubGlobal('AudioContext', class {
    state = 'running'; currentTime = 0; destination = {}
    close() {} resume() {}
    createOscillator() { return { frequency: { setValueAtTime: () => played.push(performance.now()) }, connect() {}, start() {}, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
  })
  const scroll = useAutoScroll({
    scroller: ref(el), page: ref(null), parsed: () => parse(readFileSync('fixtures/sda/005-tua-vontade.cho', 'utf8')),
    blocks: () => [], barPx: () => 20, notationReflow: () => false, autoHide: () => false,
    follow: () => true, metRunning: () => met.running.value, stopMet: () => met.stop(),
    dismissEnd() {}, offerNext() {}, canScroll: () => true, startLinked: () => met.start(), scoreMeasure: () => true,
  })
  const met = useMetronome({
    songKey: ref('scroll-wiring'), tempo: ref(120), time: ref('4/4'), store: memoryStore(),
    scrolling: scroll.scrolling, scrollable: ref(true), onFollowStart: scroll.startScroll,
    onFollowStop: scroll.stopScroll, onPanelClose() {}, scoreSource: () => rail.metronomeSource(),
  })
  const rail = useScoreRail({ scoreReading: ref(true), clock: scroll.clock, seekVersion: scroll.seekVersion,
    scrolling: scroll.scrolling, moments: ref(timing.moments), fallbackBeat: met.beat, fallbackBeats: met.bar })
  rail.adopt(timing)
  met.countInOn.value = false
  met.setSound(true)
  try {
    scroll.toggleScroll()
    vi.advanceTimersByTime(32)
    expect(played).toHaveLength(1)
    el.dispatchEvent(new Event('scroll')) // own RAF writes must not look like a drag
    expect(scroll.seekVersion.value).toBe(0)
    el.scrollTop = scrollAtPlayhead(scroll.rebuildTimeline(), target / total, el.clientHeight)
    el.dispatchEvent(new Event('scroll')) // same handler as the user's scrollbar/drag
    expect(scroll.seekVersion.value).toBe(1)
    expect(rail.metronomeSource()!.position).toBeCloseTo(target, 6)
    expect(rail.metronomeSource()!.seekVersion).toBe(1)
    played.length = 0
    vi.advanceTimersByTime(16)
    expect(played).toHaveLength(0)
    expect(metronomePulseHit(true, met.beat.value, met.beatClock.value)).toBe('')
    vi.advanceTimersByTime(Math.ceil((followingBeat - target) * 1000))
    expect(played).toHaveLength(1)
    expect(played[0]! - 32).toBeGreaterThanOrEqual((followingBeat - target) * 1000 - 16)
    expect(played[0]! - 32).toBeLessThanOrEqual((followingBeat - target) * 1000 + 16)
    expect(met.beat.value).toBe(2)
  } finally { met.dispose(); scroll.stopScroll() }
})
