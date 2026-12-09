import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import { firstBeatKeyOfTrack } from '../../src/vue/chart/score-beat-map'
import { loadNotation, scoreHasRecording } from '../../src/vue/chart/notation-loader'
import { buildExcerptApiSettings } from '../../src/vue/chart/score-engine'
import {
  resetScorePlaybackSession,
} from '../../src/vue/use/useScorePlayback'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const fixtureBytes = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(join(root, 'fixtures/notation', name))) as Uint8Array

type StateCb = (state: 'playing' | 'paused') => void
type PositionCb = (position: { ms: number; tick: number }) => void

type FakePlayer = {
  ready: Promise<void>
  engineMode: 'backing-track' | 'synthesizer' | null
  debug: { audioTime: number | null }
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
  available: true,
  /** First beat key of the loaded excerpt, so the mocked drawing holds the cursor. */
  firstKey: null as string | null,
  /** Bytes the stubbed fetch answers with. */
  bytes: new Uint8Array() as Uint8Array,
}))

vi.mock('../../src/vue/chart/score-player', () => ({
  scorePlayerAvailable: vi.fn(async () => session.available),
  createScorePlayer: vi.fn((options: unknown) => {
    session.created.push(options)
    const stateCbs: StateCb[] = []
    const positionCbs: PositionCb[] = []
    let audioMs: number | null = null
    const player = {
      ready: Promise.resolve(),
      engineMode:
        (options as { source?: string }).source === 'recording' ? 'backing-track' : 'synthesizer',
      get debug() {
        return { audioTime: audioMs }
      },
      play: vi.fn(() => true),
      pause: vi.fn(),
      stop: vi.fn(),
      previewBeat: vi.fn(() => true),
      seekBeat: vi.fn(() => true),
      setSpeed: vi.fn(),
      setLoop: vi.fn(),
      setCountIn: vi.fn(),
      destroy: vi.fn(),
      emitState: (state: 'playing' | 'paused') => {
        for (const cb of stateCbs) cb(state)
      },
      emitPosition: (ms: number, tick: number) => {
        audioMs = ms
        for (const cb of positionCbs) cb({ ms, tick })
      },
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
    session.players.push(player as unknown as FakePlayer)
    return player
  }),
}))

vi.mock('../../src/vue/chart/notation-renderer', () => ({
  drawNotation: vi.fn(async () => [
    {
      first: 1,
      last: 4,
      width: 800,
      beats: session.firstKey ? [{ key: session.firstKey, x: 10 }] : [],
      noteNames: [],
      markers: [],
      content: '',
    },
  ]),
}))

import { createScorePlayer } from '../../src/vue/chart/score-player'

const SYNC_TEXT = writeScoreReference({
  src: 'https://files.test/syncpoints.gp',
  track: 1,
  start: 1,
  end: 4,
  name: 'Partitura seguindo a gravação',
})
const NOTES_TEXT = writeScoreReference({
  src: 'https://files.test/notes.gp',
  track: 1,
  start: 1,
  name: 'Solo sem gravação',
})

function stubEnv(bytes: Uint8Array): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/octet-stream' },
      arrayBuffer: async () => bytes.buffer.slice(0) as ArrayBuffer,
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
    props: { text: SYNC_TEXT, blockGap: '0', ...props },
    attachTo: document.body,
  })
  mounted.push(wrapper)
  return wrapper
}

function sheetListenItem(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[data-listen]')
}

function toolbar(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[role="toolbar"][aria-label="Ouvir o solo"]')
}

function toolbarIn(wrapper: ReturnType<typeof mount>): HTMLElement {
  return wrapper.element.querySelector('[role="toolbar"][aria-label="Ouvir o solo"]') as HTMLElement
}

function cursorIn(wrapper: ReturnType<typeof mount>): HTMLElement | null {
  return wrapper.element.querySelector('[data-listen-cursor]') as HTMLElement | null
}

function sourceGroup(): HTMLElement | null {
  return toolbar()?.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Fonte do som"]') ?? null
}

function sourceGroupIn(wrapper: ReturnType<typeof mount>): HTMLElement | null {
  return toolbarIn(wrapper).querySelector<HTMLElement>('[role="radiogroup"][aria-label="Fonte do som"]') ?? null
}

function dropCards(): void {
  mounted.splice(0).forEach((w) => w.unmount())
  document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
  document.body.innerHTML = ''
}

async function openBar(wrapper: ReturnType<typeof mount>) {
  await flushPromises()
  await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
  await flushPromises()
  sheetListenItem()!.click()
  await flushPromises()
  await nextTick()
}

describe('Ouvir da gravação embutida (F6)', () => {
  beforeEach(async () => {
    resetScorePlaybackSession()
    session.players.length = 0
    session.created.length = 0
    session.available = true
    session.firstKey = null
    session.bytes = fixtureBytes('syncpoints.gp')
    stubEnv(session.bytes)
    // The mocked drawing holds the real first beat so the cursor exists.
    const score = await loadNotation(fixtureBytes('syncpoints.gp'))
    session.firstKey = firstBeatKeyOfTrack(score, 1, 0)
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

  it('detects the recording from real fields: syncpoints.gp has it, notes.gp does not', async () => {
    const withRecording = await loadNotation(fixtureBytes('syncpoints.gp'))
    expect(scoreHasRecording(withRecording)).toBe(true)
    const without = await loadNotation(fixtureBytes('notes.gp'))
    expect(scoreHasRecording(without)).toBe(false)
  })

  it('offers Sintetizador/Gravação only for a score with its own recording', async () => {
    const wrapper = mountCard()
    await openBar(wrapper)
    const bar = toolbarIn(wrapper)
    expect(sourceGroupIn(wrapper)).not.toBeNull()
    expect(sourceGroupIn(wrapper)!.textContent).toContain('Sintetizador')
    expect(sourceGroupIn(wrapper)!.textContent).toContain('Gravação')
    expect(bar.getAttribute('data-listen-source')).toBe('sintetizador')
    expect(
      sourceGroupIn(wrapper)!.querySelector<HTMLElement>('button[aria-label="Fonte Sintetizador"]')!.getAttribute(
        'aria-checked',
      ),
    ).toBe('true')
    dropCards()

    session.bytes = fixtureBytes('notes.gp')
    session.firstKey = null
    stubEnv(session.bytes)
    const plain = mountCard({ text: NOTES_TEXT })
    await openBar(plain)
    expect(toolbarIn(plain)).not.toBeNull()
    expect(sourceGroupIn(plain)).toBeNull()
    dropCards()
  })

  it('Gravação plays the recording, disables Contagem and keeps the cursor on the way back', async () => {
    const wrapper = mountCard()
    await openBar(wrapper)
    const bar = toolbarIn(wrapper)
    const before = cursorIn(wrapper)
    expect(before).not.toBeNull()
    const cursorKey = before!.getAttribute('data-beat-key')

    sourceGroupIn(wrapper)!.querySelector<HTMLElement>('button[aria-label="Fonte Gravação"]')!.click()
    await flushPromises()
    await nextTick()
    expect(toolbarIn(wrapper).getAttribute('data-listen-source')).toBe('gravacao')
    // No player yet: the engine reports none until the player is ready.
    expect(toolbarIn(wrapper).getAttribute('data-listen-engine')).toBe('none')
    expect(createScorePlayer).not.toHaveBeenCalled()

    toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Tocar"]')!.click()
    await flushPromises()
    await nextTick()
    expect(createScorePlayer).toHaveBeenCalledTimes(1)
    expect(session.created[0]).toMatchObject({ source: 'recording', track: 1, start: 1, end: 4 })
    const player = session.players[0]!
    // The bar mirrors the player's live engine, not just the requested source.
    expect(toolbarIn(wrapper).getAttribute('data-listen-engine')).toBe('backing-track')
    // Playing alone is not confirmed playback: the bar stays busy until the
    // backing-track media time advances twice.
    player.emitState('playing')
    await nextTick()
    expect(toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Carregando som…"]')).not.toBeNull()
    player.emitPosition(6100, 172801)
    await nextTick()
    expect(toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Carregando som…"]')).not.toBeNull()
    player.emitPosition(6250, 172805)
    await nextTick()
    expect(toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Pausar"]')).not.toBeNull()

    const countIn = toolbarIn(wrapper).querySelector<HTMLButtonElement>('button[aria-label="Contagem indisponível na gravação"]')!
    expect(countIn).not.toBeNull()
    expect(countIn.disabled).toBe(true)
    // Speed keeps working on the recording (playbackRate), loop loops the excerpt.
    expect(
      toolbarIn(wrapper).querySelector<HTMLButtonElement>('button[aria-label="Velocidade 50%"]')!.disabled,
    ).toBe(false)
    expect(toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Repetir"]')).not.toBeNull()

    // Switching back stops playback and keeps the cursor position.
    sourceGroupIn(wrapper)!.querySelector<HTMLElement>('button[aria-label="Fonte Sintetizador"]')!.click()
    await flushPromises()
    await nextTick()
    expect(player.stop).toHaveBeenCalled()
    expect(player.destroy).toHaveBeenCalled()
    expect(toolbarIn(wrapper).getAttribute('data-listen-source')).toBe('sintetizador')
    expect(toolbarIn(wrapper).getAttribute('data-listen-engine')).toBe('none')
    const kept = cursorIn(wrapper)
    expect(kept).not.toBeNull()
    expect(kept!.getAttribute('data-beat-key')).toBe(cursorKey)
    expect(createScorePlayer).toHaveBeenCalledTimes(1)

    toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Tocar"]')!.click()
    await flushPromises()
    await nextTick()
    expect(createScorePlayer).toHaveBeenCalledTimes(2)
    expect(session.created[1]).toMatchObject({ source: 'synth' })
    expect(toolbarIn(wrapper).getAttribute('data-listen-engine')).toBe('synthesizer')

    const back = toolbarIn(wrapper).querySelector<HTMLElement>('button[aria-label="Contagem"]')!
    expect(back).not.toBeNull()
    expect(back.getAttribute('disabled')).toBeNull()
    dropCards()
  })

  it('shows the original-key line only for a transposed chart in Gravação', async () => {
    const plain = mountCard()
    await openBar(plain)
    expect(toolbarIn(plain).textContent).not.toContain('A gravação toca no tom original.')
    sourceGroupIn(plain)!.querySelector<HTMLElement>('button[aria-label="Fonte Gravação"]')!.click()
    await flushPromises()
    await nextTick()
    expect(toolbarIn(plain).textContent).not.toContain('A gravação toca no tom original.')
    dropCards()

    const transposed = mountCard({ transpose: 2 })
    await openBar(transposed)
    expect(toolbarIn(transposed).textContent).not.toContain('A gravação toca no tom original.')
    sourceGroupIn(transposed)!.querySelector<HTMLElement>('button[aria-label="Fonte Gravação"]')!.click()
    await flushPromises()
    await nextTick()
    expect(toolbarIn(transposed).textContent).toContain('A gravação toca no tom original.')
    dropCards()
  })

  it('builds a backing-track player without transposition in recording mode', async () => {
    const alpha = await import('@coderline/alphatab')
    const assets = { bravura: 'bravura.woff2', sonivox: 'sonivox.sf3' }
    const synth = buildExcerptApiSettings(alpha, assets, {
      start: 1,
      end: 4,
      track: 1,
      trackCount: 1,
      transpose: 2,
    })
    expect(synth.player.playerMode).toBe(alpha.PlayerMode.EnabledSynthesizer)
    expect(synth.notation.transpositionPitches).toEqual([2])

    const recording = buildExcerptApiSettings(alpha, assets, {
      start: 1,
      end: 4,
      track: 1,
      trackCount: 1,
      transpose: 2,
      mode: 'recording',
    })
    expect(recording.player.playerMode).toBe(alpha.PlayerMode.EnabledBackingTrack)
    expect(recording.notation.transpositionPitches).toEqual([])
  })
})
