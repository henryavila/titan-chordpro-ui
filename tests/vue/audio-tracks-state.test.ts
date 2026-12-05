import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import { AUDIO_TRACK_CHOICE_KEY, audioPinStorageKey } from '../../src/core/index'
import { useAudioTracks } from '../../src/vue/use/useAudioTracks'
import { createAudioPinStore, type AudioPinStore } from '../../src/vue/use/audio-pin'

const CANTADO = 'https://cdn.sda/cantado.m4a'
const PLAYBACK = 'https://cdn.sda/playback.m4a'
const PIANO_GUIA = 'https://cdn.sda/piano-guia.m4a'
const PIANO_SOLO = 'https://cdn.sda/piano-solo.m4a'
const VIOLAO = 'https://cdn.sda/violao.m4a'

function choOf(rows: Array<[string, string, string]>): string {
  return [
    '{title:Nasce}',
    ...rows.map(([g, n, u]) => `{x_titan_audio_track: ${g} | ${n} | ${u}}`),
    '[G]x///',
  ].join('\n')
}

const SONG_PIANO = choOf([
  ['Referência', 'Cantado', CANTADO],
  ['Referência', 'Playback', PLAYBACK],
  ['Com guia', 'Piano', PIANO_GUIA],
])
const SONG_OTHER_PIANO = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/outro-cantado.m4a'],
  ['Com guia', 'Piano', 'https://cdn.sda/outro-piano.m4a'],
])
const SONG_NO_PIANO = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/terceiro-cantado.m4a'],
  ['Só instrumento', 'Violão', VIOLAO],
])
const SONG_SAME_NAME_OTHER_GROUP = choOf([
  ['Referência', 'Cantado', 'https://cdn.sda/quarto-cantado.m4a'],
  ['Só instrumento', 'Piano', PIANO_SOLO],
])
const LEGACY = [
  '{title:Antiga}',
  `{x_titan_audio_sung:${CANTADO}}`,
  `{x_titan_audio_playback:${PLAYBACK}}`,
  '[G]x///',
].join('\n')

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      data.set(k, String(v))
    },
    removeItem: (k: string) => {
      data.delete(k)
    },
    clear: () => data.clear(),
  } as Storage
}

type Stored = { body: ArrayBuffer; type: string; status: number }

function installCaches() {
  const buckets = new Map<string, Map<string, Stored>>()
  const cachesLike = {
    open: vi.fn(async (name: string) => {
      const store = buckets.get(name) ?? new Map<string, Stored>()
      buckets.set(name, store)
      return {
        match: async (req: RequestInfo) => {
          const hit = store.get(typeof req === 'string' ? req : req.url)
          if (!hit) return undefined
          return new Response(hit.body.slice(0), {
            status: hit.status,
            headers: { 'Content-Type': hit.type },
          })
        },
        put: async (req: RequestInfo, res: Response) => {
          const key = typeof req === 'string' ? req : req.url
          store.set(key, {
            body: await res.arrayBuffer(),
            type: res.headers.get('Content-Type') || 'application/octet-stream',
            status: res.status,
          })
        },
        delete: async (req: RequestInfo) => {
          store.delete(typeof req === 'string' ? req : req.url)
        },
      }
    }),
  }
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: cachesLike })
  return buckets
}

function putIn(buckets: Map<string, Map<string, Stored>>, bucket: string, url: string, bytes = 8) {
  let store = buckets.get(bucket)
  if (!store) {
    store = new Map()
    buckets.set(bucket, store)
  }
  store.set(url, { body: new Uint8Array(bytes).buffer as ArrayBuffer, type: 'audio/mp4', status: 200 })
}

function pinFor(storage: Storage, songId: string, group: string, name: string, url: string) {
  storage.setItem(
    audioPinStorageKey(songId),
    JSON.stringify({
      key: JSON.stringify([group, name]),
      group,
      name,
      url,
      bytes: 8,
      at: Date.now(),
    }),
  )
}

const mounted: ReturnType<typeof mount>[] = []

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  Reflect.deleteProperty(globalThis, 'caches')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function hookOf(opts: { source: string; songId: string; online?: boolean; pin: AudioPinStore }) {
  const source = ref(opts.source)
  const songId = ref(opts.songId)
  const online = ref(opts.online ?? true)
  let api!: ReturnType<typeof useAudioTracks>
  const Host = defineComponent({
    setup() {
      api = useAudioTracks({ source, songId, online, pin: opts.pin })
      return () => null
    },
  })
  const w = mount(Host)
  mounted.push(w)
  return { api, source, songId, online, w }
}

function pinOn(storage: Storage) {
  const buckets = installCaches()
  const pin = createAudioPinStore({
    storage,
    caches: globalThis.caches as unknown as CacheStorage,
  })
  return { buckets, pin }
}

describe('useAudioTracks', () => {
  it('opens the first track when nothing was chosen', async () => {
    const { api } = hookOf({ source: SONG_PIANO, songId: 's1', pin: pinOn(memoryStorage()).pin })
    await flushPromises()
    expect(api.tracks.value.map((t) => t.name)).toEqual(['Cantado', 'Playback', 'Piano'])
    expect(api.track.value).toMatchObject({ group: 'Referência', name: 'Cantado' })
    expect(api.labelText.value).toBe('Cantado')
  })

  it('reads old charts as Cantado and Playback in a nameless group', async () => {
    const { api } = hookOf({ source: LEGACY, songId: 's1', pin: pinOn(memoryStorage()).pin })
    await flushPromises()
    expect(api.tracks.value).toEqual([
      { group: '', name: 'Cantado', url: CANTADO },
      { group: '', name: 'Playback', url: PLAYBACK },
    ])
    expect(api.track.value).toMatchObject({ name: 'Cantado' })
    expect(api.labelText.value).toBe('Cantado')
  })

  it('keeps the musician track from song to song (G2)', async () => {
    const { api, source } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      pin: pinOn(memoryStorage()).pin,
    })
    await flushPromises()
    api.select(api.tracks.value.find((t) => t.name === 'Piano')!)
    expect(api.track.value).toMatchObject({ group: 'Com guia', name: 'Piano' })
    expect(api.labelText.value).toBe('Piano')

    source.value = SONG_OTHER_PIANO
    await flushPromises()
    expect(api.track.value).toMatchObject({
      group: 'Com guia',
      name: 'Piano',
      url: 'https://cdn.sda/outro-piano.m4a',
    })

    source.value = SONG_NO_PIANO
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })

    source.value = SONG_PIANO
    await flushPromises()
    expect(api.track.value).toMatchObject({ group: 'Com guia', name: 'Piano' })
  })

  it('a same name in another group does not keep the track', async () => {
    const { api, source } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      pin: pinOn(memoryStorage()).pin,
    })
    await flushPromises()
    api.select(api.tracks.value.find((t) => t.name === 'Piano')!)
    source.value = SONG_SAME_NAME_OTHER_GROUP
    await flushPromises()
    expect(api.track.value).toMatchObject({ group: 'Referência', name: 'Cantado' })
  })

  it('stores the choice only when the musician picks a track', async () => {
    const storage = memoryStorage()
    const { api, source } = hookOf({ source: SONG_PIANO, songId: 's1', pin: pinOn(storage).pin })
    await flushPromises()
    expect(storage.getItem(AUDIO_TRACK_CHOICE_KEY)).toBeNull()

    source.value = SONG_OTHER_PIANO
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })
    expect(storage.getItem(AUDIO_TRACK_CHOICE_KEY)).toBeNull()

    source.value = SONG_PIANO
    await flushPromises()
    api.select(api.tracks.value.find((t) => t.name === 'Piano')!)
    expect(storage.getItem(AUDIO_TRACK_CHOICE_KEY)).toBe(
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
  })

  it('reads the stored choice back when the player mounts', async () => {
    const storage = memoryStorage()
    storage.setItem(
      AUDIO_TRACK_CHOICE_KEY,
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
    const { api } = hookOf({ source: SONG_PIANO, songId: 's9', pin: pinOn(storage).pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ group: 'Com guia', name: 'Piano' })
  })

  it('offline opens the kept file when the chosen track cannot play', async () => {
    const storage = memoryStorage()
    pinFor(storage, 's1', '', 'Playback', PLAYBACK)
    const { api, online } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      online: true,
      pin: pinOn(storage).pin,
    })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })

    online.value = false
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Playback', url: PLAYBACK })
  })

  it('offline prefers the pinned track over the first playable one', async () => {
    const storage = memoryStorage()
    pinFor(storage, 's1', 'Referência', 'Playback', PLAYBACK)
    const { buckets, pin } = pinOn(storage)
    putIn(buckets, 'titan-chordpro-audio-ref-v1', CANTADO)
    const { api, online } = hookOf({ source: SONG_PIANO, songId: 's1', online: true, pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })

    online.value = false
    await flushPromises()
    // Both Cantado (cached) and Playback (kept) can play: the kept file wins.
    expect(api.track.value).toMatchObject({ name: 'Playback', url: PLAYBACK })
  })

  it('re-probes the automatic cache when going offline', async () => {
    const storage = memoryStorage()
    const { buckets, pin } = pinOn(storage)
    const { api, online } = hookOf({ source: SONG_PIANO, songId: 's1', online: true, pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })

    // The file lands in the automatic bucket after the first probe ran.
    putIn(buckets, 'titan-chordpro-audio-ref-v1', PLAYBACK)
    online.value = false
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Playback', url: PLAYBACK })
  })

  it('offline opens a cached track without marking it as kept', async () => {
    const storage = memoryStorage()
    const { buckets, pin } = pinOn(storage)
    putIn(buckets, 'titan-chordpro-audio-ref-v1', PLAYBACK)
    const { api, online } = hookOf({ source: SONG_PIANO, songId: 's1', online: true, pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })

    online.value = false
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Playback', url: PLAYBACK })
    expect(pin.record('s1')).toBeNull()
  })

  it('offline opens nothing when no track can play', async () => {
    const { api, online } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      online: true,
      pin: pinOn(memoryStorage()).pin,
    })
    await flushPromises()
    online.value = false
    await flushPromises()
    expect(api.track.value).toBeNull()
    expect(api.labelText.value).toBe('')
  })

  it('openingTrackOf follows the current choice for any chart source', async () => {
    const { api } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      pin: pinOn(memoryStorage()).pin,
    })
    await flushPromises()
    expect(api.openingTrackOf(SONG_OTHER_PIANO)).toMatchObject({ name: 'Cantado' })
    api.select(api.tracks.value.find((t) => t.name === 'Piano')!)
    expect(api.openingTrackOf(SONG_OTHER_PIANO)).toMatchObject({
      group: 'Com guia',
      name: 'Piano',
    })
    expect(api.openingTrackOf(SONG_NO_PIANO)).toMatchObject({ name: 'Cantado' })
  })

  it('exposes the stored choice so prefetch can follow a pick', async () => {
    const { api } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      pin: pinOn(memoryStorage()).pin,
    })
    await flushPromises()
    expect(api.choice.value).toBeNull()
    api.select(api.tracks.value.find((t) => t.name === 'Piano')!)
    expect(api.choice.value).toEqual({ group: 'Com guia', name: 'Piano' })
  })

  it('openingTrackOf reads one chart, not every chart of the file mixed', async () => {
    const multi = [
      '{start_of_x_chart:a}',
      '{title:Versão A}',
      '{x_titan_audio_track: Com guia | Piano | https://cdn.sda/piano-a.m4a}',
      '[G]x///',
      '{end_of_x_chart}',
      '{start_of_x_chart:b}',
      '{title:Versão B}',
      '{x_titan_audio_track: Com guia | Piano | https://cdn.sda/piano-b.m4a}',
      '[G]x///',
      '{end_of_x_chart}',
    ].join('\n')
    const storage = memoryStorage()
    storage.setItem(
      AUDIO_TRACK_CHOICE_KEY,
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
    const { api } = hookOf({ source: SONG_PIANO, songId: 's1', pin: pinOn(storage).pin })
    await flushPromises()
    expect(api.openingTrackOf(multi, 'a')).toMatchObject({ url: 'https://cdn.sda/piano-a.m4a' })
    expect(api.openingTrackOf(multi, 'b')).toMatchObject({ url: 'https://cdn.sda/piano-b.m4a' })
    expect(api.openingTrackOf(multi)).toMatchObject({ url: 'https://cdn.sda/piano-a.m4a' })
  })

  it('switching song offline keeps a pre-warmed cached track without a gap', async () => {
    const storage = memoryStorage()
    storage.setItem(
      AUDIO_TRACK_CHOICE_KEY,
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
    const { buckets, pin } = pinOn(storage)
    const { api, source, songId, online } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      online: true,
      pin,
    })
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: PIANO_GUIA })

    // Prefetch confirmed the neighbour file while it was still a neighbour.
    putIn(buckets, 'titan-chordpro-audio-ref-v1', 'https://cdn.sda/outro-piano.m4a')
    await api.probeUrls(['https://cdn.sda/outro-piano.m4a'])
    online.value = false
    await flushPromises()

    source.value = SONG_OTHER_PIANO
    songId.value = 's2'
    // No async gap: the track is already known-cached, so the player never sees null.
    expect(api.track.value).toMatchObject({ url: 'https://cdn.sda/outro-piano.m4a' })
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: 'https://cdn.sda/outro-piano.m4a' })
  })

  it('offline song change to a cached next track never shows null while probing', async () => {
    const storage = memoryStorage()
    storage.setItem(
      AUDIO_TRACK_CHOICE_KEY,
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
    const { buckets, pin } = pinOn(storage)
    const { api, source, songId, online } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      online: true,
      pin,
    })
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: PIANO_GUIA })

    // The next song's file is in the automatic bucket, but nobody probed it yet.
    putIn(buckets, 'titan-chordpro-audio-ref-v1', 'https://cdn.sda/outro-piano.m4a')
    online.value = false
    await flushPromises()

    source.value = SONG_OTHER_PIANO
    songId.value = 's2'
    // The probe of the new list is still in flight: the unknown track counts
    // as playable, so the selection never passes through null.
    expect(api.track.value).not.toBeNull()
    expect(api.track.value).toMatchObject({ name: 'Piano' })
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: 'https://cdn.sda/outro-piano.m4a' })
  })

  it('offline song change with nothing playable turns null only after the probe', async () => {
    const storage = memoryStorage()
    storage.setItem(
      AUDIO_TRACK_CHOICE_KEY,
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
    const { buckets, pin } = pinOn(storage)
    putIn(buckets, 'titan-chordpro-audio-ref-v1', PIANO_GUIA)
    const { api, source, songId, online } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      online: true,
      pin,
    })
    await flushPromises()
    online.value = false
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: PIANO_GUIA })

    const NOWHERE = choOf([
      ['Referência', 'Cantado', 'https://cdn.sda/nowhere-cantado.m4a'],
      ['Com guia', 'Piano', 'https://cdn.sda/nowhere-piano.m4a'],
    ])
    source.value = NOWHERE
    songId.value = 's2'
    // Still probing the new list: unknown counts as playable, so no null yet.
    expect(api.track.value).not.toBeNull()
    await flushPromises()
    expect(api.track.value).toBeNull()
    expect(api.labelText.value).toBe('')
  })

  it('offline song change prefers a known cached track over a known absent chosen one', async () => {
    const storage = memoryStorage()
    storage.setItem(
      AUDIO_TRACK_CHOICE_KEY,
      JSON.stringify({ group: 'Com guia', name: 'Piano' }),
    )
    const { buckets, pin } = pinOn(storage)
    const { api, source, songId, online } = hookOf({
      source: SONG_PIANO,
      songId: 's1',
      online: true,
      pin,
    })
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: PIANO_GUIA })

    // Only the fallback of the next song is in the automatic bucket.
    putIn(buckets, 'titan-chordpro-audio-ref-v1', 'https://cdn.sda/outro-cantado.m4a')
    online.value = false
    await flushPromises()
    // Prefetch confirmed the neighbour list: the chosen Piano is known
    // absent, the Cantado is known cached.
    await api.probeUrls([
      'https://cdn.sda/outro-cantado.m4a',
      'https://cdn.sda/outro-piano.m4a',
    ])

    source.value = SONG_OTHER_PIANO
    songId.value = 's2'
    // The second probe is still in flight, but the choice is already known:
    // the cached Cantado wins immediately over the absent chosen Piano.
    expect(api.track.value).toMatchObject({ url: 'https://cdn.sda/outro-cantado.m4a' })
    await flushPromises()
    expect(api.track.value).toMatchObject({ url: 'https://cdn.sda/outro-cantado.m4a' })
  })

  it('shows the group only when another group repeats the name', async () => {
    const two = choOf([
      ['Com guia', 'Piano', PIANO_GUIA],
      ['Só instrumento', 'Piano', PIANO_SOLO],
    ])
    const { api } = hookOf({ source: two, songId: 's1', pin: pinOn(memoryStorage()).pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ group: 'Com guia', name: 'Piano' })
    expect(api.label.value).toEqual({ name: 'Piano', group: 'Com guia' })
    expect(api.labelText.value).toBe('Piano · Com guia')
  })

  it('cacheMatch reads the kept bucket before the automatic cache', async () => {
    const storage = memoryStorage()
    const { buckets, pin } = pinOn(storage)
    pinFor(storage, 's1', 'Com guia', 'Piano', PIANO_GUIA)
    putIn(buckets, 'titan-chordpro-audio-pinned-v1', PIANO_GUIA, 7)
    putIn(buckets, 'titan-chordpro-audio-ref-v1', PIANO_GUIA, 9)
    putIn(buckets, 'titan-chordpro-audio-ref-v1', VIOLAO, 5)
    const { api } = hookOf({ source: SONG_PIANO, songId: 's1', pin })
    await flushPromises()
    expect((await api.cacheMatch(PIANO_GUIA))?.size).toBe(7)
    expect((await api.cacheMatch(VIOLAO))?.size).toBe(5)
    expect(await api.cacheMatch('https://cdn.sda/missing.m4a')).toBeNull()
  })
})
