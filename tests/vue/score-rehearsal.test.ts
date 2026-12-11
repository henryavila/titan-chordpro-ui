import { readFileSync } from 'node:fs'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import TitanChordpro from '../../src/vue/TitanChordpro.vue'
import { memoryStore, writeScoreReference } from '../../src/core'
import { loadNotation, playOrder } from '../../src/vue/chart/notation-loader'
import { timingFromScore } from '../../src/vue/chart/score-timing'

const reference = writeScoreReference({ src: 'fixtures/notation/full-song.gp', track: 1, start: 1 })
const source = `${readFileSync('fixtures/sda/005-tua-vontade.cho', 'utf8')}\n${reference}`
const score = await loadNotation(new Uint8Array(readFileSync('fixtures/notation/full-song.gp')))
const timing = timingFromScore(score, reference, 1, undefined, await playOrder(score))
const ExternalStub = defineComponent({
  name: 'ExternalScore',
  template: `<div data-score-system data-score-seconds="${timing.seconds.reduce((a, b) => a + b, 0)}"></div>`,
})
let wrapper: VueWrapper | undefined
const frequencies: number[] = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame'] })
  frequencies.length = 0
  vi.stubGlobal('AudioContext', class {
    state = 'running'; currentTime = 0; destination = {}
    close() {} resume() {}
    createOscillator() { return { frequency: { setValueAtTime: (hz: number) => frequencies.push(hz) }, connect() {}, start() {}, stop() {} } }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
  })
})
afterEach(() => { wrapper?.unmount(); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = '' })

async function viewer(scoreFirst = false) {
  wrapper = mount(TitanChordpro, {
    props: { source, storage: memoryStore(), autoHide: false }, attachTo: document.body,
    global: { stubs: { ExternalScore: ExternalStub } },
  })
  await flushPromises()
  wrapper.getComponent(ExternalStub).vm.$emit('timing', timing)
  await flushPromises()
  const scroller = wrapper.get('[data-titan-chordpro-scroll]').element as HTMLElement
  Object.defineProperties(scroller, { clientHeight: { value: 400 }, scrollHeight: { value: 2400 } })
  const system = wrapper.get('[data-score-system]').element
  vi.spyOn(system, 'getBoundingClientRect').mockImplementation(() => ({ top: 100 - scroller.scrollTop, height: 2000 } as DOMRect))
  if (scoreFirst) await wrapper.get('[data-reading="partitura"]').trigger('click')
  await wrapper.get('[data-ensaio-batida]').trigger('click')
  await flushPromises()
  return wrapper
}

it('hides the batida strip in Partitura and restores it in Cifra and Letra', async () => {
  const w = await viewer()
  expect(w.find('[data-strum-dock]').exists()).toBe(true)
  await w.get('[data-reading="partitura"]').trigger('click')
  await flushPromises()
  expect(w.find('[data-strum-dock]').exists()).toBe(false)
  for (const reading of ['cifra', 'letra']) {
    await w.get(`[data-reading="${reading}"]`).trigger('click')
    await flushPromises()
    expect(w.find('[data-strum-dock]').exists()).toBe(true)
  }
})

it.each([false, true])('Rolar in Partitura rehearsal uses the plain label and schedules the score click (score first: %s)', async (scoreFirst) => {
  const w = await viewer(scoreFirst)
  if (!scoreFirst) {
    expect(w.get('[data-scroll]').attributes('title')).toBe('Rolar com batida (espaço)')
    await w.get('[data-reading="partitura"]').trigger('click')
  }
  await flushPromises()
  expect(w.get('[data-scroll]').attributes('title')).toBe('Auto-rolagem (espaço)')
  // Disable count-in so these clicks must come from the score, not the free clock.
  await w.get('[data-met-btn]').trigger('click')
  await flushPromises()
  expect(w.get('[data-met-source="click"]').attributes('aria-pressed')).toBe('true')
  await w.get('[data-met-countin-switch]').trigger('click')
  // Rolar must also replace an explicitly selected batida source in this reading.
  await w.get('[data-met-source="batida"]').trigger('click')
  await w.get('[data-scroll]').trigger('click')
  vi.advanceTimersByTime(32)
  expect(frequencies).toEqual([1568])
  vi.advanceTimersByTime(Math.ceil(timing.beatMarks![0]![1]!.at * 1000))
  expect(frequencies).toEqual([1568, 988])
  await w.get('[data-scroll]').trigger('click')
  for (const reading of ['cifra', 'letra']) {
    await w.get(`[data-reading="${reading}"]`).trigger('click')
    await flushPromises()
    expect(w.get('[data-scroll]').attributes('title')).toBe('Rolar com batida (espaço)')
  }
})
