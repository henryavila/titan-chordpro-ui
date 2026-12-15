import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import ScorePlayerBar from '../../src/vue/chart/ScorePlayerBar.vue'
import ChartScoreMenu from '../../src/vue/chart/body/ChartScoreMenu.vue'
import type { ScoreHost } from '../../src/vue/chart/body/score-host'
import {
  resetScorePlaybackSession,
  scorePlaybackUnsupported,
} from '../../src/vue/use/useScorePlayback'

type StateCb = (state: 'playing' | 'paused') => void
type PositionCb = (position: { ms: number; tick: number }) => void

type FakePlayer = {
  ready: Promise<void>
  play: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
  previewBeat: ReturnType<typeof vi.fn>
  seekBeat: ReturnType<typeof vi.fn>
  setSpeed: ReturnType<typeof vi.fn>
  setLoop: ReturnType<typeof vi.fn>
  setCountIn: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
  emitState: (state: 'playing' | 'paused') => void
  emitPosition: (ms: number, tick: number) => void
}

const session = vi.hoisted(() => ({
  players: [] as FakePlayer[],
  created: [] as unknown[],
  availableCalls: 0,
  available: true,
  manualReady: false,
  readyResolvers: [] as Array<() => void>,
}))

vi.mock('../../src/vue/chart/score-player', () => ({
  scorePlayerAvailable: vi.fn(async () => {
    session.availableCalls++
    return session.available
  }),
  createScorePlayer: vi.fn((options: unknown) => {
    session.created.push(options)
    const stateCbs: StateCb[] = []
    const positionCbs: PositionCb[] = []
    const player: FakePlayer = {
      ready: session.manualReady
        ? new Promise<void>((resolve) => {
            session.readyResolvers.push(resolve)
          })
        : Promise.resolve(),
      play: vi.fn(() => true),
      pause: vi.fn(),
      stop: vi.fn(),
      previewBeat: vi.fn(() => true),
      seekBeat: vi.fn(() => true),
      setSpeed: vi.fn(),
      setLoop: vi.fn(),
      setCountIn: vi.fn(),
      destroy: vi.fn(),
      emitState: (state) => {
        for (const cb of stateCbs) cb(state)
      },
      emitPosition: (ms, tick) => {
        for (const cb of positionCbs) cb({ ms, tick })
      },
    }
    void player
    const withSubs = {
      ...player,
      onState: vi.fn((cb: StateCb) => {
        stateCbs.push(cb)
        return () => {}
      }),
      onPosition: vi.fn((cb: PositionCb) => {
        positionCbs.push(cb)
        return () => {}
      }),
      onBeat: vi.fn(() => () => {}),
    }
    session.players.push(withSubs as unknown as FakePlayer)
    return withSubs
  }),
}))

vi.mock('../../src/vue/chart/notation-loader', () => ({
  loadNotation: vi.fn(async () => ({ tracks: [] })),
  loadAlphaTex: vi.fn(async () => ({ tracks: [] })),
  hasTab: vi.fn(() => true),
  excerptTrack: vi.fn(() => ({})),
  playOrder: vi.fn(async () => []),
  scoreHasRecording: vi.fn(() => false),
}))
vi.mock('../../src/vue/chart/notation-renderer', () => ({
  drawNotation: vi.fn(async () => []),
}))
vi.mock('../../src/vue/chart/score-timing', () => ({
  timingFromScore: vi.fn(() => ({ text: '', barCount: 8, seconds: [], plays: [], moments: [], start: 46 })),
  systemSeconds: vi.fn(() => 0),
  systemPlays: vi.fn(() => 0),
  barAt: vi.fn(() => -1),
  scoreRailAt: vi.fn(() => ({ bar: -1, beat: 0, beats: 4, index: 0 })),
}))

import { createScorePlayer, scorePlayerAvailable } from '../../src/vue/chart/score-player'
import { loadNotation } from '../../src/vue/chart/notation-loader'
import { drawNotation } from '../../src/vue/chart/notation-renderer'
import TitanChordpro from '../../src/vue/TitanChordpro.vue'

const TEXT = writeScoreReference({
  src: 'https://files.test/full-song.gp',
  track: 5,
  start: 46,
  end: 53,
  name: 'Solo do refrão',
})
const TEXT2 = writeScoreReference({
  src: 'https://files.test/full-song.gp',
  track: 5,
  start: 1,
  end: 4,
  name: 'Outro solo',
})

function stubEnv() {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/octet-stream' },
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    }),
  )
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 800
    },
  })
}

const mounted: ReturnType<typeof mount>[] = []

function mountCard(props: Record<string, unknown> = {}) {
  const wrapper = mount(ExternalScore, {
    props: { text: TEXT, blockGap: '0', ...props },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

function mountApp(props: Record<string, unknown> = {}) {
  const wrapper = mount(TitanChordpro, {
    props: { source: `{title: Teste}\n\n${TEXT}\n`, autoHide: false, ...props },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

async function openMenu(wrapper: ReturnType<typeof mount>) {
  await flushPromises()
  await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
  await flushPromises()
}

function sheetListenItem(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[data-listen]')
}

function toolbar(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[role="toolbar"][aria-label="Ouvir o solo"]')
}

function tap(el: HTMLElement | null): void {
  el!.click()
}

describe('Ouvir bar on the solo card', () => {
  beforeEach(() => {
    stubEnv()
    resetScorePlaybackSession()
    session.players.length = 0
    session.created.length = 0
    session.availableCalls = 0
    session.available = true
    session.manualReady = false
    session.readyResolvers.length = 0
  })

  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount())
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.clientWidth
  })

  it('offers Ouvir in view mode only', async () => {
    const view = mountCard()
    await openMenu(view)
    expect(sheetListenItem()).not.toBeNull()

    // lockScore (whole-song reading) offers Ouvir too — see score-song-listen.test.ts.
    for (const props of [{ preview: true }, { canEdit: true }, { canListen: false }]) {
      document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
      const hidden = mountCard(props)
      await flushPromises()
      if (!props.preview) await openMenu(hidden)
      else await flushPromises()
      expect(sheetListenItem(), JSON.stringify(props)).toBeNull()
    }
    expect(toolbar()).toBeNull()
  })

  it('opens the bar without probing audio; the first ▶ loads and plays', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    expect(toolbar()).not.toBeNull()
    expect(session.availableCalls).toBe(0)
    expect(createScorePlayer).not.toHaveBeenCalled()

    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    expect(session.availableCalls).toBe(1)
    expect(createScorePlayer).toHaveBeenCalledTimes(1)
    expect(session.created[0]).toMatchObject({ track: 5, start: 46, end: 53, transpose: 0 })
    const player = session.players[0]!
    expect(player.play).toHaveBeenCalledTimes(1)

    player.emitState('playing')
    await nextTick()
    // The playing state alone is not real playback: the bar stays busy.
    expect(toolbar()!.querySelector<HTMLElement>('button[aria-label="Carregando som…"]')).not.toBeNull()
    player.emitPosition(120, 172801)
    await nextTick()
    // A lone tick can precede a worklet stall: still busy after the first.
    expect(toolbar()!.querySelector<HTMLElement>('button[aria-label="Carregando som…"]')).not.toBeNull()
    player.emitPosition(150, 172805)
    await nextTick()
    expect(toolbar()!.querySelector<HTMLElement>('button[aria-label="Pausar"]')).not.toBeNull()

    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Pausar"]')!)
    await flushPromises()
    expect(player.pause).toHaveBeenCalledTimes(1)
  })

  it('holds ▶ busy until the playing state and advancing time both arrive', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    const busy = () => toolbar()!.querySelector<HTMLElement>('button[aria-label="Carregando som…"]')
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    const player = session.players[0]!
    expect(busy()).not.toBeNull()

    // The playing state alone is not real playback (the worklet may still
    // be warming up with silence): the bar stays busy.
    player.emitState('playing')
    await nextTick()
    expect(busy()).not.toBeNull()
    expect(toolbar()!.dataset.listenState).toBe('loading')

    // A lone position tick can precede a stall: still busy after the first.
    player.emitPosition(120, 172801)
    await nextTick()
    expect(busy()).not.toBeNull()

    // The second advancing event confirms real playback: ❚❚ appears.
    player.emitPosition(150, 172805)
    await nextTick()
    expect(toolbar()!.querySelector<HTMLElement>('button[aria-label="Pausar"]')).not.toBeNull()
    expect(toolbar()!.dataset.listenState).toBe('playing')

    // Resume the other way round: time advances before the state arrives.
    player.emitState('paused')
    await nextTick()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    expect(busy()).not.toBeNull()
    player.emitPosition(200, 172900)
    await nextTick()
    expect(busy()).not.toBeNull()
    player.emitPosition(230, 172905)
    await nextTick()
    expect(busy()).not.toBeNull()
    player.emitState('playing')
    await nextTick()
    expect(toolbar()!.querySelector<HTMLElement>('button[aria-label="Pausar"]')).not.toBeNull()
    expect(busy()).toBeNull()
  })

  it('drives speed, loop and count-in without pausing playback', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    player.emitState('playing')
    player.emitPosition(120, 172801)
    player.emitPosition(150, 172805)
    await nextTick()

    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Velocidade 50%"]')!)
    expect(player.setSpeed).toHaveBeenCalledWith(0.5)
    expect(player.pause).not.toHaveBeenCalled()

    const repeat = toolbar()!.querySelector<HTMLElement>('button[aria-label="Repetir"]')!
    tap(repeat)
    await nextTick()
    expect(player.setLoop).toHaveBeenCalledWith(true)
    expect(repeat.getAttribute('aria-pressed')).toBe('true')

    const countIn = toolbar()!.querySelector<HTMLElement>('button[aria-label="Contagem"]')!
    tap(countIn)
    await nextTick()
    expect(player.setCountIn).toHaveBeenCalledWith(true)
    expect(countIn.getAttribute('aria-pressed')).toBe('true')
  })

  it('✕ stops, destroys and removes the bar; unmount destroys', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!

    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Fechar"]')!)
    await nextTick()
    expect(player.stop).toHaveBeenCalled()
    expect(player.destroy).toHaveBeenCalled()
    expect(toolbar()).toBeNull()

    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const second = session.players[1]!
    wrapper.unmount()
    expect(second.destroy).toHaveBeenCalled()
  })

  it('pauses the first card when a second card plays', async () => {
    const first = mountCard()
    await openMenu(first)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const playerA = session.players[0]!
    playerA.emitState('playing')
    playerA.emitPosition(120, 172801)
    playerA.emitPosition(150, 172805)
    await nextTick()

    const second = mountCard()
    await openMenu(second)
    tap(sheetListenItem()!)
    await flushPromises()
    const bars = document.body.querySelectorAll<HTMLElement>('[role="toolbar"][aria-label="Ouvir o solo"]')
    expect(bars).toHaveLength(2)
    tap(bars[1]!.querySelector<HTMLElement>('button[aria-label="Tocar"]'))
    await flushPromises()
    expect(playerA.pause).toHaveBeenCalledTimes(1)
    expect(session.players[1]!.play).toHaveBeenCalledTimes(1)
  })

  it('hides Ouvir everywhere after the device fails to start audio', async () => {
    session.available = false
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    expect(toolbar()!.textContent).toContain('Não foi possível tocar o som neste aparelho.')
    expect(scorePlayerAvailable).toHaveBeenCalled()
    expect(scorePlaybackUnsupported.value).toBe(true)

    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
    const other = mountCard()
    await openMenu(other)
    expect(sheetListenItem()).toBeNull()
  })

  it('recreates a stopped player with the new transpose', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    expect(createScorePlayer).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ transpose: 2 })
    await flushPromises()
    await nextTick()
    expect(player.destroy).toHaveBeenCalled()
    expect(createScorePlayer).toHaveBeenCalledTimes(2)
    expect(session.created[1]).toMatchObject({ transpose: 2 })
    expect(session.players[1]!.play).not.toHaveBeenCalled()
    expect(toolbar()).not.toBeNull()
  })

  it('survives a transpose while the first player is still loading', async () => {
    session.manualReady = true
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    expect(session.players).toHaveLength(1)

    await wrapper.setProps({ transpose: 2 })
    await flushPromises()
    expect(session.players).toHaveLength(2)
    expect(session.created[1]).toMatchObject({ transpose: 2 })

    // The stale first attempt resolves after its replacement exists.
    session.readyResolvers[0]!()
    await flushPromises()
    await nextTick()
    expect(session.players[1]!.destroy).not.toHaveBeenCalled()
    expect(scorePlaybackUnsupported.value).toBe(false)
    expect(toolbar()).not.toBeNull()

    session.readyResolvers[1]!()
    await flushPromises()
    await nextTick()
    // Recreated stopped: the next ▶ plays the new key on the live player.
    expect(session.players[1]!.play).not.toHaveBeenCalled()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    expect(session.players[1]!.play).toHaveBeenCalledTimes(1)
  })

  it('hides Ouvir while the excerpt loads, then shows it once ready', async () => {
    let resolveLoad!: (score: unknown) => void
    const gate = new Promise<unknown>((resolve) => {
      resolveLoad = resolve
    })
    ;(loadNotation as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(() => gate)
    const wrapper = mountCard()
    await nextTick()
    await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(sheetListenItem()).toBeNull()

    resolveLoad({ tracks: [] })
    await flushPromises()
    await nextTick()
    expect(sheetListenItem()).not.toBeNull()
  })

  it('hides Ouvir after the excerpt fails to load', async () => {
    ;(loadNotation as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountCard()
    await flushPromises()
    await nextTick()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(sheetListenItem()).toBeNull()
  })

  it('closes the bar when the excerpt fails to load', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    expect(toolbar()).not.toBeNull()

    ;(loadNotation as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('boom'))
    await wrapper.setProps({ text: TEXT2 })
    await flushPromises()
    await nextTick()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(toolbar()).toBeNull()
  })

  it('holds ▶ busy across a reference change, then plays the fresh excerpt', async () => {
    const wrapper = mountCard()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    expect(session.players).toHaveLength(1)

    let resolveSecond!: (score: unknown) => void
    const gate = new Promise<unknown>((resolve) => {
      resolveSecond = resolve
    })
    ;(loadNotation as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(() => gate)
    await wrapper.setProps({ text: TEXT2 })
    await flushPromises()
    await nextTick()
    expect(session.players[0]!.destroy).toHaveBeenCalled()
    const busy = toolbar()!.querySelector<HTMLButtonElement>('button[aria-label="Carregando som…"]')
    expect(busy).not.toBeNull()
    expect(busy!.disabled).toBe(true)

    resolveSecond({ tracks: [] })
    await flushPromises()
    await nextTick()
    expect(session.players).toHaveLength(2)
    expect(session.created[1]).toMatchObject({ track: 5, start: 1, end: 4 })
    expect(session.players[1]!.play).toHaveBeenCalledTimes(1)
  })

  it('host switch: capabilities.player hides Ouvir, otherwise it shows once loaded', async () => {
    const off = mountApp({ capabilities: { player: false } })
    await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
    await flushPromises()
    await off.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(sheetListenItem()).toBeNull()
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())

    vi.mocked(drawNotation).mockClear()
    const on = mountApp()
    await vi.waitFor(() => expect(drawNotation).toHaveBeenCalled())
    await flushPromises()
    await on.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(sheetListenItem()).not.toBeNull()
  })

  it('forwards Ouvir from the folded card menu through the host', async () => {
    const openListen = vi.fn()
    const host: ScoreHost = {
      view: 'tab',
      tabAvailable: true,
      zoom: 0,
      zoomLabel: '110%',
      downloading: false,
      fileBytes: null,
      fileType: '',
      rhythm: 'default',
      setRhythm: () => {},
      noteNamesOn: false,
      setNoteNames: () => {},
      download: () => {},
      display: { combined: false, songBook: false, slash: false, chordDiagrams: false },
      setDisplay: () => {},
      tracks: [],
      referenceTrack: 1,
      extraTracks: [],
      toggleExtraTrack: () => {},
      singleLine: false,
      setSingleLine: () => {},
      fileBreak: false,
      setFileBreak: () => {},
      canListen: true,
      openListen,
    }
    const wrapper = mount(ChartScoreMenu, {
      props: { label: 'Solo', host, text: TEXT },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(sheetListenItem()).not.toBeNull()
    tap(sheetListenItem()!)
    expect(openListen).toHaveBeenCalledTimes(1)
  })

  it('F04: announces Compasso N per bar via aria-live', async () => {
    const bar = mount(ScorePlayerBar, {
      props: {
        loading: false,
        playing: false,
        failed: false,
        speed: 1,
        loop: false,
        countIn: false,
        state: 'paused',
        bar: 46,
        setBarEl: () => {},
      },
    })
    mounted.push(bar)
    const live = bar.find('.titan-chordpro-live')
    expect(live.exists()).toBe(true)
    expect(live.attributes('aria-live')).toBe('polite')
    expect(live.text()).toBe('Compasso 46')
    await bar.setProps({ bar: 47 })
    expect(bar.find('.titan-chordpro-live').text()).toBe('Compasso 47')
    await bar.setProps({ bar: 48 })
    expect(bar.find('.titan-chordpro-live').text()).toBe('Compasso 48')
  })
})
