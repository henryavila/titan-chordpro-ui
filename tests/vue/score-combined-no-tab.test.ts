import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import { drawNotation } from '../../src/vue/chart/notation-renderer'
import { hasTab } from '../../src/vue/chart/notation-loader'

vi.mock('../../src/vue/chart/notation-loader', () => ({
  loadNotation: vi.fn(async () => ({})),
  hasTab: vi.fn(() => false),
  excerptTrack: vi.fn(() => ({})),
  scoreHasRecording: vi.fn(() => false),
  playOrder: vi.fn(async () => []),
}))
vi.mock('../../src/vue/chart/notation-renderer', () => ({
  drawNotation: vi.fn(async () => []),
}))
vi.mock('../../src/vue/chart/score-timing', () => ({
  timingFromScore: vi.fn(() => ({ text: '', barCount: 0, seconds: [], plays: [], moments: [], start: 1 })),
  systemSeconds: vi.fn(() => 0),
  systemPlays: vi.fn(() => 0),
  barAt: vi.fn(() => -1),
  scoreRailAt: vi.fn(() => ({ bar: -1, beat: 0, beats: 4, index: 0 })),
}))

const text = writeScoreReference({ src: 'https://files.test/piano.musicxml', track: 1, start: 1, end: 2, name: 'Solo' })

function stubEnv() {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    headers: { get: () => 'application/vnd.recordare.musicxml+xml' },
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  }))
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 800 } })
}

function sheetButton(name: string): HTMLButtonElement {
  const buttons = [...document.body.querySelectorAll<HTMLButtonElement>('.titan-chordpro-score-sheet button')]
  const found = buttons.find(b => b.textContent?.trim() === name)
  if (!found) throw new Error(`button ${name} not found`)
  return found
}

describe('combined display without TAB in the file', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach(el => el.remove())
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.clientWidth
  })

  it('ignores the stored combined preference: transpose applies and no original-key warning', async () => {
    localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ scoreCombined: true, noteNames: true }))
    stubEnv()
    const wrapper = mount(ExternalScore, {
      props: { text, blockGap: '0', transpose: 2 },
      attachTo: document.body,
    })
    try {
      await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
      await flushPromises()
      expect(hasTab).toHaveBeenCalled()
      const options = vi.mocked(drawNotation).mock.calls.at(-1)![2] as { combined?: boolean; transpose?: number; mode?: string }
      // The stored preference stays on, but the drawing must behave as if it were off.
      expect(options.transpose).toBe(2)
      expect(options.combined).toBe(false)
      expect(options.mode).toBe('score')
      expect(wrapper.text()).not.toContain('TAB no tom original')
      expect(wrapper.text()).toContain('Este arquivo não traz posições nas cordas')
      // The stored preference itself stays as the reader set it.
      expect(JSON.parse(localStorage.getItem('titan-chordpro:user-preferences')!)).toMatchObject({ scoreCombined: true })
      // The TAB/Partitura switch stays usable: Partitura enabled, TAB disabled for lack of TAB.
      await wrapper.get('button[aria-label="Opções de Solo"]').trigger('click')
      await flushPromises()
      expect(sheetButton('TAB').disabled).toBe(true)
      expect(sheetButton('Partitura').disabled).toBe(false)
    } finally { wrapper.unmount() }
  })

  it('draws the same options as with the preference off', async () => {
    stubEnv()
    const seen: Array<{ combined?: boolean; transpose?: number }> = []
    for (const prefs of [{ scoreCombined: true }, {}]) {
      vi.mocked(drawNotation).mockClear()
      localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify(prefs))
      const wrapper = mount(ExternalScore, {
        props: { text, blockGap: '0', transpose: 2 },
        attachTo: document.body,
      })
      try {
        await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
        await flushPromises()
        seen.push(vi.mocked(drawNotation).mock.calls.at(-1)![2] as { combined?: boolean; transpose?: number })
      } finally { wrapper.unmount() }
    }
    expect(seen).toHaveLength(2)
    expect(seen[0]).toMatchObject({ combined: false, transpose: 2 })
    expect(seen[1]).toMatchObject({ combined: false, transpose: 2 })
  })
})
