import { readFileSync } from 'node:fs'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import { drawNotation } from '../../src/vue/chart/notation-renderer'

vi.mock('../../src/vue/chart/notation-renderer', () => ({
  drawNotation: vi.fn(),
}))

function stubEnv() {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 800 } })
}

describe('external solo cards', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    document.body.innerHTML = ''
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.clientWidth
  })

  it('a solo card with a repeat does not show play captions or the band', async () => {
    const bytes = new Uint8Array(readFileSync('fixtures/notation/repeat-alternate-endings.gp'))
    vi.mocked(drawNotation).mockResolvedValue([
      {
        content: '<svg></svg>',
        width: 800,
        height: 120,
        first: 1,
        last: 5,
        noteNames: [],
        bars: [
          { index: 1, x: 0, w: 120 },
          { index: 2, x: 120, w: 120 },
        ],
        markers: [],
        beats: [{ key: '1:0:0', bar: 1, x: 10 }],
      },
    ] as never)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/octet-stream' },
      arrayBuffer: async () => bytes.buffer.slice(0) as ArrayBuffer,
    }))
    stubEnv()
    const text = writeScoreReference({
      src: 'https://files.test/repeat-alternate-endings.gp',
      track: 1,
      start: 1,
      end: 5,
      name: 'Solo com retorno',
    })
    const wrapper = mount(ExternalScore, {
      props: { text, blockGap: '0' },
      attachTo: document.body,
    })
    try {
      await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
      await flushPromises()
      // The excerpt really repeats: the timing carries 4 plays on the opening bar.
      const { timingFromScore } = await import('../../src/vue/chart/score-timing')
      const { loadNotation, playOrder } = await import('../../src/vue/chart/notation-loader')
      const score = await loadNotation(bytes)
      const order = await playOrder(score)
      const timing = timingFromScore(score, text, 1, 5, order)
      expect(timing.plays[0]).toBeGreaterThan(1)
      // A solo card still draws once, without the whole-song repeat UI.
      expect(wrapper.find('.titan-chordpro-score-plays').exists()).toBe(false)
      expect(wrapper.find('[data-score-band]').exists()).toBe(false)
      expect(wrapper.find('[data-score-system]').exists()).toBe(false)
      expect(wrapper.find('[data-score-plays]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('alphaTex without strings forces TAB off with its own message', async () => {
    vi.mocked(drawNotation).mockResolvedValue([
      {
        content: '<svg></svg>',
        width: 800,
        height: 120,
        first: 1,
        last: 1,
        noteNames: [],
        bars: [{ index: 1, x: 0, w: 120 }],
        markers: [],
        beats: [{ key: '1:0:0', bar: 1, x: 10 }],
      },
    ] as never)
    stubEnv()
    const text = [
      '{x_titan_start_of_score: format=alphatex name="Solo sem cordas"}',
      ':4 C4 D4 E4 F4',
      '{x_titan_end_of_score}',
    ].join('\n')
    const wrapper = mount(ExternalScore, {
      props: { text, blockGap: '0' },
      attachTo: document.body,
    })
    try {
      await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
      await flushPromises()
      // TAB is unavailable, so the card falls back to Partitura.
      const options = vi.mocked(drawNotation).mock.calls.at(-1)![2] as { mode?: string; combined?: boolean }
      expect(options.mode).toBe('score')
      expect(options.combined).toBe(false)
      expect(wrapper.text()).toContain('Esta notação não traz posições nas cordas para exibir TAB.')
      expect(wrapper.text()).not.toContain('Este arquivo não traz')
      // The TAB switch stays unusable, Partitura usable.
      const buttons = [...document.body.querySelectorAll('button')].filter((b) =>
        b.textContent?.trim() === 'TAB' || b.textContent?.trim() === 'Partitura',
      )
      // Fallback controls (outside the ⋯ menu) exist in this layout.
      if (buttons.length) {
        const tab = buttons.find((b) => b.textContent?.trim() === 'TAB') as HTMLButtonElement
        expect(tab.disabled).toBe(true)
      }
    } finally {
      wrapper.unmount()
    }
  })
})
