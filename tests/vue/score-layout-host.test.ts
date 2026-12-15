import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import { drawNotation } from '../../src/vue/chart/notation-renderer'

vi.mock('../../src/vue/chart/notation-loader', () => ({
  loadNotation: vi.fn(async () => ({})),
  hasTab: vi.fn(() => true),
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

function stubEnv() {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    headers: { get: () => 'application/octet-stream' },
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  }))
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 800 } })
}

describe('excerpt layout host', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.clientWidth
  })

  it('toggles extra tracks, mutual-excludes the layouts and follows the reference track', async () => {
    stubEnv()
    const text = writeScoreReference({ src: 'https://files.test/full-song.gp', track: 5, start: 46, end: 53, name: 'Solo' })
    const wrapper = mount(ExternalScore, { props: { text, blockGap: '0' }, attachTo: document.body })
    try {
      await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
      await flushPromises()
      const host = wrapper.vm as unknown as {
        referenceTrack: number
        extraTracks: number[]
        toggleExtraTrack: (index: number) => void
        setSingleLine: (value: boolean) => void
        setFileBreak: (value: boolean) => void
      }
      expect(host.referenceTrack).toBe(5)
      host.toggleExtraTrack(5)
      expect(host.extraTracks).toEqual([])
      expect(wrapper.emitted('layoutChange')).toBeUndefined()
      host.toggleExtraTrack(6)
      expect(host.extraTracks).toEqual([6])
      expect(wrapper.emitted('layoutChange')).toContainEqual([{ extraTracks: [6] }])
      host.setSingleLine(true)
      expect(wrapper.emitted('layoutChange')).toContainEqual([{ singleLine: true, fileBreak: false }])
      host.setFileBreak(true)
      expect(wrapper.emitted('layoutChange')).toContainEqual([{ singleLine: false, fileBreak: true }])
      // A new excerpt drops extras pointing at its own reference track.
      await wrapper.setProps({ text: writeScoreReference({ src: 'https://files.test/full-song.gp', track: 6, start: 1, name: 'Outro' }) })
      await flushPromises()
      expect(host.referenceTrack).toBe(6)
      expect(host.extraTracks).toEqual([])
    } finally { wrapper.unmount() }
  })
})
