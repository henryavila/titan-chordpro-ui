import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { useAudioPrefetch } from '../../src/vue/use/useAudioPrefetch'
import { fillAudioCache } from '../../src/vue/use/audio-cache'

vi.mock('../../src/vue/use/audio-cache', () => ({
  fillAudioCache: vi.fn(async () => {}),
  hasAudio: vi.fn(async () => false),
  matchAudio: vi.fn(async () => null),
}))

const mockedFill = vi.mocked(fillAudioCache)

function choOf(rows: Array<[string, string, string]>): string {
  return [
    '{title:X}',
    ...rows.map(([g, n, u]) => `{x_titan_audio_track: ${g} | ${n} | ${u}}`),
    '[G]x///',
  ].join('\n')
}

const A = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/a-cantado.m4a'],
  ['Com guia', 'Piano', 'https://cdn.sda/a-piano.m4a'],
])
const B = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/b-cantado.m4a'],
  ['Com guia', 'Piano', 'https://cdn.sda/b-piano.m4a'],
])
const C = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/c-cantado.m4a'],
  ['Com guia', 'Piano', 'https://cdn.sda/c-piano.m4a'],
])
const D = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/d-cantado.m4a'],
])

function setlistOf(
  songs: Array<{ id: string; chartId?: string; source: string }>,
  at = 0,
) {
  const list = ref(songs.map((s) => ({ id: s.id, title: s.id, ...(s.chartId ? { chartId: s.chartId } : {}) })))
  const sources = new Map(songs.map((s) => [s.id, s.source]))
  const order = songs.map((s) => s.id)
  const si = ref(at)
  return {
    on: computed(() => list.value.length > 1),
    list,
    si,
    current: computed(() => list.value[si.value] ?? null),
    sourceAt: (i: number) => sources.get(order[i]!) ?? null,
  }
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('useAudioPrefetch', () => {
  it('offline probes the neighbour opening charts without fetching', async () => {
    const online = ref(false)
    const probed: string[][] = []
    const trackCalls: Array<{ src: string; chart?: string }> = []
    const openCalls: Array<{ src: string; chart?: string }> = []
    const setlist = setlistOf(
      [
        { id: 's1', chartId: 'p1', source: A },
        { id: 's2', chartId: 'p2', source: B },
        { id: 's3', chartId: 'p3', source: C },
      ],
      1,
    )
    useAudioPrefetch({
      setlist: setlist as never,
      prefetchAll: () => false,
      hostSource: () => B,
      screenChartId: () => 'onScreen',
      chartPicked: ((id: string, programmed: string) =>
        id === 's1' && programmed === 'p1' ? 'pickS1' : undefined) as never,
      choice: ref(null),
      openingTrackOf: ((src: string, chart?: string) => {
        openCalls.push({ src, chart })
        return null
      }) as never,
      tracksOf: ((src: string, chart?: string) => {
        trackCalls.push({ src, chart })
        if (src === A) return [{ group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/a-cantado.m4a' }]
        if (src === B) return [{ group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/b-cantado.m4a' }]
        return [{ group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/c-cantado.m4a' }]
      }) as never,
      probeUrls: (async (urls: readonly string[]) => {
        probed.push([...urls])
      }) as never,
      online: online as never,
    } as never)
    await flushPromises()
    await flushPromises()
    expect(mockedFill).not.toHaveBeenCalled()
    expect(openCalls).toEqual([])
    const flat = probed.flat()
    expect(flat).toContain('https://cdn.sda/a-cantado.m4a')
    expect(flat).toContain('https://cdn.sda/b-cantado.m4a')
    expect(flat).toContain('https://cdn.sda/c-cantado.m4a')
    // One chart per song: the neighbour keeps its valid pick, the song on
    // screen uses the chart on screen, the other neighbour its program.
    expect(trackCalls.find((c) => c.src === A)?.chart).toBe('pickS1')
    expect(trackCalls.find((c) => c.src === B)?.chart).toBe('onScreen')
    expect(trackCalls.find((c) => c.src === C)?.chart).toBe('p3')
  })

  it('keeps a valid pick for the neighbour chart', async () => {
    const online = ref(true)
    const seen: Array<{ src: string; chart?: string }> = []
    const setlist = setlistOf(
      [
        { id: 's1', source: A },
        { id: 's2', chartId: 'p1', source: B },
      ],
      0,
    )
    useAudioPrefetch({
      setlist: setlist as never,
      prefetchAll: () => false,
      hostSource: () => A,
      screenChartId: () => '',
      chartPicked: ((id: string, programmed: string) =>
        id === 's2' && programmed === 'p1' ? 'myPick' : undefined) as never,
      choice: ref(null),
      openingTrackOf: ((src: string, chart?: string) => {
        seen.push({ src, chart })
        return { group: '', name: 'Cantado', url: 'https://cdn.sda/x.m4a' }
      }) as never,
      probeUrls: (async () => {}) as never,
      online: online as never,
    } as never)
    await flushPromises()
    const forS2 = seen.find((s) => s.src === B)
    expect(forS2?.chart).toBe('myPick')
  })

  it('drops the pick when the programmed chart changed', async () => {
    const online = ref(true)
    const seen: Array<{ src: string; chart?: string }> = []
    const pickCalls: Array<[string, string]> = []
    const setlist = setlistOf(
      [
        { id: 's1', source: A },
        { id: 's2', chartId: 'p2', source: B },
      ],
      0,
    )
    useAudioPrefetch({
      setlist: setlist as never,
      prefetchAll: () => false,
      hostSource: () => A,
      screenChartId: () => '',
      chartPicked: ((id: string, programmed: string) => {
        pickCalls.push([id, programmed])
        // The musician's stored pick was made under program p1; the host
        // drops it once the program is p2, so only p1 still resolves.
        if (id === 's2' && programmed === 'p1') return 'stalePick'
        return undefined
      }) as never,
      choice: ref(null),
      openingTrackOf: ((src: string, chart?: string) => {
        seen.push({ src, chart })
        return { group: '', name: 'Cantado', url: 'https://cdn.sda/x.m4a' }
      }) as never,
      probeUrls: (async () => {}) as never,
      online: online as never,
    } as never)
    await flushPromises()
    // The wiring must hand the current program to the host: with the old
    // single-argument call the stub would see `undefined` and the drop rule
    // inside the stub would hide the defect.
    expect(pickCalls).toContainEqual(['s2', 'p2'])
    const forS2 = seen.find((s) => s.src === B)
    expect(forS2?.chart).toBe('p2')
  })

  it('picking a track re-runs the fill', async () => {
    const online = ref(true)
    const choice = ref<{ group: string; name: string } | null>(null)
    const setlist = setlistOf([{ id: 's1', source: A }], 0)
    useAudioPrefetch({
      setlist: setlist as never,
      prefetchAll: () => false,
      hostSource: () => A,
      screenChartId: () => '',
      chartPicked: () => undefined,
      choice: choice as never,
      openingTrackOf: (() => ({
        group: 'Referência',
        name: 'Cantado',
        url: 'https://cdn.sda/a-cantado.m4a',
      })) as never,
      probeUrls: (async () => {}) as never,
      online: online as never,
    } as never)
    await flushPromises()
    const first = mockedFill.mock.calls.length
    expect(first).toBeGreaterThan(0)
    choice.value = { group: 'Com guia', name: 'Piano' }
    await flushPromises()
    expect(mockedFill.mock.calls.length).toBeGreaterThan(first)
  })

  it('prefetchAll targets every song', async () => {
    const online = ref(true)
    const seenSrc = new Set<string>()
    const setlist = setlistOf(
      [
        { id: 's1', source: A },
        { id: 's2', source: B },
        { id: 's3', source: C },
        { id: 's4', source: D },
      ],
      0,
    )
    useAudioPrefetch({
      setlist: setlist as never,
      prefetchAll: () => true,
      hostSource: () => A,
      screenChartId: () => '',
      chartPicked: () => undefined,
      choice: ref(null),
      openingTrackOf: ((src: string) => {
        seenSrc.add(src)
        return { group: '', name: 'Cantado', url: 'https://cdn.sda/x.m4a' }
      }) as never,
      probeUrls: (async () => {}) as never,
      online: online as never,
    } as never)
    await flushPromises()
    expect(seenSrc.has(A)).toBe(true)
    expect(seenSrc.has(B)).toBe(true)
    expect(seenSrc.has(C)).toBe(true)
    expect(seenSrc.has(D)).toBe(true)
  })
})
