import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { useScorePlayback } from '../../src/vue/use/useScorePlayback'

const session = vi.hoisted(() => ({
  availableCalls: 0,
  availableGates: [] as Array<(ok: boolean) => void>,
  players: [] as Array<{
    ready: Promise<void>
    play: ReturnType<typeof vi.fn>
    pause: ReturnType<typeof vi.fn>
    destroy: ReturnType<typeof vi.fn>
  }>,
  created: [] as unknown[],
}))

vi.mock('../../src/vue/chart/score-player', () => ({
  scorePlayerAvailable: vi.fn(() => {
    session.availableCalls++
    return new Promise<boolean>((resolve) => {
      session.availableGates.push(resolve)
    })
  }),
  createScorePlayer: vi.fn((options: unknown) => {
    session.created.push(options)
    const player = {
      ready: Promise.resolve(),
      tickCache: null,
      playbackRange: null,
      playbackSpeed: 1,
      isLooping: false,
      play: vi.fn(() => true),
      pause: vi.fn(),
      stop: vi.fn(),
      setSpeed: vi.fn(),
      setLoop: vi.fn(),
      setCountIn: vi.fn(),
      previewBeat: vi.fn(() => true),
      seekBeat: vi.fn(() => true),
      onState: vi.fn(() => () => {}),
      onPosition: vi.fn(() => () => {}),
      onBeat: vi.fn(() => () => {}),
      destroy: vi.fn(),
    }
    session.players.push(player as unknown as (typeof session.players)[number])
    return player
  }),
}))

const scoreRef = ref<any>({ tracks: [] })

const Host = defineComponent({
  setup() {
    const playback = useScorePlayback({
      getScore: () => scoreRef.value,
      getTrack: () => 1,
      getStart: () => 1,
      getEnd: () => undefined,
      getTranspose: () => 0,
    })
    return { playback }
  },
  render() {
    return h('div')
  },
})

describe('score playback reload race', () => {
  beforeEach(() => {
    scoreRef.value = { tracks: [] }
    session.availableCalls = 0
    session.availableGates.length = 0
    session.players.length = 0
    session.created.length = 0
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('an excerpt reload during the first ▶ load autoplays the fresh excerpt', async () => {
    const wrapper = mount(Host, { attachTo: document.body })
    try {
      const playback = (wrapper.vm as unknown as { playback: ReturnType<typeof useScorePlayback> }).playback
      playback.open()
      expect(playback.barOpen.value).toBe(true)

      // First ▶ starts creating its player (probe pending, no player yet).
      const first = playback.togglePlay()
      await flushPromises()
      expect(session.availableCalls).toBe(1)
      expect(playback.loading.value).toBe(true)
      expect(session.players).toHaveLength(0)

      // The excerpt reloads while that first creation is still in flight.
      playback.excerptReloading()
      // The new excerpt holds ▶ busy until it is ready.
      expect(playback.loading.value).toBe(true)

      // The stale first attempt must not claim the slot.
      session.availableGates[0]!(true)
      await first
      await flushPromises()
      expect(session.players).toHaveLength(0)

      // The fresh excerpt lands: it must play instead of staying busy forever.
      playback.excerptReady()
      await flushPromises()
      expect(session.availableCalls).toBe(2)
      session.availableGates[1]!(true)
      await flushPromises()
      await flushPromises()
      expect(session.players).toHaveLength(1)
      expect(session.players[0]!.play).toHaveBeenCalledTimes(1)
      expect(playback.loading.value).toBe(false)
      expect(playback.barOpen.value).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })

  it('❚❚ during the first ▶ load cancels the pending autoplay', async () => {
    const wrapper = mount(Host, { attachTo: document.body })
    try {
      const playback = (wrapper.vm as unknown as { playback: ReturnType<typeof useScorePlayback> }).playback
      playback.open()

      const first = playback.togglePlay()
      await flushPromises()
      expect(session.availableCalls).toBe(1)
      expect(playback.loading.value).toBe(true)

      // The musician hits ❚❚ (same intent as the bar's Pausar button) while
      // the engine is still loading: the pending resume must die here.
      playback.pause()

      session.availableGates[0]!(true)
      await first
      await flushPromises()
      await flushPromises()
      expect(session.players).toHaveLength(1)
      expect(session.players[0]!.play).not.toHaveBeenCalled()
      expect(playback.loading.value).toBe(false)
      expect(playback.playing.value).toBe(false)
      expect(playback.barOpen.value).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })

  it('❚❚ during an excerpt reload cancels the reload resume', async () => {
    const wrapper = mount(Host, { attachTo: document.body })
    try {
      const playback = (wrapper.vm as unknown as { playback: ReturnType<typeof useScorePlayback> }).playback
      playback.open()

      const first = playback.togglePlay()
      await flushPromises()
      session.availableGates[0]!(true)
      await first
      await flushPromises()
      await flushPromises()
      expect(session.players).toHaveLength(1)
      expect(session.players[0]!.play).toHaveBeenCalledTimes(1)

      // The card reloads the excerpt while it sounds: ▶ holds busy, armed.
      playback.excerptReloading()
      expect(playback.loading.value).toBe(true)

      // ❚❚ before the fresh score lands: the reload must stay paused.
      playback.pause()
      playback.excerptReady()
      await flushPromises()
      await flushPromises()
      expect(session.players).toHaveLength(1)
      expect(session.availableCalls).toBe(1)
      expect(playback.loading.value).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('a hidden tab pauses the engine (visibilitychange to hidden)', async () => {
    const wrapper = mount(Host, { attachTo: document.body })
    const prior = Object.getOwnPropertyDescriptor(document, 'hidden')
    try {
      const playback = (wrapper.vm as unknown as { playback: ReturnType<typeof useScorePlayback> }).playback
      playback.open()

      const first = playback.togglePlay()
      await flushPromises()
      session.availableGates[0]!(true)
      await first
      await flushPromises()
      await flushPromises()
      expect(session.players).toHaveLength(1)
      const player = session.players[0]!
      expect(player.play).toHaveBeenCalledTimes(1)
      expect(player.pause).not.toHaveBeenCalled()

      // Hiding the tab pauses: removing the document listener leaves the
      // engine sounding and this assertion fails.
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(player.pause).toHaveBeenCalledTimes(1)

      // Back in the foreground: nothing new to pause.
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(player.pause).toHaveBeenCalledTimes(1)
    } finally {
      if (prior) Object.defineProperty(document, 'hidden', prior)
      else delete (document as unknown as Record<string, unknown>).hidden
      wrapper.unmount()
    }
  })

  it('becoming visible never cancels the pending ▶ confirmation', async () => {
    const wrapper = mount(Host, { attachTo: document.body })
    const prior = Object.getOwnPropertyDescriptor(document, 'hidden')
    try {
      const playback = (wrapper.vm as unknown as { playback: ReturnType<typeof useScorePlayback> }).playback
      playback.open()

      const first = playback.togglePlay()
      await flushPromises()
      session.availableGates[0]!(true)
      await first
      await flushPromises()
      await flushPromises()
      expect(session.players).toHaveLength(1)
      const player = session.players[0]!
      expect(player.play).toHaveBeenCalledTimes(1)
      // Busy-until-audible: the bar holds Carregando som… while the engine warms up.
      expect(playback.starting.value).toBe(true)

      // Becoming visible is a no-op: an unconditional cancel here clears the
      // in-flight ▶ and the bar stays paused while the engine sounds.
      Object.defineProperty(document, 'hidden', { configurable: true, value: false })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(player.pause).not.toHaveBeenCalled()
      expect(playback.starting.value).toBe(true)
      expect(playback.state.value).toBe('loading')

      // Only going hidden pauses and drops the pending confirmation.
      Object.defineProperty(document, 'hidden', { configurable: true, value: true })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(player.pause).toHaveBeenCalledTimes(1)
      expect(playback.starting.value).toBe(false)
      expect(playback.state.value).toBe('paused')
    } finally {
      if (prior) Object.defineProperty(document, 'hidden', prior)
      else delete (document as unknown as Record<string, unknown>).hidden
      wrapper.unmount()
    }
  })
})
