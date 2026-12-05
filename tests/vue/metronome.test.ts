import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, ref, type Ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TitanChordpro } from '../../src/vue'
import { memoryStore, STORE_KEYS } from '../../src/core'
import { useMetronome, type MetronomeOpts } from '../../src/vue/use/useMetronome'
import { JESUS_1, loadFixture, withDuration, withoutDuration } from '../helpers/load-fixture'

const CHART = withoutDuration(loadFixture(JESUS_1))
const ROLLING = withDuration(CHART)
/** 120 BPM in 4/4: one beat is half a second, one bar two seconds. */
const BEAT = 500

type Calls = { start: number; stop: number; close: number }

function met(over: Partial<MetronomeOpts> = {}) {
  const scrolling = ref(false)
  const scrollable = ref(true)
  const calls: Calls = { start: 0, stop: 0, close: 0 }
  const m = useMetronome({
    songKey: computed(() => 'uma-cancao'),
    tempo: computed(() => '120'),
    time: computed(() => '4/4'),
    store: memoryStore(),
    scrolling,
    scrollable,
    onFollowStart: () => {
      calls.start++
      scrolling.value = true
    },
    onFollowStop: () => {
      calls.stop++
      scrolling.value = false
    },
    onPanelClose: () => {
      calls.close++
    },
    ...over,
  })
  return { m, scrolling, scrollable, calls }
}

/** Walks the beat clock forward. The loop runs on rAF, which the timers fake. */
function beats(n: number) {
  vi.advanceTimersByTime(n * BEAT)
}

/** Lets the first frame land, so beat one has been played and counted. */
function settle() {
  vi.advanceTimersByTime(32)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

// ------------------------------------------------------- the two are one thing

describe('the click and the scroll are one control', () => {
  it('stops the chart when the click is stopped — the contract the comment already claimed', () => {
    const { m, scrolling, calls } = met()
    m.countInOn.value = false
    m.start()
    expect(scrolling.value).toBe(true)

    m.stop()
    expect(calls.stop).toBe(1)
    expect(scrolling.value).toBe(false)
  })

  it('marks runSilent when Rolar starts the linked clock without audio', () => {
    const { m } = met()
    m.countInOn.value = false
    m.sound.value = true
    m.start({ silent: true })
    expect(m.runSilent.value).toBe(true)
    expect(m.running.value).toBe(true)
    m.stop()
    expect(m.runSilent.value).toBe(false)
    // Prefs stay: silence was session-only.
    expect(m.sound.value).toBe(true)
  })

  it('panel toggle never starts silent', () => {
    const { m } = met()
    m.countInOn.value = false
    m.start({ silent: true })
    m.stop()
    m.toggle()
    expect(m.runSilent.value).toBe(false)
    m.stop()
  })

  it('leaves the chart alone when the reader asked for an independent scroll', () => {
    const { m, scrolling, calls } = met()
    m.countInOn.value = false
    m.follow.value = false
    m.start()
    expect(calls.start).toBe(0)
    expect(scrolling.value).toBe(false)

    m.stop()
    expect(calls.stop).toBe(0)
  })

  it('stops the chart even when the click only joined one already rolling', () => {
    const { m, scrolling, calls } = met()
    scrolling.value = true
    m.start()
    // Nothing to start: the chart was already moving.
    expect(calls.start).toBe(0)

    m.stop()
    expect(scrolling.value).toBe(false)
    expect(calls.stop).toBe(1)
  })

  /**
   * The viewer's `stopScroll` calls back into `stop()`, so an unguarded pair
   * would ring each other until the stack gave out.
   */
  it('survives the scroll stopping it back', () => {
    const scrolling = ref(false)
    let stops = 0
    const m: { stop: () => void } = { stop: () => {} }
    const inner = useMetronome({
      songKey: computed(() => 'x'),
      tempo: computed(() => '120'),
      time: computed(() => '4/4'),
      store: memoryStore(),
      scrolling,
      scrollable: ref(true),
      onFollowStart: () => (scrolling.value = true),
      onFollowStop: () => {
        stops++
        scrolling.value = false
        // Exactly what the viewer does on the way out of the scroll.
        inner.stop()
      },
      onPanelClose: () => {},
    })
    m.stop = inner.stop
    inner.countInOn.value = false
    inner.start()
    expect(() => inner.stop()).not.toThrow()
    expect(stops).toBe(1)
    expect(inner.running.value).toBe(false)
  })

  it('does not stop a chart that was never rolling', () => {
    const { m, calls } = met()
    m.stop()
    expect(calls.stop).toBe(0)
  })
})

// ------------------------------------------------------- silent until asked

describe('the click is a visual pulse until the panel turns the sound on', () => {
  it('starts silent — the panel is what arms the oscillator', () => {
    const AC = vi.fn()
    vi.stubGlobal('AudioContext', AC)
    try {
      const { m } = met()
      expect(m.sound.value).toBe(false)
      m.start()
      expect(AC, 'AudioContext was created before the click was armed').not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('builds the oscillator only after the click is turned on', () => {
    const AC = vi.fn(function AudioContext() {
      return {
        state: 'running',
        currentTime: 0,
        resume: () => {},
        close: () => {},
        createOscillator: () => {
          throw new Error('no oscillator in this test')
        },
        createGain: () => ({
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
        }),
      }
    })
    vi.stubGlobal('AudioContext', AC)
    try {
      const { m } = met()
      m.toggleSound()
      expect(m.sound.value).toBe(true)
      m.start()
      expect(AC).toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

// ------------------------------------------------------------- the panel goes

describe('the panel steps aside on start', () => {
  it('closes whatever the reader is holding — phone, desktop, linked or not', () => {
    for (const [follow, already] of [
      [true, false],
      [true, true],
      [false, false],
      [false, true],
    ] as const) {
      const { m, scrolling, calls } = met()
      m.follow.value = follow
      scrolling.value = already
      m.start()
      expect(calls.close).toBe(1)
    }
  })
})

// ----------------------------------------------------------- count-in

describe('a bar of count-in before the chart moves', () => {
  it('holds the chart still for one bar, then starts it on the downbeat', () => {
    const { m, scrolling, calls } = met()
    m.start()
    settle()
    // The click is running, but the chart has not been told anything yet.
    expect(m.running.value).toBe(true)
    expect(scrolling.value).toBe(false)
    expect(m.countIn.value).toBe(4)

    beats(1)
    expect(m.countIn.value).toBe(3)
    beats(2)
    expect(m.countIn.value).toBe(1)
    expect(scrolling.value).toBe(false)

    // Fourth beat lands: the chart joins on the accent that follows it.
    beats(1)
    expect(calls.start).toBe(1)
    expect(scrolling.value).toBe(true)
    expect(m.countIn.value).toBe(0)
    expect(m.beat.value).toBe(0)
  })

  it('counts the bar the chart is written in, not four beats', () => {
    const { m } = met({ time: computed(() => '3/4') })
    m.start()
    expect(m.countIn.value).toBe(3)
  })

  it('never counts into a chart that is already moving', () => {
    const { m, scrolling, calls } = met()
    scrolling.value = true
    m.start()
    expect(m.countIn.value).toBe(0)
    beats(5)
    expect(calls.start).toBe(0)
  })

  it('never counts into a chart that fits the frame — there is no scroll to lead', () => {
    const { m, scrollable, calls } = met()
    scrollable.value = false
    m.start()
    expect(m.countIn.value).toBe(0)
    beats(5)
    expect(calls.start).toBe(0)
    expect(m.running.value).toBe(true)
  })

  it('starts the chart at once when the reader turned the count-in off', () => {
    const { m, scrolling } = met()
    m.countInOn.value = false
    m.start()
    expect(scrolling.value).toBe(true)
    expect(m.countIn.value).toBe(0)
  })

  it('drops the count when stopped mid-count, and never starts the chart', () => {
    const { m, scrolling, calls } = met()
    m.start()
    settle()
    beats(2)
    m.stop()
    expect(m.countIn.value).toBe(0)

    beats(5)
    expect(calls.start).toBe(0)
    expect(scrolling.value).toBe(false)
  })
})

// ------------------------------------------------------------------ tap tempo

describe('beating the tempo out', () => {
  it('says nothing from a single tap — one instant is not an interval', () => {
    const { m } = met()
    m.tap()
    expect(m.tapCount.value).toBe(1)
    expect(m.userBpm.value).toBe(null)
  })

  it('reads the tempo from the gaps between taps', () => {
    const { m } = met()
    for (let i = 0; i < 4; i++) {
      m.tap()
      vi.advanceTimersByTime(500)
    }
    expect(m.bpm.value).toBe(120)
    expect(m.tapCount.value).toBe(4)
  })

  it('follows a musician who settles on a different tempo', () => {
    const { m } = met()
    m.tap()
    vi.advanceTimersByTime(600)
    m.tap()
    vi.advanceTimersByTime(600)
    m.tap()
    expect(m.bpm.value).toBe(100)
  })

  it('starts a new measurement after a pause, instead of averaging across it', () => {
    const { m } = met()
    m.tap()
    vi.advanceTimersByTime(500)
    m.tap()
    expect(m.bpm.value).toBe(120)

    vi.advanceTimersByTime(4000)
    m.tap()
    expect(m.tapCount.value).toBe(1)
    // The long gap is not a 15 BPM tempo: the reading holds until two taps
    // describe an interval again.
    expect(m.bpm.value).toBe(120)
  })

  it('ignores a slip of the hand outside any playable tempo', () => {
    const { m } = met()
    m.tap()
    vi.advanceTimersByTime(500)
    m.tap()
    expect(m.bpm.value).toBe(120)

    // 40 ms apart is 1500 BPM — a double hit, not a tempo.
    vi.advanceTimersByTime(40)
    m.tap()
    expect(m.bpm.value).toBe(120)
  })

  it('keeps the tapped tempo with the song, and gives it back on reset', () => {
    const store = memoryStore()
    const { m } = met({ store })
    m.tap()
    vi.advanceTimersByTime(500)
    m.tap()
    expect(m.bpm.value).toBe(120)

    const again = met({ store })
    again.m.loadBpm()
    expect(again.m.userBpm.value).toBe(120)

    again.m.resetBpm()
    expect(again.m.userBpm.value).toBe(null)
    expect(again.m.tapCount.value).toBe(0)
  })
})

// -------------------------------------------------------------- on the surface

/**
 * The viewer learns its width from a ResizeObserver, which jsdom never runs.
 * Capturing the callbacks lets a test say how wide the frame is, which is the
 * whole point here: the badge has to land in a different place on each.
 */
const observers: ((entries: unknown[]) => void)[] = []
class TestRO {
  constructor(cb: (entries: unknown[]) => void) {
    observers.push(cb)
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mounted: ReturnType<typeof mount>[] = []
let realRO: typeof ResizeObserver

beforeEach(() => {
  observers.length = 0
  realRO = globalThis.ResizeObserver
  globalThis.ResizeObserver = TestRO as unknown as typeof ResizeObserver
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  globalThis.ResizeObserver = realRO
})

async function viewerAt(px: number) {
  vi.useRealTimers()
  const w = mount(TitanChordpro, {
    props: { source: CHART, autoHide: false, storage: memoryStore() },
    attachTo: document.body,
  })
  mounted.push(w)
  await flushPromises()
  observers.forEach((cb) => cb([{ contentRect: { width: px, height: 800 } }]))
  await flushPromises()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }))
  await flushPromises()
  return w
}

describe('the beat readout hangs off the chart, not the window', () => {
  it('sits to the left of the reading column on a wide screen', async () => {
    const w = await viewerAt(1600)
    // A 1600px frame holds a 980px column: leftover is halved on each side.
    const style = w.get('[data-met-count]').attributes('style') ?? ''
    // jsdom 31 simplifies calc((100% - 980px) / 2 - 28px) to 50% - 518px.
    expect(style).toContain('max(12px, 50% - 518px)')
    expect(style).toMatch(/left:/)
    expect(style).not.toMatch(/right:\s*16px/)
  })

  it('stays on the left on a phone — the column is the whole screen', async () => {
    const w = await viewerAt(390)
    const style = w.get('[data-met-count]').attributes('style') ?? ''
    expect(style).toMatch(/left:\s*2px/)
  })

  it('keeps the BPM in the beat column while the click runs', async () => {
    const w = await viewerAt(390)
    const bpm = w.get('[data-met-bpm]')
    expect(bpm.text()).toMatch(/^\d+$/)
    expect(Number(bpm.text())).toBeGreaterThanOrEqual(30)
  })

  it('keeps the count while the panel is closed', async () => {
    const w = await viewerAt(1600)
    expect(w.find('[data-met-countin]').exists()).toBe(false)
    expect(w.get('[data-met-count]').text()).toMatch(/1/)
    expect(w.find('[data-met-pulse]').exists()).toBe(false)
  })
})

/**
 * jsdom reports every element as zero height, so the viewer thinks the chart
 * fits and greys Rolar out. Giving the scroller a body is what makes Rolar a
 * real control, which is the whole point of these cases.
 */
async function viewerWithRoom(props: Record<string, unknown> = {}) {
  const w = mount(TitanChordpro, {
    props: { source: ROLLING, autoHide: false, storage: memoryStore(), ...props },
    attachTo: document.body,
  })
  mounted.push(w)
  await flushPromises()
  const el = w.get('[data-titan-chordpro-scroll]').element as HTMLElement
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 4000 })
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 500 })
  observers.forEach((cb) => cb([{ contentRect: { width: 900, height: 800 } }]))
  await flushPromises()
  return w
}

describe('Rolar is gated on {duration:}', () => {
  it('stays dead without a duration, even when there is paper to move', async () => {
    const w = await viewerWithRoom({ source: CHART })
    const btn = w.get('[data-scroll]')
    expect(btn.attributes('disabled')).toBeDefined()
    expect(btn.attributes('title') ?? '').toMatch(/duração/i)
    await btn.trigger('click')
    await flushPromises()
    expect(btn.text()).toMatch(/Rolar/)
    expect(w.get('.titan-chordpro-progress').classes()).not.toContain('is-live')
    expect(w.find('[data-met-countin]').exists()).toBe(false)
  })

  it('runs when the chart declares a duration', async () => {
    const w = await viewerWithRoom()
    expect(w.get('[data-scroll]').attributes('disabled')).toBeUndefined()
  })
})

describe('Rolar starts the metronome with the chart', () => {
  it('counts in silently, and does not move the chart until the bar is done', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()

    expect(w.find('[data-met-count]').exists(), 'Rolar did not start the metronome').toBe(true)
    expect(w.find('[data-met-pulse]').exists()).toBe(false)
    expect(w.get('[data-titan-chordpro-root]').classes().join(' ')).not.toMatch(/titan-chordpro-head-hit/)
    const chord = w.get('.titan-chordpro-chord')
    expect(getComputedStyle(chord.element).transform).not.toMatch(/translate/i)
    expect(w.find('[data-met-countin]').exists(), 'Rolar skipped the count-in').toBe(true)
    expect(w.get('[data-scroll]').text()).toMatch(/Parar/)
    expect(w.get('.titan-chordpro-progress').classes()).not.toContain('is-live')
    expect(
      w.get('[data-scroll]').element.closest('.titan-chordpro-chrome')!.classList.contains('is-hidden'),
      'autoHide is off, so the dock should still be up',
    ).toBe(false)

    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    expect(w.text()).toContain('Só pulso visual')
  })

  it('tucks the dock away as soon as Rolar is pressed, and the toast sits where the bar was', async () => {
    const w = await viewerWithRoom({ autoHide: true })
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()

    const dock = w.get('[data-scroll]').element.closest('.titan-chordpro-chrome') as HTMLElement
    expect(dock.classList.contains('is-hidden'), 'the dock waited for idle').toBe(true)
    const toast = w.get('.titan-chordpro-toast')
    expect(toast.text()).toMatch(/mostrar/)
    const bottom = toast.attributes('style') ?? ''
    expect(bottom, 'toast still sits above the (now gone) bar').not.toMatch(/124px|78px/)
    expect(bottom).toMatch(/22px|18px|safe-area/)
  })

  it('a second tap on Rolar during the count-in cancels, instead of skipping it', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-countin]').exists()).toBe(true)

    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-count]').exists()).toBe(false)
    expect(w.get('[data-scroll]').text()).toMatch(/Rolar/)
    expect(w.get('.titan-chordpro-progress').classes()).not.toContain('is-live')
  })

  it('leaves the metronome alone when the chart fits the frame', async () => {
    const w = mount(TitanChordpro, {
      props: { source: CHART, autoHide: false, storage: memoryStore() },
      attachTo: document.body,
    })
    mounted.push(w)
    await flushPromises()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-count]').exists()).toBe(false)
  })

  it('does not start the click when the reader unlinked the two', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    await w.get('[data-met-follow]').trigger('click')
    await flushPromises()
    await w.get('[aria-label="Fechar"]').trigger('click')
    await flushPromises()

    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-count]').exists()).toBe(false)
    expect(w.get('.titan-chordpro-progress').classes()).toContain('is-live')
  })

  it('keeps a click the musician turned on, so the next song has sound', async () => {
    const storage = memoryStore()
    const w = await viewerWithRoom({ storage })
    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    await w.get('[data-met-source="click"]').trigger('click')
    await flushPromises()
    expect(JSON.parse(storage.get(STORE_KEYS.prefs)!)).toMatchObject({ metSound: true })
  })

  it('paints the title strip only after the panel asks for it', async () => {
    const storage = memoryStore()
    const w = await viewerWithRoom({ storage })
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('.titan-chordpro-head-hit-1, .titan-chordpro-head-hit-n').exists()).toBe(false)

    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    await w.get('[data-met-head]').trigger('click')
    await flushPromises()
    expect(w.find('.titan-chordpro-head-hit-1, .titan-chordpro-head-hit-n').exists()).toBe(true)
    expect(JSON.parse(storage.get(STORE_KEYS.prefs)!)).toMatchObject({ metPulseHead: true })
  })

  it('inverts the tom pill as its own surface so Tom / key / split stay readable', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    await w.get('[data-met-head]').trigger('click')
    await flushPromises()
    await w.get('[data-met-run]').trigger('click')
    await flushPromises()
    await nextTick()
    await flushPromises()

    const head = w.get('.titan-chordpro-head-hit-1').element as HTMLElement
    const pill = w.get('.titan-chordpro-keypill').element as HTMLElement
    const key = w.get('[data-display-key]').element as HTMLElement
    const tom = [...pill.querySelectorAll('span')].find((el) => el.textContent === 'Tom') as HTMLElement
    expect(tom).toBeTruthy()

    const headMuted = getComputedStyle(head).getPropertyValue('--muted').trim()
    const pillMuted = getComputedStyle(pill).getPropertyValue('--muted').trim()
    const pillChord = getComputedStyle(pill).getPropertyValue('--chord').trim()
    const pillEdge = getComputedStyle(pill).getPropertyValue('--chord-edge').trim()
    const pillSoft = getComputedStyle(pill).getPropertyValue('--chord-soft').trim()
    // jsdom 31 resolves var() inside custom properties, so compare the
    // resolved downbeat tokens instead of the literal `var(--downbeat)` text.
    const downbeat = getComputedStyle(head).getPropertyValue('--downbeat').trim()
    const downbeatInk = getComputedStyle(head).getPropertyValue('--downbeat-ink').trim()
    expect(pillMuted, 'Tom kicker still uses the strip muted (ink on ink)').not.toBe(headMuted)
    expect(pillMuted).toContain(downbeat)
    expect(pillMuted).not.toContain(downbeatInk)
    expect(pillChord).toBe(downbeat)
    expect(pillSoft).toBe(downbeatInk)
    expect(pillEdge, 'split vanished into the pill fill').toContain(downbeat)
    expect(getComputedStyle(key).color).not.toBe(getComputedStyle(pill).backgroundColor)
    expect(getComputedStyle(tom).color).not.toBe(getComputedStyle(pill).backgroundColor)
  })

  it('keeps the count outside the chrome so a hidden dock does not take it', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    const count = w.get('[data-met-count]').element
    expect(count.closest('.titan-chordpro-chrome')).toBeNull()
    const box = w.get('[data-met-count] .titan-chordpro-met-beat')
    expect(getComputedStyle(box.element).width).toBe('20px')
    expect(getComputedStyle(box.element).height).toBe('20px')
  })
})

/**
 * "entrada" labels the count-in bar. Absolute `bottom: 100%` pulled it up into
 * the title strip; it must sit in the count column flow — below the strip,
 * above 1–2–3.
 */
describe('count-in label sits below the title strip', () => {
  it('keeps "entrada" in normal flow above the beat numbers', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()

    const label = w.get('[data-met-countin]').element
    const firstBeat = w.get('.titan-chordpro-met-beat').element
    expect(label.compareDocumentPosition(firstBeat) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const style = getComputedStyle(label)
    expect(style.position, 'absolute bottom:100% pulls the label into the title strip').not.toBe('absolute')
  })

  it('does not pin the label with bottom:100%', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    const style = getComputedStyle(w.get('[data-met-countin]').element)
    // jsdom keeps the specified percentage when layout cannot resolve it.
    expect(style.bottom === '100%' || style.bottom === '100').toBe(false)
  })

  it('clears the chrome pad when placing the count column', async () => {
    const w = await viewerWithRoom()
    observers.forEach((cb) => cb([{ contentRect: { width: 1600, height: 800 } }]))
    await flushPromises()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    const top = Number.parseFloat(
      (w.get('[data-met-count]').attributes('style') ?? '').match(/top:\s*([\d.]+)px/)?.[1] ?? 'NaN',
    )
    // xl chromeTop=16 + headH(72 default in jsdom) + 8 = 96. The old
    // `headH+22` parked "entrada" against the title strip.
    expect(top).toBeGreaterThanOrEqual(90)
  })

  /**
   * "entrada" is ~51px wide; the beat column is 20px and sits 2px from the
   * left on a phone. Centering the word hangs off-screen and the root clips
   * the E. Grow toward the chart instead.
   */
  it('aligns "entrada" to the start of the beat column, not centered on it', async () => {
    const w = await viewerWithRoom()
    observers.forEach((cb) => cb([{ contentRect: { width: 390, height: 844 } }]))
    await flushPromises()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()

    const style = getComputedStyle(w.get('[data-met-countin]').element)
    expect(style.alignSelf, 'centered label overhangs the left edge on a phone').toBe('flex-start')
  })

  it('drops the label when the count-in is cancelled, with the rest of the pulse', async () => {
    const w = await viewerWithRoom()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-countin]').exists()).toBe(true)

    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-countin]').exists()).toBe(false)
    expect(w.find('[data-met-count]').exists()).toBe(false)
  })
})

/**
 * The beat column is position:absolute over the existing padX. Growing the
 * page's left padding to 44px while the click runs shoved the chart right and
 * left a dead gutter — the count does not need layout reservation.
 */
describe('beat count overlays the chart margin — no reserved gutter', () => {
  function pagePadding(w: ReturnType<typeof mount>): string {
    return (w.get('.titan-chordpro-page').attributes('style') ?? '').match(/padding:\s*([^;]+)/)?.[1]?.trim() ?? ''
  }

  it('does not force 44px left padding on a phone while the click runs', async () => {
    const w = await viewerAt(390)
    expect(w.find('[data-met-count]').exists()).toBe(true)
    const pad = pagePadding(w)
    // 3-value shorthand (top X bottom) keeps left = right = padX. A trailing
    // 44px is the 4-value form that reserved the dead gutter.
    expect(pad, `page padding while running: ${pad}`).not.toMatch(/\s44px\s*$/)
  })

  it('still shows the beat column on a phone while the click runs', async () => {
    const w = await viewerAt(390)
    expect(w.get('[data-met-count]').text()).toMatch(/1/)
    expect(w.get('[data-met-count]').attributes('style') ?? '').toMatch(/left:\s*2px/)
  })

  it('keeps the same page padding when the click starts and stops on a phone', async () => {
    vi.useRealTimers()
    const w = mount(TitanChordpro, {
      props: { source: CHART, autoHide: false, storage: memoryStore() },
      attachTo: document.body,
    })
    mounted.push(w)
    await flushPromises()
    observers.forEach((cb) => cb([{ contentRect: { width: 390, height: 800 } }]))
    await flushPromises()

    const before = pagePadding(w)
    expect(before).not.toMatch(/\s44px\s*$/)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }))
    await flushPromises()
    expect(w.find('[data-met-count]').exists()).toBe(true)
    expect(pagePadding(w), 'starting the click must not widen the left gutter').toBe(before)

    await w.get('[data-met-count]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-count]').exists()).toBe(false)
    expect(pagePadding(w), 'stopping the click must not change horizontal pad').toBe(before)
  })

  it('does not add a 44px left pad on desktop while the click runs', async () => {
    const w = await viewerAt(900)
    expect(w.find('[data-met-count]').exists()).toBe(true)
    expect(pagePadding(w)).not.toMatch(/\s44px\s*$/)
  })

  it('keeps the count outside chrome so zen cannot take it (phone)', async () => {
    const w = await viewerAt(390)
    expect(w.get('[data-met-count]').element.closest('.titan-chordpro-chrome')).toBeNull()
  })

  it('parks the beat column at 2px on xs phone — overlay, not a wider page', async () => {
    const w = await viewerAt(390)
    const style = w.get('[data-met-count]').attributes('style') ?? ''
    expect(style).toMatch(/left:\s*2px/)
    expect(pagePadding(w)).not.toMatch(/\s44px\s*$/)
  })
})

/**
 * Count-in is a short overlay before the song moves. A badge (opaque fill)
 * keeps "entrada" readable even when it sits on the first letters.
 */
/**
 * The 1–2–3–4 column is numbers. A box on every cell fought the lyric
 * underneath; only the pulse fills. Beat 1 is ink (--downbeat); 2–3–4
 * wear the theme (--chord).
 */
describe('beat numbers are bare; only the pulse fills', () => {
  function transparent(bg: string) {
    return bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)' || bg === 'rgba(0,0,0,0)'
  }

  it('does not fade idle beats with opacity', async () => {
    const w = await viewerAt(390)
    const idle = w.findAll('.titan-chordpro-met-beat').filter((b) => !b.classes().includes('is-now'))
    expect(idle.length).toBeGreaterThan(0)
    const style = getComputedStyle(idle[0]!.element)
    expect(Number.parseFloat(style.opacity)).toBeGreaterThan(0.9)
  })

  it('leaves idle beats as numbers — no fill, no edge', async () => {
    const w = await viewerAt(390)
    const idle = w.findAll('.titan-chordpro-met-beat').filter((b) => !b.classes().includes('is-now'))
    const style = getComputedStyle(idle[0]!.element)
    expect(transparent(style.backgroundColor), `idle still boxed (${style.backgroundColor})`).toBe(true)
    expect(parseFloat(style.borderTopWidth) === 0 || style.borderTopStyle === 'none').toBe(true)
  })

  it('marks exactly one beat as the pulse', async () => {
    const w = await viewerAt(390)
    const now = w.findAll('.titan-chordpro-met-beat').filter((b) => b.classes().includes('is-now'))
    expect(now).toHaveLength(1)
    expect(getComputedStyle(now[0]!.element).fontWeight).toMatch(/700|bold/)
  })

  it('keeps is-one on beat 1 so the downbeat can wear ink', async () => {
    const w = await viewerAt(390)
    const cells = w.findAll('.titan-chordpro-met-beat')
    expect(cells.length).toBeGreaterThan(1)
    expect(cells[0]!.classes()).toContain('is-one')
    for (const cell of cells.slice(1)) {
      expect(cell.classes()).not.toContain('is-one')
    }
  })
})

describe('count-in label is a badge', () => {
  it('paints a badge box around the word — padding, radius, edge', async () => {
    const w = await viewerWithRoom()
    observers.forEach((cb) => cb([{ contentRect: { width: 390, height: 844 } }]))
    await flushPromises()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()

    const style = getComputedStyle(w.get('[data-met-countin]').element)
    expect(parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)).toBeGreaterThan(0)
    expect(parseFloat(style.borderRadius)).toBeGreaterThan(0)
    expect(style.borderTopStyle, 'naked text has no edge').toBe('solid')
    expect(parseFloat(style.borderTopWidth)).toBeGreaterThan(0)
  })
})

describe('metronome sheet beat dots match the column', () => {
  const src = readFileSync(join(process.cwd(), 'src/vue/sheets/MetronomeSheet.vue'), 'utf8')

  it('paints beat 1 with downbeat, 2–4 with chord', () => {
    expect(src).toMatch(/liveFill = accent \? 'var\(--downbeat\)' : 'var\(--chord\)'/)
    expect(src).toMatch(/liveInk = accent \? 'var\(--downbeat\)' : 'var\(--chord\)'/)
    expect(src).not.toMatch(/liveFill = accent \? 'var\(--chord\)' : 'var\(--beat-rest\)'/)
  })

  it('tells the musician the title strip marks tempo and contratempo', () => {
    expect(src).toMatch(/Acende no tempo e apaga no contratempo/)
  })
})

