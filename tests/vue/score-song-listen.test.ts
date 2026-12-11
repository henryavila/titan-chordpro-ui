import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import ScorePlayerBar from '../../src/vue/chart/ScorePlayerBar.vue'
import ChartSongStaffHead from '../../src/vue/chart/body/ChartSongStaffHead.vue'
import TitanChordpro from '../../src/vue/TitanChordpro.vue'
import { songListenPlaying } from '../../src/vue/use/useScoreReading'
import {
  resetScorePlaybackSession,
  scorePlaybackUnsupported,
} from '../../src/vue/use/useScorePlayback'

type StateCb = (state: 'playing' | 'paused') => void
type PositionCb = (position: { ms: number; tick: number }) => void
type BeatCb = (beat: unknown) => void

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
  setTrackMute: ReturnType<typeof vi.fn>
  setTrackSolo: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
  emitState: (state: 'playing' | 'paused') => void
  emitPosition: (ms: number, tick: number) => void
  fireBeat: (beat: unknown) => void
}

const session = vi.hoisted(() => ({
  players: [] as FakePlayer[],
  created: [] as unknown[],
  availableCalls: 0,
  available: true,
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
    const beatCbs: BeatCb[] = []
    const player: FakePlayer = {
      ready: Promise.resolve(),
      play: vi.fn(() => true),
      pause: vi.fn(),
      stop: vi.fn(),
      previewBeat: vi.fn(() => true),
      seekBeat: vi.fn(() => true),
      setSpeed: vi.fn(),
      setLoop: vi.fn(),
      setCountIn: vi.fn(),
      setTrackMute: vi.fn(),
      setTrackSolo: vi.fn(),
      destroy: vi.fn(),
      emitState: (state) => {
        for (const cb of stateCbs) cb(state)
      },
      emitPosition: (ms, tick) => {
        for (const cb of positionCbs) cb({ ms, tick })
      },
      fireBeat: (beat) => {
        for (const cb of beatCbs) cb(beat)
      },
    }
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
      onBeat: vi.fn((cb: BeatCb) => {
        beatCbs.push(cb)
        return () => {}
      }),
    }
    session.players.push(withSubs as unknown as FakePlayer)
    return withSubs
  }),
}))

const TRACK_NAMES = ['Cliques', 'Bateria', 'Baixo', 'Teclado', 'Guitarra', 'Voz']

vi.mock('../../src/vue/chart/notation-loader', () => ({
  loadNotation: vi.fn(async () => ({
    tracks: TRACK_NAMES.map((name) => ({ name, staves: [] })),
    masterBars: [],
  })),
  loadAlphaTex: vi.fn(async () => ({ tracks: [] })),
  hasTab: vi.fn(() => true),
  excerptTrack: vi.fn(() => ({})),
  scoreHasRecording: vi.fn(() => false),
  playOrder: vi.fn(async () => []),
}))
vi.mock('../../src/vue/chart/notation-renderer', () => ({
  drawNotation: vi.fn(async () => []),
}))
vi.mock('../../src/vue/chart/score-timing', () => ({
  timingFromScore: vi.fn(() => ({ text: '', barCount: 8, seconds: [], plays: [], moments: [], start: 1 })),
  systemSeconds: vi.fn(() => 0),
  systemPlays: vi.fn(() => 0),
  barAt: vi.fn(() => -1),
  scoreRailAt: vi.fn(() => ({ bar: -1, beat: 0, beats: 4, index: 0 })),
}))

import { createScorePlayer } from '../../src/vue/chart/score-player'
import { drawNotation } from '../../src/vue/chart/notation-renderer'
import { scoreHasRecording } from '../../src/vue/chart/notation-loader'

const TEXT_SONG = writeScoreReference({
  src: 'https://files.test/full-song.gp',
  track: 5,
  start: 1,
  name: 'Pauta da música',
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

function mountSong(props: Record<string, unknown> = {}) {
  const wrapper = mount(ExternalScore, {
    props: { text: TEXT_SONG, blockGap: '0', lockScore: true, ...props },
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
  return document.body.querySelector<HTMLElement>('[role="toolbar"][aria-label="Ouvir a partitura"]')
}

function tap(el: HTMLElement | null): void {
  el!.click()
}

function docButton(selector: string, text?: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(selector)]
  return text === undefined ? (all[0] ?? null) : (all.find((b) => b.textContent === text) ?? null)
}

function fakeBeat(master: number, voice: number, index: number): unknown {
  return { voice: { index: voice, bar: { masterBar: { index: master } } }, index }
}

/**
 * L3b confirmation: the bar only reports playing after the engine reports
 * `playing` AND position time advances twice past the pre-play baseline.
 * A lone state or tick leaves the bar busy on Carregando som….
 */
async function confirmPlaying(player: FakePlayer): Promise<void> {
  player.emitState('playing')
  await nextTick()
  player.emitPosition(120, 172801)
  await nextTick()
  player.emitPosition(150, 172805)
  await nextTick()
}

describe('Ouvir in the whole-song Partitura reading', () => {
  beforeEach(() => {
    stubEnv()
    resetScorePlaybackSession()
    songListenPlaying.value = false
    session.players.length = 0
    session.created.length = 0
    session.availableCalls = 0
    session.available = true
  })

  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount())
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
    document.body.innerHTML = ''
    songListenPlaying.value = false
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    localStorage.clear()
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.clientWidth
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.scrollHeight
    // @ts-expect-error restore jsdom default
    delete HTMLElement.prototype.clientHeight
  })

  it('offers Ouvir in lockScore under the same conditions as solo cards', async () => {
    const view = mountSong()
    await openMenu(view)
    const item = sheetListenItem()
    expect(item).not.toBeNull()
    expect(item!.getAttribute('aria-label')).toBe('Ouvir a partitura')

    for (const props of [{ canListen: false }, { preview: true }, { canEdit: true }]) {
      document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
      const hidden = mountSong(props)
      if (!props.preview) await openMenu(hidden)
      else await flushPromises()
      expect(sheetListenItem(), JSON.stringify(props)).toBeNull()
    }
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
    scorePlaybackUnsupported.value = true
    const unsupported = mountSong()
    await openMenu(unsupported)
    expect(sheetListenItem()).toBeNull()
    expect(toolbar()).toBeNull()
  })

  it('the song staff head offers Ouvir, and only Ouvir, when the track is ready', async () => {
    const head = mount(ChartSongStaffHead, {
      props: { title: 'Pauta da música', canListen: true },
      attachTo: document.body,
    })
    mounted.push(head)
    await head.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    const item = sheetListenItem()
    expect(item).not.toBeNull()
    expect(item!.getAttribute('aria-label')).toBe('Ouvir a partitura')
    // The reading keeps its display controls where they were: no TAB switch here.
    expect(document.body.querySelector('[aria-label="Apresentação"]')).toBeNull()
    // The whole-song menu holds only Ouvir: no offline audio download.
    // `Baixar áudio do trecho` lives inside the `!listenOnly` wrapper — if it
    // ever leaks out, this pins it.
    expect(document.body.querySelector('[data-download-excerpt-audio]')).toBeNull()
    expect(document.body.querySelector('[aria-label="Baixar áudio do trecho"]')).toBeNull()
    expect(document.body.querySelector('[aria-label^="Baixar áudio a"]')).toBeNull()
    tap(item)
    await flushPromises()
    expect(head.emitted('listen')).toHaveLength(1)

    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
    const quiet = mount(ChartSongStaffHead, {
      props: { title: 'Pauta da música', canListen: false },
      attachTo: document.body,
    })
    mounted.push(quiet)
    await flushPromises()
    expect(quiet.find('button.titan-chordpro-score-more-trigger').exists()).toBe(false)
  })

  it('plays the whole song with every track instead of isolating one', async () => {
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    expect(toolbar()).not.toBeNull()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    expect(session.availableCalls).toBe(1)
    expect(createScorePlayer).toHaveBeenCalledTimes(1)
    expect(session.created[0]).toMatchObject({ track: 5, start: 1, isolateTrack: false })
    expect((session.created[0] as { end?: number }).end).toBeUndefined()
    // No solo isolation on the whole song: every track sounds by default.
    expect(session.players[0]!.setTrackSolo).not.toHaveBeenCalled()
    expect(toolbar()!.getAttribute('data-listen-muted')).toBe('')
    expect(toolbar()!.getAttribute('data-listen-solo')).toBe('')
  })

  it('flipping lockScore closes the bar, clears the Rolar park and replays whole-song', async () => {
    // The song score as the chart's first block: entering/leaving the
    // Partitura reading patches `lockScore` on this same mounted card
    // (same v-for index) instead of remounting it.
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await confirmPlaying(session.players[0]!)
    expect(toolbar()!.getAttribute('data-listen-state')).toBe('playing')
    expect(songListenPlaying.value).toBe(true)
    const firstPlayer = session.players[0]!

    // Leaving the reading destroys the player and closes the bar — a stale
    // whole-song player must not keep sounding the cifra card, and the Rolar
    // park clears even though `lockScore` is now false (the old gate kept it).
    await wrapper.setProps({ lockScore: false })
    await nextTick()
    await flushPromises()
    expect(toolbar()).toBeNull()
    expect(firstPlayer.destroy).toHaveBeenCalled()
    expect(songListenPlaying.value).toBe(false)

    // Back into the reading: the next Ouvir is a whole-song player again,
    // not the isolated excerpt the cifra card would build.
    session.created.length = 0
    await wrapper.setProps({ lockScore: true })
    await nextTick()
    await flushPromises()
    expect(toolbar()).toBeNull()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    expect(session.created[0]).toMatchObject({ track: 5, start: 1, isolateTrack: false })
  })

  it('unmounting while the song sounds clears the Rolar park', async () => {
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await confirmPlaying(session.players[0]!)
    expect(songListenPlaying.value).toBe(true)
    wrapper.unmount()
    await nextTick()
    expect(songListenPlaying.value).toBe(false)
  })

  it('Faixas toggles call mute/solo with the file track indexes', async () => {
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    await confirmPlaying(player)

    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Faixas"]')!)
    await nextTick()
    const panel = document.body.querySelector<HTMLElement>('[role="group"][aria-label="Faixas"]')
    expect(panel).not.toBeNull()
    // The reading track is named as the one the Partitura shows.
    expect(panel!.textContent).toContain('Guitarra (leitura)')

    const muteBaixo = docButton('button[aria-label="Mudo Baixo"]')!
    expect(muteBaixo.getAttribute('aria-pressed')).toBe('false')
    tap(muteBaixo)
    expect(player.setTrackMute).toHaveBeenCalledWith(3, true)
    await nextTick()
    expect(muteBaixo.getAttribute('aria-pressed')).toBe('true')

    tap(docButton('button[aria-label="Solo Bateria"]')!)
    expect(player.setTrackSolo).toHaveBeenCalledWith(2, true)
  })

  it('"Tudo menos esta faixa" mutes only the reading track', async () => {
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Faixas"]')!)
    await nextTick()

    tap(docButton('button', 'Tudo menos esta faixa'))
    await nextTick()
    expect(player.setTrackMute).toHaveBeenCalledWith(5, true)
    for (const index of [1, 2, 3, 4, 6]) {
      expect(player.setTrackMute).toHaveBeenCalledWith(index, false)
    }
    // Any solo is cleared so the rest of the band is really heard.
    expect(player.setTrackSolo).toHaveBeenCalledWith(5, false)
    expect(player.setTrackSolo).not.toHaveBeenCalledWith(5, true)
    expect(toolbar()!.getAttribute('data-listen-muted')).toBe('5')
    expect(toolbar()!.getAttribute('data-listen-solo')).toBe('')
  })

  it('"Só esta faixa" solos only the reading track', async () => {
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Faixas"]')!)
    await nextTick()

    tap(docButton('button', 'Só esta faixa'))
    await nextTick()
    expect(player.setTrackSolo).toHaveBeenCalledWith(5, true)
    for (const index of [1, 2, 3, 4, 6]) {
      expect(player.setTrackSolo).toHaveBeenCalledWith(index, false)
    }
    expect(toolbar()!.getAttribute('data-listen-solo')).toBe('5')
    expect(toolbar()!.getAttribute('data-listen-muted')).not.toContain('5')
  })

  it('F02: ❚❚ after Faixas while following pauses the real bar', async () => {
    vi.mocked(drawNotation).mockResolvedValue([
      {
        first: 1,
        last: 8,
        width: 800,
        beats: [
          { x: 10, key: '5:0:0:2' },
          { x: 60, key: '5:0:0:3' },
        ],
        bars: [],
        markers: [],
        noteNames: [],
      },
      {
        first: 9,
        last: 16,
        width: 800,
        beats: [{ x: 10, key: '5:0:0:9' }],
        bars: [],
        markers: [],
        noteNames: [],
      },
    ] as never)
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    // The real bar: no stubbed toolbar, the ScorePlayerBar the card renders.
    expect(toolbar()).not.toBeNull()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    await confirmPlaying(player)
    expect(toolbar()!.getAttribute('data-listen-state')).toBe('playing')

    // Faixas while the song sounds: mute the reading track on the engine.
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Faixas"]')!)
    await nextTick()
    tap(docButton('button', 'Tudo menos esta faixa'))
    await nextTick()
    expect(player.setTrackMute).toHaveBeenCalledWith(5, true)

    // The cursor keeps advancing (the follow's beat) after the mix change.
    player.fireBeat(fakeBeat(5, 0, 3))
    await nextTick()

    // ❚❚ on the same real bar pauses: the engine sees pause, the bar parks.
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Pausar"]')!)
    await flushPromises()
    expect(player.pause).toHaveBeenCalledTimes(1)
    player.emitState('paused')
    await nextTick()
    expect(toolbar()!.getAttribute('data-listen-state')).toBe('paused')
    // The Faixas mix survives the pause: the mute is still announced.
    expect(toolbar()!.getAttribute('data-listen-muted')).toBe('5')
  })

  it('Rolar parks while the song sounds and comes back afterwards', async () => {
    localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false }))
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return 2000
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        return 800
      },
    })
    const app = mount(TitanChordpro, {
      props: { source: '{title: Teste}\n{duration: 03:00}\n\n[C]Linha da cifra\n', autoHide: false },
      attachTo: document.body,
    })
    mounted.push(app)
    await flushPromises()
    await nextTick()
    const roll = () => app.get('[data-scroll]')
    expect(roll().attributes('disabled')).toBeUndefined()
    expect(roll().attributes('aria-label')).toBe('Rolar')

    // Start Rolar first: without the songListenPlaying watch it keeps
    // rolling (Parar stays) and only the label parks, so the stop below
    // is what the watch is for.
    await roll().trigger('click')
    await flushPromises()
    await nextTick()
    expect(roll().text()).toMatch(/Parar/)

    songListenPlaying.value = true
    await nextTick()
    expect(roll().attributes('disabled')).not.toBeUndefined()
    expect(roll().attributes('aria-label')).toBe('Desligado enquanto Ouvir toca')
    expect(roll().text()).toMatch(/Rolar/)
    expect(roll().text()).not.toMatch(/Parar/)

    songListenPlaying.value = false
    await nextTick()
    expect(roll().attributes('disabled')).toBeUndefined()
    expect(roll().attributes('aria-label')).toBe('Rolar')
    expect(roll().text()).toMatch(/Rolar/)
    expect(roll().text()).not.toMatch(/Parar/)
  })

  it('the page follows the cursor and holds for 3 s after a manual scroll', async () => {
    let now = 1000000
    const restoreNow = vi.spyOn(Date, 'now').mockImplementation(() => now)
    const systems = [
      {
        first: 1,
        last: 8,
        width: 800,
        beats: [
          { x: 10, key: '5:0:0:2' },
          { x: 60, key: '5:0:0:3' },
        ],
        bars: [],
        markers: [],
        noteNames: [],
      },
      {
        first: 9,
        last: 16,
        width: 800,
        beats: [{ x: 10, key: '5:0:0:9' }],
        bars: [],
        markers: [],
        noteNames: [],
      },
    ]
    vi.mocked(drawNotation).mockResolvedValue(systems as never)
    const scroller = document.createElement('div')
    scroller.className = 'titan-chordpro-scroll'
    document.body.appendChild(scroller)
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 800 })
    scroller.getBoundingClientRect = () =>
      ({ top: 0, left: 0, bottom: 800, right: 800, width: 800, height: 800 }) as DOMRect

    const wrapper = mount(ExternalScore, {
      props: { text: TEXT_SONG, blockGap: '0', lockScore: true },
      attachTo: scroller,
    })
    mounted.push(wrapper)
    await flushPromises()
    await nextTick()
    const systemEls = () =>
      [...(wrapper.element as HTMLElement).querySelectorAll('.titan-chordpro-notation-system')] as HTMLElement[]
    expect(systemEls()).toHaveLength(2)
    for (const el of systemEls()) {
      el.getBoundingClientRect = () =>
        ({ top: 600, left: 0, bottom: 700, right: 800, width: 800, height: 100 }) as DOMRect
    }

    await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    tap(sheetListenItem()!)
    await flushPromises()
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    const player = session.players[0]!
    await confirmPlaying(player)

    // The cursor lands on a later system: the page scrolls it into the upper third.
    // ALPHATAB-L4 fix 6: the card-scroller follow shares the same 3 s hold,
    // so spy the page-level jump (`scrollIntoView`) too — a 2 s bypass moves
    // the page at 2.5 s even while the outer `scrollTop` still holds.
    const intoView = vi.fn()
    ;(window.HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView = intoView
    try {
      player.fireBeat(fakeBeat(5, 0, 2))
      await nextTick()
      expect(scroller.scrollTop).toBe(400)
      intoView.mockClear()
      // Keep the cursor below the viewport so the page-level follow wants to
      // jump on every beat; the hold is the only thing stopping it.
      const cursorEl = () =>
        (wrapper.element as HTMLElement).querySelector('[data-listen-cursor]') as HTMLElement | null
      const pinCursorBelow = () => {
        const el = cursorEl()
        if (el) {
          el.getBoundingClientRect = () =>
            ({ top: 2000, left: 0, bottom: 2010, right: 800, width: 800, height: 10 }) as DOMRect
        }
      }
      pinCursorBelow()

      // The musician scrolls by hand after the smooth follow settles: the
      // follow holds for 3 s (wheel/touch are always the hand, never a follow).
      // Sample inside (2.5 s, must hold) and outside (3.1 s, follows) the
      // window, so a 2 s bypass fails.
      scroller.dispatchEvent(new Event('wheel', { bubbles: true }))
      now += 2500
      player.fireBeat(fakeBeat(5, 0, 3))
      await nextTick()
      pinCursorBelow()
      expect(scroller.scrollTop).toBe(400)
      expect(intoView).not.toHaveBeenCalled()

      // After the pause the page follows again.
      now += 600
      player.fireBeat(fakeBeat(5, 0, 9))
      await nextTick()
      expect(scroller.scrollTop).toBe(800)
    } finally {
      restoreNow.mockRestore()
      scroller.remove()
      delete (window.HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('Faixas chosen before the first ▶ reach the engine when it is created', async () => {
    const wrapper = mountSong()
    await openMenu(wrapper)
    tap(sheetListenItem()!)
    await flushPromises()
    await nextTick()
    expect(toolbar()).not.toBeNull()
    // No engine yet: the first ▶ has not been tapped.
    expect(session.players).toHaveLength(0)

    // Choose the mix before the engine exists: the bar stores it, and the
    // first creation forwards it. Deleting the stored-mix block in `runEnsure`
    // leaves this suite green without this test.
    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Faixas"]')!)
    await nextTick()
    tap(docButton('button[aria-label="Mudo Baixo"]')!)
    await nextTick()
    tap(docButton('button[aria-label="Solo Bateria"]')!)
    await nextTick()
    expect(toolbar()!.getAttribute('data-listen-muted')).toContain('3')
    expect(toolbar()!.getAttribute('data-listen-solo')).toContain('2')
    expect(session.players).toHaveLength(0)

    tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
    await flushPromises()
    await nextTick()
    expect(session.players).toHaveLength(1)
    const player = session.players[0]!
    expect(player.setTrackMute).toHaveBeenCalledWith(3, true)
    expect(player.setTrackSolo).toHaveBeenCalledWith(2, true)
  })

  it('hides Faixas while the source is Gravação and shows it again for Sintetizador', async () => {
    const tracks = [
      { index: 1, name: 'Cliques' },
      { index: 2, name: 'Bateria' },
    ]
    const bar = mount(ScorePlayerBar, {
      props: {
        loading: false,
        playing: false,
        failed: false,
        speed: 1,
        loop: false,
        countIn: false,
        state: 'paused',
        bar: 0,
        source: 'synth',
        engine: 'synthesizer',
        hasRecording: true,
        tracks,
        readingTrack: 1,
        muted: {},
        soloed: {},
        setBarEl: () => {},
      },
      attachTo: document.body,
    })
    mounted.push(bar)
    try {
      expect(bar.find('button[aria-label="Faixas"]').exists()).toBe(true)
      await bar.find('button[aria-label="Faixas"]').trigger('click')
      // The backing-track output ignores mute/solo, so the whole control
      // hides while the source is Gravação — silently doing nothing is worse.
      await bar.setProps({ source: 'recording', engine: 'backing-track' })
      expect(bar.find('button[aria-label="Faixas"]').exists()).toBe(false)
      expect(document.body.querySelector('[role="group"][aria-label="Faixas"]')).toBeNull()
      await bar.setProps({ source: 'synth', engine: 'synthesizer' })
      expect(bar.find('button[aria-label="Faixas"]').exists()).toBe(true)
    } finally {
      // The bar wrapper unmounts with the shared `mounted` list.
    }
  })

  it('switching Gravação → Sintetizador keeps the Faixas mix on the next engine', async () => {
    vi.mocked(scoreHasRecording).mockReturnValue(true)
    try {
      const wrapper = mountSong()
      await openMenu(wrapper)
      tap(sheetListenItem()!)
      await flushPromises()
      await nextTick()
      tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
      await flushPromises()
      const first = session.players[0]!
      await confirmPlaying(first)

      tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Faixas"]')!)
      await nextTick()
      tap(docButton('button[aria-label="Mudo Baixo"]')!)
      expect(first.setTrackMute).toHaveBeenCalledWith(3, true)
      tap(docButton('button[aria-label="Solo Bateria"]')!)
      expect(first.setTrackSolo).toHaveBeenCalledWith(2, true)

      // Switching the source stops and destroys the player; the stored mix
      // must survive the round trip instead of resetting to everything on.
      tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Fonte Gravação"]')!)
      await flushPromises()
      await nextTick()
      expect(toolbar()!.getAttribute('data-listen-source')).toBe('gravacao')
      expect(first.destroy).toHaveBeenCalled()
      tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Fonte Sintetizador"]')!)
      await flushPromises()
      await nextTick()
      expect(toolbar()!.getAttribute('data-listen-source')).toBe('sintetizador')
      expect(toolbar()!.getAttribute('data-listen-muted')).toContain('3')
      expect(toolbar()!.getAttribute('data-listen-solo')).toContain('2')

      tap(toolbar()!.querySelector<HTMLElement>('button[aria-label="Tocar"]')!)
      await flushPromises()
      await nextTick()
      const second = session.players[1]!
      expect(second.setTrackMute).toHaveBeenCalledWith(3, true)
      expect(second.setTrackSolo).toHaveBeenCalledWith(2, true)
    } finally {
      vi.mocked(scoreHasRecording).mockReturnValue(false)
    }
  })
})
