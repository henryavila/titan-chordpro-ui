import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, ref } from 'vue'
import {
  AUDIO_TRACK_CHOICE_KEY,
  audioPinStorageKey,
  audioTrackKey,
  type AudioPinRecord,
  type AudioTrack,
} from '../../src/core/index'
import { useAudioTracks } from '../../src/vue/use/useAudioTracks'
import { createAudioPinStore, type AudioPinStore } from '../../src/vue/use/audio-pin'
import type { AudioPinKeepResult } from '../../src/vue/use/audio-pin'
import { useAudioPinView } from '../../src/vue/use/useAudioPinView'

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

  it('F01: offline after a replaced file keeps the chosen track via the old file', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const src = choOf([
      ['Referência', 'Cantado', CANTADO],
      ['Com guia', 'Piano', NEW_URL],
    ])
    const storage = memoryStorage()
    // The musician's track was replaced on the host: same key, new URL.
    // The old file is still on the device, the new one was never stored.
    pinFor(storage, 's1', 'Com guia', 'Piano', OLD_URL)
    storage.setItem(AUDIO_TRACK_CHOICE_KEY, JSON.stringify({ group: 'Com guia', name: 'Piano' }))
    const { buckets, pin } = pinOn(storage)
    // Any other track is cached: the player must not switch to it.
    putIn(buckets, 'titan-chordpro-audio-ref-v1', CANTADO)
    const { api, online } = hookOf({ source: src, songId: 's1', online: true, pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Piano', url: NEW_URL })

    online.value = false
    await flushPromises()
    // The unreachable new URL still shows: the old kept file covers it.
    expect(api.track.value).toMatchObject({ name: 'Piano', url: NEW_URL })

    // Tapping the replaced row switches back to it instead of staying away.
    api.select({ group: 'Referência', name: 'Cantado', url: CANTADO })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })
    api.select({ group: 'Com guia', name: 'Piano', url: NEW_URL })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Piano', url: NEW_URL })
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

  it('a track kept in the session still plays after going offline', async () => {
    const storage = memoryStorage()
    const { buckets, pin } = pinOn(storage)
    const { api, online } = hookOf({ source: SONG_PIANO, songId: 's1', online: true, pin })
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Cantado' })

    // The empty offline selection reads (and caches) the absent record.
    online.value = false
    await flushPromises()
    expect(api.track.value).toBeNull()
    online.value = true
    await flushPromises()

    // The keep lands in this session, after that first read of the record.
    pinFor(storage, 's1', 'Referência', 'Playback', PLAYBACK)
    putIn(buckets, 'titan-chordpro-audio-pinned-v1', PLAYBACK)
    online.value = false
    await flushPromises()
    expect(api.track.value).toMatchObject({ name: 'Playback', url: PLAYBACK })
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

  it('offline song change with nothing playable turns null only after the probe', async () => {    const storage = memoryStorage()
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

/** Controllable pin store: keeps resolve in the test's hands. */
type PendingKeep = {
  songId: string
  track: AudioTrack
  progress: ((f: number | null) => void) | undefined
  resolve: (r: AudioPinKeepResult) => void
}

function makeFakePin() {
  const records = new Map<string, AudioPinRecord>()
  const blobs = new Map<string, Blob>()
  let checkImpl: (songId: string) => Promise<'none' | 'ok' | 'missing'> = async (id) =>
    records.has(id) ? 'ok' : 'none'
  let autoKeep = true
  const pending: PendingKeep[] = []
  const cancelled: string[] = []
  const removed: string[] = []
  const keptCalls: Array<{ songId: string; track: AudioTrack }> = []

  function record(songId: string): AudioPinRecord | null {
    return records.get(songId) ?? null
  }

  const pin: AudioPinStore = {
    record,
    match: async (url: string) => {
      for (const rec of records.values()) {
        if (rec.url === url) return blobs.get(url) ?? new Blob([new Uint8Array(4)])
      }
      return blobs.get(url) ?? null
    },
    keep: (songId: string, track: AudioTrack, opts = {}) =>
      new Promise<AudioPinKeepResult>((resolve) => {
        keptCalls.push({ songId, track })
        const run = () => {
          if (autoKeep) {
            const previous = records.get(songId) ?? null
            const next: AudioPinRecord = {
              key: audioTrackKey(track),
              group: track.group,
              name: track.name,
              url: track.url,
              bytes: 8,
              at: Date.now(),
            }
            records.set(songId, next)
            blobs.set(track.url, new Blob([new Uint8Array(8)]))
            resolve({ ok: true, record: next, replaced: previous })
          } else {
            pending.push({
              songId,
              track,
              progress: opts.onProgress,
              resolve: (r: AudioPinKeepResult) => {
                if (r.ok) {
                  records.set(songId, r.record)
                  blobs.set(track.url, new Blob([new Uint8Array(8)]))
                }
                resolve(r)
              },
            })
          }
        }
        run()
      }),
    cancel: (songId: string) => {
      cancelled.push(songId)
      const i = pending.findIndex((p) => p.songId === songId)
      if (i >= 0) {
        const [p] = pending.splice(i, 1)
        p?.resolve({ ok: false, reason: 'aborted' })
      }
    },
    remove: async (songId: string) => {
      removed.push(songId)
      records.delete(songId)
    },
    check: (songId: string) => checkImpl(songId),
    choice: () => null,
    setChoice: () => {},
  }

  return {
    pin,
    records,
    blobs,
    pending,
    cancelled,
    removed,
    keptCalls,
    setCheck: (fn: (songId: string) => Promise<'none' | 'ok' | 'missing'>) => {
      checkImpl = fn
    },
    holdKeeps: () => {
      autoKeep = false
    },
    releaseKeeps: () => {
      autoKeep = true
    },
  }
}

const PIANO = { group: 'Com guia', name: 'Piano', url: PIANO_GUIA }
const PIANO_SOLO_TRACK = { group: 'Só instrumento', name: 'Piano', url: PIANO_SOLO }
const CANTADO_TRACK = { group: 'Referência', name: 'Cantado', url: CANTADO }

function pinViewOf(opts: {
  tracks?: AudioTrack[]
  track?: AudioTrack | null
  songId?: string
  online?: boolean
  fake?: ReturnType<typeof makeFakePin>
}) {
  const fake = opts.fake ?? makeFakePin()
  const tracks = ref(opts.tracks ?? [CANTADO_TRACK, PIANO])
  const track = ref<AudioTrack | null>(opts.track ?? PIANO)
  const songId = ref(opts.songId ?? 's1')
  const online = ref(opts.online ?? true)
  let api!: ReturnType<typeof useAudioPinView>
  const Host = defineComponent({
    setup() {
      api = useAudioPinView({ pin: fake.pin, songId, tracks, track, online })
      return () => null
    },
  })
  const w = mount(Host)
  mounted.push(w)
  return { api, tracks, track, songId, online, fake, w }
}

describe('useAudioPinView', () => {
  it('hides every pin affordance without song identity', async () => {
    const { api } = pinViewOf({ songId: '' })
    await flushPromises()
    expect(api.hasPin.value).toBe(false)
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.keptLabel.value).toBeNull()
    expect(api.busy.value).toBe(false)
  })

  it('keeps a track: none -> busy -> saved, and the card line names it', async () => {
    const { api, fake } = pinViewOf({})
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('none')
    fake.holdKeeps()
    const done = api.tap(PIANO)
    expect(api.statusOf(PIANO)).toBe('busy')
    expect(api.busy.value).toBe(true)
    fake.pending[0]!.progress?.(0.4)
    expect(api.progressOf(PIANO)).toBe(0.4)
    fake.pending[0]!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(PIANO),
        group: PIANO.group,
        name: PIANO.name,
        url: PIANO.url,
        bytes: 8,
        at: Date.now(),
      },
      replaced: null,
    })
    const res = await done
    expect(res).not.toBeNull()
    expect(res?.record.url).toBe(PIANO_GUIA)
    expect(api.statusOf(PIANO)).toBe('saved')
    expect(api.busy.value).toBe(false)
    expect(api.keptLabel.value).toBe('Piano')
  })

  it('cancels a running keep by tapping it again', async () => {
    const { api, fake } = pinViewOf({})
    await flushPromises()
    fake.holdKeeps()
    const done = api.tap(PIANO)
    expect(api.statusOf(PIANO)).toBe('busy')
    await api.tap(PIANO)
    expect(fake.cancelled).toEqual(['s1'])
    await done
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.busy.value).toBe(false)
  })

  it('removes the kept track by tapping the check', async () => {
    const { api, fake } = pinViewOf({})
    await flushPromises()
    await api.tap(PIANO)
    expect(api.statusOf(PIANO)).toBe('saved')
    await api.tap(PIANO)
    expect(fake.removed).toEqual(['s1'])
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.keptLabel.value).toBeNull()
  })

  it('a failed keep shows retry and keeps the previous track', async () => {
    const { api, fake } = pinViewOf({})
    await flushPromises()
    await api.tap(PIANO)
    expect(api.statusOf(PIANO)).toBe('saved')
    fake.holdKeeps()
    const done = api.tap(CANTADO_TRACK)
    expect(api.statusOf(CANTADO_TRACK)).toBe('busy')
    // While the new download runs, the previous kept track stays.
    expect(api.statusOf(PIANO)).toBe('saved')
    expect(api.keptLabel.value).toBe('Piano')
    fake.pending[0]!.resolve({ ok: false, reason: 'fail' })
    await done
    expect(api.statusOf(CANTADO_TRACK)).toBe('fail')
    expect(api.statusOf(PIANO)).toBe('saved')
    expect(api.keptLabel.value).toBe('Piano')
  })

  it('no space shows the warning footer and keeps the previous track', async () => {
    const { api, fake } = pinViewOf({})
    await flushPromises()
    await api.tap(PIANO)
    fake.holdKeeps()
    const done = api.tap(CANTADO_TRACK)
    fake.pending[0]!.resolve({ ok: false, reason: 'space' })
    await done
    expect(api.statusOf(CANTADO_TRACK)).toBe('space')
    expect(api.statusOf(PIANO)).toBe('saved')
    expect(api.foot.value).toBe('space')
  })

  it('swap resolves: the old track leaves only when the new one lands', async () => {
    const { api, fake } = pinViewOf({ tracks: [PIANO, PIANO_SOLO_TRACK], track: PIANO })
    await flushPromises()
    await api.tap(PIANO)
    expect(api.keptLabel.value).toBe('Piano · Com guia')
    fake.holdKeeps()
    const done = api.tap(PIANO_SOLO_TRACK)
    expect(api.statusOf(PIANO_SOLO_TRACK)).toBe('busy')
    expect(api.statusOf(PIANO)).toBe('saved')
    const next: AudioPinRecord = {
      key: audioTrackKey(PIANO_SOLO_TRACK),
      group: PIANO_SOLO_TRACK.group,
      name: PIANO_SOLO_TRACK.name,
      url: PIANO_SOLO_TRACK.url,
      bytes: 8,
      at: Date.now(),
    }
    fake.pending[0]!.resolve({ ok: true, record: next, replaced: fake.pin.record('s1') })
    const res = await done
    expect(res).not.toBeNull()
    expect(res?.replaced?.url).toBe(PIANO_GUIA)
    expect(api.statusOf(PIANO_SOLO_TRACK)).toBe('saved')
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.keptLabel.value).toBe('Piano · Só instrumento')
  })

  it('a missing file re-keeps in the background when online', async () => {
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(PIANO),
      group: PIANO.group,
      name: PIANO.name,
      url: PIANO.url,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    fake.holdKeeps()
    const { api } = pinViewOf({ fake })
    await flushPromises()
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('busy')
    expect(fake.keptCalls.some((c) => c.track.url === PIANO_GUIA)).toBe(true)
    fake.pending[0]!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(PIANO),
        group: PIANO.group,
        name: PIANO.name,
        url: PIANO.url,
        bytes: 8,
        at: Date.now(),
      },
      replaced: null,
    })
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('saved')
  })

  it('a missing file does not re-keep while offline', async () => {
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(PIANO),
      group: PIANO.group,
      name: PIANO.name,
      url: PIANO.url,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    const { api } = pinViewOf({ fake, online: false })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.length).toBe(0)
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.keptLabel.value).toBeNull()
  })

  it('a stale record re-keeps the new URL in the background when online', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(oldTrack),
      group: oldTrack.group,
      name: oldTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(OLD_URL, new Blob([new Uint8Array(6)]))
    fake.setCheck(async () => 'ok')
    fake.holdKeeps()
    const { api } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.some((c) => c.track.url === NEW_URL)).toBe(true)
    expect(api.statusOf(newTrack)).toBe('busy')
    fake.pending[0]!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(newTrack),
        group: newTrack.group,
        name: newTrack.name,
        url: NEW_URL,
        bytes: 8,
        at: Date.now(),
      },
      replaced: fake.pin.record('s1'),
    })
    await flushPromises()
    expect(api.statusOf(newTrack)).toBe('saved')
  })

  it('a stale record plays the old file while offline', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(oldTrack),
      group: oldTrack.group,
      name: oldTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(OLD_URL, new Blob([new Uint8Array(6)]))
    fake.setCheck(async () => 'ok')
    const { api } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack, online: false })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.length).toBe(0)
    expect(api.statusOf(newTrack)).toBe('saved')
    expect(api.coversOffline(newTrack)).toBe(true)
    expect(await api.matchFallback(NEW_URL)).not.toBeNull()
  })

  it('a file evicted while offline re-keeps when the network returns', async () => {
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(PIANO),
      group: PIANO.group,
      name: PIANO.name,
      url: PIANO.url,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    fake.holdKeeps()
    const { api, online } = pinViewOf({ fake, online: false })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.length).toBe(0)
    expect(api.statusOf(PIANO)).toBe('none')

    online.value = true
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.some((c) => c.track.url === PIANO_GUIA)).toBe(true)
    expect(api.statusOf(PIANO)).toBe('busy')
    fake.pending[0]!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(PIANO),
        group: PIANO.group,
        name: PIANO.name,
        url: PIANO.url,
        bytes: 8,
        at: Date.now(),
      },
      replaced: null,
    })
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('saved')
  })

  it('a stale file opened offline re-keeps the new URL when the network returns', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(oldTrack),
      group: oldTrack.group,
      name: oldTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(OLD_URL, new Blob([new Uint8Array(6)]))
    fake.setCheck(async () => 'ok')
    fake.holdKeeps()
    const { api, online } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack, online: false })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.length).toBe(0)
    expect(api.statusOf(newTrack)).toBe('saved')

    online.value = true
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.some((c) => c.track.url === NEW_URL)).toBe(true)
    expect(api.statusOf(newTrack)).toBe('busy')
  })

  it('online the player streams the new URL instead of the old kept file', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(newTrack),
      group: newTrack.group,
      name: newTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(OLD_URL, new Blob([new Uint8Array(6)]))
    fake.setCheck(async () => 'ok')
    fake.holdKeeps()
    const { api } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack, online: true })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.some((c) => c.track.url === NEW_URL)).toBe(true)
    expect(await api.matchFallback(NEW_URL)).toBeNull()
  })

  it('an evicted file is not shown as kept when its track left the list', async () => {
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(PIANO),
      group: PIANO.group,
      name: PIANO.name,
      url: PIANO.url,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    const { api } = pinViewOf({ fake, tracks: [CANTADO_TRACK], track: CANTADO_TRACK })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.length).toBe(0)
    expect(api.keptLabel.value).toBeNull()
    expect(api.statusOf(PIANO)).toBe('none')
  })

  it('an evicted stale file is not shown as kept while it re-keeps', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(oldTrack),
      group: oldTrack.group,
      name: oldTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    fake.holdKeeps()
    const { api } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack })
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.some((c) => c.track.url === NEW_URL)).toBe(true)
    expect(api.statusOf(newTrack)).toBe('busy')
    expect(api.keptLabel.value).toBeNull()
  })

  it('the no-space warning ignores error responses without a size', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('erro', { status: 500, headers: { 'Content-Length': '999' } })),
    )
    const { api, fake } = pinViewOf({})
    await flushPromises()
    fake.holdKeeps()
    const done = api.tap(PIANO)
    fake.pending[0]!.resolve({ ok: false, reason: 'space' })
    await done
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('space')
    expect(api.spaceBytes.value).toBeNull()
  })

  it('the no-space warning shows the size the server reports', async () => {
    const headCalls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string }) => {
        if (init?.method === 'HEAD') headCalls.push(url)
        return new Response('cheio', { status: 200, headers: { 'Content-Length': '7000000' } })
      }),
    )
    const { api, fake } = pinViewOf({})
    await flushPromises()
    fake.holdKeeps()
    const done = api.tap(PIANO)
    fake.pending[0]!.resolve({ ok: false, reason: 'space', total: 7000000 })
    await done
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('space')
    expect(api.spaceBytes.value).toBe(7000000)
    expect(headCalls).toEqual([])
  })

  it('a running keep belongs to its song and shows again on return', async () => {
    const { api, fake, songId } = pinViewOf({})
    await flushPromises()
    fake.holdKeeps()
    const done = api.tap(PIANO)
    expect(api.statusOf(PIANO)).toBe('busy')
    songId.value = 's2'
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.busy.value).toBe(false)
    expect(fake.cancelled).toEqual([])
    songId.value = 's1'
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('busy')
    fake.pending[0]!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(PIANO),
        group: PIANO.group,
        name: PIANO.name,
        url: PIANO.url,
        bytes: 8,
        at: Date.now(),
      },
      replaced: null,
    })
    await done
    expect(api.statusOf(PIANO)).toBe('saved')
  })

  it('a song change never keeps the previous song tracks under the new song', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s2', {
      key: audioTrackKey(newTrack),
      group: newTrack.group,
      name: newTrack.name,
      url: NEW_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(NEW_URL, new Blob([new Uint8Array(6)]))
    fake.holdKeeps()
    const { api, songId, tracks } = pinViewOf({
      fake,
      songId: 's1',
      tracks: [CANTADO_TRACK, oldTrack],
      track: oldTrack,
    })
    await flushPromises()
    await flushPromises()

    // The setlist id lands before the new tracks: a keep started from the
    // old list must be aborted once the new list arrives, before it stores
    // the wrong file under the new song.
    songId.value = 's2'
    await flushPromises()
    await flushPromises()
    expect(fake.keptCalls.some((c) => c.songId === 's2' && c.track.url === OLD_URL)).toBe(true)

    tracks.value = [CANTADO_TRACK, newTrack]
    await flushPromises()
    await flushPromises()
    expect(fake.pending.filter((p) => p.songId === 's2').length).toBe(0)
    expect(fake.pin.record('s2')?.url).toBe(NEW_URL)
    expect(api.statusOf(newTrack)).toBe('saved')
  })

  it('F04: lista vazia da música nova cancela a re-guarda vinda da anterior', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s2', {
      key: audioTrackKey(newTrack),
      group: newTrack.group,
      name: newTrack.name,
      url: NEW_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(NEW_URL, new Blob([new Uint8Array(6)]))
    fake.holdKeeps()
    const { songId, tracks, fake: f } = pinViewOf({
      fake,
      songId: 's1',
      tracks: [CANTADO_TRACK, oldTrack],
      track: oldTrack,
    })
    await flushPromises()
    await flushPromises()

    // O id novo chega com a lista velha: a re-guarda começa do arquivo errado.
    songId.value = 's2'
    await flushPromises()
    await flushPromises()
    expect(f.keptCalls.some((c) => c.songId === 's2' && c.track.url === OLD_URL)).toBe(true)
    expect(f.pending.filter((p) => p.songId === 's2').length).toBe(1)

    // A lista nova ainda está vazia (carregando): mesmo vazia, cancela,
    // senão o arquivo da música anterior cai na música nova.
    tracks.value = []
    await flushPromises()
    await flushPromises()
    expect(f.pending.filter((p) => p.songId === 's2').length).toBe(0)
    expect(f.cancelled).toContain('s2')
    expect(f.pin.record('s2')?.url).toBe(NEW_URL)
  })

  it('the footer reads rule, no-space, and offline', async () => {
    const { api, online, fake } = pinViewOf({})
    await flushPromises()
    expect(api.foot.value).toBe('rule')
    fake.holdKeeps()
    const done = api.tap(PIANO)
    fake.pending[0]!.resolve({ ok: false, reason: 'space' })
    await done
    expect(api.foot.value).toBe('space')
    online.value = false
    expect(api.foot.value).toBe('offline')
  })

  it('F07: sem espaço usa o tamanho do baixar e não faz HEAD', async () => {
    const headCalls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: { method?: string }) => {
        if (init?.method === 'HEAD') headCalls.push(url)
        return new Response('erro', { status: 500 })
      }),
    )
    const { api, fake } = pinViewOf({})
    await flushPromises()
    fake.holdKeeps()
    const done = api.tap(PIANO)
    fake.pending[0]!.resolve({ ok: false, reason: 'space', total: 7000000 })
    await done
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('space')
    expect(api.spaceBytes.value).toBe(7000000)
    expect(headCalls).toEqual([])
  })

  it('F07: sem espaço sem tamanho não mostra número', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('erro', { status: 500 })),
    )
    const { api, fake } = pinViewOf({})
    await flushPromises()
    fake.holdKeeps()
    const done = api.tap(PIANO)
    fake.pending[0]!.resolve({ ok: false, reason: 'space', total: null })
    await done
    await flushPromises()
    expect(api.spaceBytes.value).toBeNull()
  })

  it('F08: tirar a guardada na troca mantém o baixar novo até virar guardada', async () => {
    const { api, fake } = pinViewOf({ tracks: [PIANO, PIANO_SOLO_TRACK], track: PIANO })
    await flushPromises()
    await api.tap(PIANO)
    expect(api.statusOf(PIANO)).toBe('saved')
    fake.holdKeeps()
    const swap = api.tap(PIANO_SOLO_TRACK)
    expect(api.statusOf(PIANO_SOLO_TRACK)).toBe('busy')
    // Tira a guardada (A) enquanto B baixa: B continua, sem cancelar.
    await api.tap(PIANO)
    expect(fake.removed).toEqual(['s1'])
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.statusOf(PIANO_SOLO_TRACK)).toBe('busy')
    const next: AudioPinRecord = {
      key: audioTrackKey(PIANO_SOLO_TRACK),
      group: PIANO_SOLO_TRACK.group,
      name: PIANO_SOLO_TRACK.name,
      url: PIANO_SOLO_TRACK.url,
      bytes: 8,
      at: Date.now(),
    }
    // A anterior saiu antes de B chegar: B vira primeira guardada, sem Saiu.
    fake.records.delete('s1')
    fake.pending[0]!.resolve({ ok: true, record: next, replaced: null })
    const res = await swap
    expect(res?.replaced).toBeNull()
    expect(api.statusOf(PIANO_SOLO_TRACK)).toBe('saved')
    expect(api.statusOf(PIANO)).toBe('none')
    expect(api.keptLabel.value).toBe('Piano · Só instrumento')
  })

  it('F17: a re-guarda do fundo nunca aborta o guardar do músico', async () => {
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(PIANO),
      group: PIANO.group,
      name: PIANO.name,
      url: PIANO.url,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    fake.holdKeeps()
    // Começa sem rede: nada automático roda.
    const { api, online, tracks, fake: f } = pinViewOf({ fake, online: false })
    await flushPromises()
    await flushPromises()
    expect(f.keptCalls.length).toBe(0)
    // O músico começa a guardar outra faixa ainda sem rede? Sem rede não guarda;
    // liga a rede com o músico já ocupado: o fundo não pode entrar.
    const user = api.tap(CANTADO_TRACK)
    expect(api.statusOf(CANTADO_TRACK)).toBe('busy')
    online.value = true
    await flushPromises()
    await flushPromises()
    // O fundo (Piano evictado) não pode nem tentar enquanto o músico ocupa.
    expect(f.keptCalls.some((c) => c.track.url === PIANO_GUIA)).toBe(false)
    expect(api.statusOf(CANTADO_TRACK)).toBe('busy')
    f.pending.find((p) => p.track.url === CANTADO_TRACK.url)!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(CANTADO_TRACK),
        group: CANTADO_TRACK.group,
        name: CANTADO_TRACK.name,
        url: CANTADO_TRACK.url,
        bytes: 8,
        at: Date.now(),
      },
      replaced: null,
    })
    await user
    expect(api.statusOf(CANTADO_TRACK)).toBe('saved')
    void tracks
  })

  it('F18: lista vazia (editar) não joga fora a re-guarda do fundo', async () => {
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(PIANO),
      group: PIANO.group,
      name: PIANO.name,
      url: PIANO.url,
      bytes: 8,
      at: Date.now(),
    })
    fake.setCheck(async () => 'missing')
    fake.holdKeeps()
    const { api, tracks, fake: f } = pinViewOf({ fake })
    await flushPromises()
    await flushPromises()
    expect(api.statusOf(PIANO)).toBe('busy')
    expect(f.pending.length).toBe(1)
    // Entra em edição: a lista esvazia, a música e o arquivo são os mesmos.
    tracks.value = []
    await flushPromises()
    await flushPromises()
    expect(f.cancelled).toEqual([])
    expect(f.pending.length).toBe(1)
    expect(api.statusOf(PIANO)).toBe('busy')
  })

  it('F09: fundo sem espaço mantém a atual e não pede toque', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(newTrack),
      group: newTrack.group,
      name: newTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(OLD_URL, new Blob([new Uint8Array(6)]))
    fake.setCheck(async () => 'ok')
    fake.holdKeeps()
    const { api, fake: f } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack })
    await flushPromises()
    await flushPromises()
    expect(api.statusOf(newTrack)).toBe('busy')
    f.pending[0]!.resolve({ ok: false, reason: 'space', total: 7000000 })
    await flushPromises()
    expect(api.foot.value).toBe('space')
    expect(api.spaceBytes.value).toBe(7000000)
    expect(api.spaceRetainsKept.value).toBe(true)
    // A atual continua guardada: o toque tiraria a única cópia, então o pé
    // não pode pedir o toque.
    expect(api.statusOf(newTrack)).toBe('saved')
  })

  it('F19: sem rede depois da troca toca o arquivo velho guardado', async () => {
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    const fake = makeFakePin()
    fake.records.set('s1', {
      key: audioTrackKey(newTrack),
      group: newTrack.group,
      name: newTrack.name,
      url: OLD_URL,
      bytes: 8,
      at: Date.now(),
    })
    fake.blobs.set(OLD_URL, new Blob([new Uint8Array(6)]))
    fake.setCheck(async () => 'ok')
    fake.holdKeeps()
    const { api, online } = pinViewOf({ fake, tracks: [CANTADO_TRACK, newTrack], track: newTrack })
    await flushPromises()
    await flushPromises()
    // Online o novo baixa no fundo; o velho ainda cobre a faixa.
    expect(api.statusOf(newTrack)).toBe('busy')
    expect(api.coversOffline(newTrack)).toBe(true)
    online.value = false
    await flushPromises()
    expect(api.offlinePlayUrl(newTrack)).toBe(OLD_URL)
    expect(await api.matchFallback(NEW_URL)).not.toBeNull()
  })
})
