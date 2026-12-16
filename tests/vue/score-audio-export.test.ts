import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writeScoreReference } from '../../src/core'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import { resetScorePlaybackSession } from '../../src/vue/use/useScorePlayback'

const session = vi.hoisted(() => ({
  calls: [] as unknown[],
  pending: null as Promise<{ sampleRate: number; samples: Float32Array }> | null,
  failNext: false,
}))

vi.mock('../../src/vue/chart/export-audio', () => ({
  exportExcerptAudio: vi.fn(async (options: unknown) => {
    session.calls.push(options)
    if (session.failNext) throw new Error('sem som')
    if (session.pending) return session.pending
    return { sampleRate: 44100, samples: new Float32Array([0, 0, 0.25, -0.25]) }
  }),
}))

vi.mock('../../src/vue/chart/download-score', () => ({
  saveBlob: vi.fn(),
  resolveScoreBytes: vi.fn(),
  downloadScoreFile: vi.fn(),
}))

vi.mock('../../src/vue/chart/notation-loader', () => ({
  loadNotation: vi.fn(async () => ({})),
  loadAlphaTex: vi.fn(async () => ({})),
  hasTab: vi.fn(() => true),
  excerptTrack: vi.fn(() => ({})),
  scoreHasRecording: vi.fn(() => false),
  playOrder: vi.fn(async () => []),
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

import { exportExcerptAudio } from '../../src/vue/chart/export-audio'
import { saveBlob } from '../../src/vue/chart/download-score'
import { loadNotation } from '../../src/vue/chart/notation-loader'

const TEXT = writeScoreReference({
  src: 'https://files.test/full-song.gp',
  track: 5,
  start: 46,
  end: 53,
  name: 'Solo do refrão',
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

async function openMenu(wrapper: ReturnType<typeof mount>) {
  await flushPromises()
  await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
  await flushPromises()
}

function audioItem(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[data-download-excerpt-audio]')
}

function speedChoice(percent: number): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`[aria-label="Baixar áudio a ${percent}%"]`)
}

describe('Baixar áudio do trecho', () => {
  beforeEach(() => {
    stubEnv()
    resetScorePlaybackSession()
    session.calls.length = 0
    session.pending = null
    session.failNext = false
    vi.mocked(exportExcerptAudio).mockClear()
    vi.mocked(saveBlob).mockClear()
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

  it('offers the audio download only where Ouvir is offered', async () => {
    const view = mountCard()
    await openMenu(view)
    expect(audioItem()).not.toBeNull()
    expect(document.body.querySelector('[data-listen]')).not.toBeNull()

    for (const props of [{ preview: true }, { canEdit: true }, { canListen: false }, { lockScore: true }]) {
      document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
      const hidden = mountCard(props)
      await flushPromises()
      if (!props.preview) await openMenu(hidden)
      else await flushPromises()
      expect(audioItem(), JSON.stringify(props)).toBeNull()
    }
  })

  it('hides the audio item while the excerpt loads, then shows it once ready', async () => {
    let resolveLoad!: (score: unknown) => void
    const gate = new Promise<unknown>((resolve) => {
      resolveLoad = resolve
    })
    ;(loadNotation as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(() => gate)
    const wrapper = mountCard()
    await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(audioItem()).toBeNull()

    resolveLoad({})
    await flushPromises()
    expect(audioItem()).not.toBeNull()
  })

  it('hides the audio item after the excerpt fails to load', async () => {
    vi.mocked(loadNotation).mockRejectedValueOnce(new Error('boom'))
    const wrapper = mountCard()
    await flushPromises()
    await wrapper.get('button.titan-chordpro-score-more-trigger').trigger('click')
    await flushPromises()
    expect(audioItem()).toBeNull()
  })

  it('renders 75% through the exporter with the speed and the chart transpose', async () => {
    const wrapper = mountCard({ transpose: 2 })
    await openMenu(wrapper)
    audioItem()!.click()
    await flushPromises()
    expect(speedChoice(50)).not.toBeNull()
    expect(speedChoice(75)).not.toBeNull()
    expect(speedChoice(100)).not.toBeNull()

    speedChoice(75)!.click()
    await vi.waitFor(() => expect(exportExcerptAudio).toHaveBeenCalledTimes(1))
    expect(session.calls[0]).toMatchObject({ track: 5, start: 46, end: 53, transpose: 2, speed: 0.75 })
    await vi.waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1))
    const name = vi.mocked(saveBlob).mock.calls[0]![0] as string
    const blob = vi.mocked(saveBlob).mock.calls[0]![1] as Blob
    expect(name).toBe('Solo do refrão (trecho, 75%).wav')
    expect(blob.type).toBe('audio/wav')
  })

  it('holds Gerando áudio… disabled while rendering, then closes the menu', async () => {
    let resolveRender!: (value: { sampleRate: number; samples: Float32Array }) => void
    session.pending = new Promise((resolve) => {
      resolveRender = resolve
    })
    const wrapper = mountCard()
    await openMenu(wrapper)
    audioItem()!.click()
    await flushPromises()
    speedChoice(100)!.click()
    await flushPromises()
    const item = audioItem()!
    expect(item.textContent).toContain('Gerando áudio…')
    expect((item as HTMLButtonElement).disabled).toBe(true)

    resolveRender({ sampleRate: 44100, samples: new Float32Array([0, 0]) })
    await vi.waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1))
    const name = vi.mocked(saveBlob).mock.calls[0]![0] as string
    expect(name).toBe('Solo do refrão (trecho, 100%).wav')
    await vi.waitFor(() => expect(document.body.querySelector('.titan-chordpro-score-sheet')).toBeNull())
  })

  it('shows one line in the menu and downloads nothing when the render fails', async () => {
    session.failNext = true
    const wrapper = mountCard()
    await openMenu(wrapper)
    audioItem()!.click()
    await flushPromises()
    speedChoice(50)!.click()
    await vi.waitFor(() => expect(exportExcerptAudio).toHaveBeenCalledTimes(1))
    expect(saveBlob).not.toHaveBeenCalled()
    const sheet = document.body.querySelector('.titan-chordpro-score-sheet')!
    expect(sheet.textContent).toContain('Não foi possível gerar o áudio neste aparelho.')
    expect(audioItem()).not.toBeNull()
    expect((audioItem() as HTMLButtonElement).disabled).toBe(false)
  })

  it('offers the audio download for format=alphatex blocks under the block name', async () => {
    const alphatex = [
      '{x_titan_start_of_score: format=alphatex name="Riff"}',
      '3.3.4',
      '{x_titan_end_of_score}',
    ].join('\n')
    const wrapper = mount(ExternalScore, {
      props: { text: alphatex, blockGap: '0' },
      attachTo: document.body,
    })
    mounted.push(wrapper)
    await openMenu(wrapper)
    expect(document.body.querySelector('[data-listen]')).not.toBeNull()
    expect(audioItem()).not.toBeNull()
    expect(document.body.querySelector('[data-download-excerpt-gp]')).toBeNull()
    expect(document.body.querySelector('[data-download-excerpt-midi]')).toBeNull()

    audioItem()!.click()
    await flushPromises()
    speedChoice(100)!.click()
    await vi.waitFor(() => expect(exportExcerptAudio).toHaveBeenCalledTimes(1))
    expect(session.calls[0]).toMatchObject({ track: 1, start: 1, speed: 1 })
    await vi.waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1))
    const name = vi.mocked(saveBlob).mock.calls[0]![0] as string
    expect(name).toBe('Riff (trecho, 100%).wav')
  })
})
