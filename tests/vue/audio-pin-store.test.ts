import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AUDIO_PIN_CACHE_NAME,
  audioPinStorageKey,
  type AudioTrack,
} from '../../src/core/index'
import { createAudioPinStore } from '../../src/vue/use/audio-pin'

type Stored = { body: ArrayBuffer; type: string; status: number }
type Store = Map<string, Stored>

const REF_BUCKET = 'titan-chordpro-audio-ref-v1'

function keyOf(req: RequestInfo): string {
  return typeof req === 'string' ? req : req.url
}

function installCaches(opts: { failPut?: (url: string) => Error | null } = {}) {
  const buckets = new Map<string, Store>()
  const putCalls: string[] = []
  const cachesLike = {
    open: vi.fn(async (name: string) => {
      const store = buckets.get(name) ?? new Map<string, Stored>()
      buckets.set(name, store)
      return {
        match: async (req: RequestInfo) => {
          const hit = store.get(keyOf(req))
          if (!hit) return undefined
          return new Response(hit.body.slice(0), {
            status: hit.status,
            headers: { 'Content-Type': hit.type },
          })
        },
        put: async (req: RequestInfo, res: Response) => {
          const url = keyOf(req)
          putCalls.push(url)
          const err = opts.failPut?.(url)
          if (err) throw err
          store.set(url, {
            body: await res.arrayBuffer(),
            type: res.headers.get('Content-Type') || 'application/octet-stream',
            status: res.status,
          })
        },
        delete: async (req: RequestInfo) => store.delete(keyOf(req)),
      }
    }),
  }
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: cachesLike })
  return { buckets, cachesLike, putCalls }
}

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  const storage = {
    get length() {
      return data.size
    },
    key(i: number) {
      return [...data.keys()][i] ?? null
    },
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      data.set(k, String(v))
    },
    removeItem: (k: string) => {
      data.delete(k)
    },
    clear: () => data.clear(),
    _data: data,
  }
  return storage as unknown as Storage & { _data: Map<string, string> }
}

function streamResponse(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(ctrl) {
        for (const c of chunks) ctrl.enqueue(c)
        ctrl.close()
      },
    }),
    { status: 200, headers },
  )
}

function fetchOf(body: Uint8Array, headers: Record<string, string> = {}) {
  const type = headers['Content-Type'] ?? 'audio/mp4'
  return vi.fn(async () => streamResponse([body], { 'Content-Type': type, ...headers }))
}

/** O segundo pedaço só sai quando o teste mandar, para segurar o baixar no meio. */
function gatedFetch(total: number, headers: Record<string, string> = {}) {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const firstSize = Math.max(1, Math.floor(total / 4))
  const first = new Uint8Array(firstSize).fill(1)
  const restSize = total - firstSize
  const rest = [new Uint8Array(restSize).fill(2)]
  const fetchMock = vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
    const signal = init?.signal
    const stream = new ReadableStream<Uint8Array>({
      async start(ctrl) {
        const abort = () => {
          try {
            ctrl.error(new DOMException('The operation was aborted.', 'AbortError'))
          } catch {
            /* já fechou */
          }
        }
        if (signal?.aborted) {
          abort()
          return
        }
        signal?.addEventListener(
          'abort',
          () => {
            abort()
            release()
          },
          { once: true },
        )
        ctrl.enqueue(first)
        await gate
        if (signal?.aborted) return
        for (const c of rest) ctrl.enqueue(c)
        ctrl.close()
      },
    })
    return new Response(stream, { status: 200, headers })
  })
  return { fetchMock, release }
}

const TRACK_A: AudioTrack = { group: 'Referência', name: 'Cantado', url: 'https://cdn/a.m4a?h=1' }
const TRACK_B: AudioTrack = { group: 'Referência', name: 'Playback', url: 'https://cdn/b.m4a?h=1' }

function quotaError() {
  const err = new Error('quota') as Error & { name: string }
  err.name = 'QuotaExceededError'
  return err
}

function depsOf(o: {
  fetchMock: ReturnType<typeof vi.fn>
  storage?: Storage
  persist?: ReturnType<typeof vi.fn>
  failPut?: (url: string) => Error | null
}) {
  const { buckets, putCalls } = installCaches({ failPut: o.failPut })
  const storage = o.storage ?? makeStorage()
  const persist = o.persist ?? vi.fn(async () => true)
  const store = createAudioPinStore({
    caches: globalThis.caches as unknown as CacheStorage,
    storage,
    fetch: o.fetchMock as unknown as typeof fetch,
    persist: persist as unknown as () => Promise<boolean>,
  })
  return { store, buckets, storage, persist, putCalls }
}

function storeWith(o: {
  storage: Storage
  fetchMock: ReturnType<typeof vi.fn>
  persist?: ReturnType<typeof vi.fn>
}) {
  const persist = o.persist ?? vi.fn(async () => true)
  return createAudioPinStore({
    caches: globalThis.caches as unknown as CacheStorage,
    storage: o.storage,
    fetch: o.fetchMock as unknown as typeof fetch,
    persist: persist as unknown as () => Promise<boolean>,
  })
}

async function pinnedBody(buckets: Map<string, Store>, url: string) {
  return buckets.get(AUDIO_PIN_CACHE_NAME)?.get(url)?.body ?? null
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'caches')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('guardar a faixa no aparelho', () => {
  it('guarda com progresso crescente até 1 quando o tamanho é conhecido', async () => {
    const total = 100
    const seen: (number | null)[] = []
    const { store, buckets } = depsOf({
      fetchMock: fetchOf(new Uint8Array(total).fill(7), { 'Content-Length': String(total) }),
    })
    const res = await store.keep('mus-1', { ...TRACK_A }, { onProgress: (f) => seen.push(f) })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.record.bytes).toBe(total)
    expect(res.record.url).toBe(TRACK_A.url)
    expect(res.replaced).toBeNull()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((f) => typeof f === 'number')).toBe(true)
    const nums = seen as number[]
    for (let i = 1; i < nums.length; i++) expect(nums[i]! >= nums[i - 1]!).toBe(true)
    expect(nums[nums.length - 1]).toBe(1)
    expect(await pinnedBody(buckets, TRACK_A.url)).not.toBeNull()
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.check('mus-1')).toBe('ok')
    expect(buckets.has(REF_BUCKET)).toBe(false)
  })

  it('avisa null quando o tamanho é desconhecido', async () => {
    const seen: (number | null)[] = []
    const body = new Uint8Array(60).fill(3)
    const { store } = depsOf({ fetchMock: fetchOf(body) })
    const res = await store.keep('mus-1', TRACK_A, { onProgress: (f) => seen.push(f) })
    expect(res.ok).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((f) => f === null)).toBe(true)
  })

  it('troca B por A só depois de B pronto: A fica até lá', async () => {
    const { store, buckets, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)

    const total = 100
    const { fetchMock, release } = gatedFetch(total, { 'Content-Length': String(total) })
    const storeB = storeWith({ storage, fetchMock })
    const pending = storeB.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    // B ainda baixando: o arquivo de A continua no balde.
    expect(await pinnedBody(buckets, TRACK_A.url)).not.toBeNull()
    release()
    const done = await pending
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(done.replaced?.url).toBe(TRACK_A.url)
    expect(await pinnedBody(buckets, TRACK_A.url)).toBeNull()
    expect(await pinnedBody(buckets, TRACK_B.url)).not.toBeNull()
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
  })

  it('B com 500 mantém A guardada', async () => {
    const { store, storage } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const failing = storeWith({
      storage,
      fetchMock: vi.fn(async () => new Response('erro', { status: 500 })),
    })
    const res = await failing.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'fail' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('B com erro de rede mantém A guardada', async () => {
    const { store, storage } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const failing = storeWith({
      storage,
      fetchMock: vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    })
    const res = await failing.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'fail' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('B cancelada pelo sinal mantém A guardada', async () => {
    const { store, storage } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const { fetchMock, release } = gatedFetch(100, { 'Content-Length': '100' })
    const ctrl = new AbortController()
    const storeB = storeWith({ storage, fetchMock })
    const pending = storeB.keep('mus-1', TRACK_B, { signal: ctrl.signal })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    ctrl.abort()
    release()
    await expect(pending).resolves.toEqual({ ok: false, reason: 'aborted' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('cancel(songId) mantém A guardada', async () => {
    const { store, storage } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const { fetchMock, release } = gatedFetch(100, { 'Content-Length': '100' })
    const storeB = storeWith({ storage, fetchMock })
    const pending = storeB.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    storeB.cancel('mus-1')
    release()
    await expect(pending).resolves.toEqual({ ok: false, reason: 'aborted' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
  })

  it('um segundo guardar da mesma música cancela o primeiro', async () => {
    const storage = makeStorage()
    installCaches()
    const firstGate = gatedFetch(100, { 'Content-Length': '100' })
    const store1 = storeWith({ storage, fetchMock: firstGate.fetchMock })
    const store2 = storeWith({
      storage,
      fetchMock: fetchOf(new Uint8Array(20).fill(9), { 'Content-Length': '20' }),
    })
    const slow = store1.keep('mus-1', TRACK_A)
    await vi.waitFor(() => expect(firstGate.fetchMock).toHaveBeenCalled())
    const fast = store2.keep('mus-1', TRACK_B)
    firstGate.release()
    await expect(slow).resolves.toEqual({ ok: false, reason: 'aborted' })
    const done = await fast
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(store1.record('mus-1')?.url).toBe(TRACK_B.url)
  })

  it('sem espaço mantém A guardada', async () => {
    const { store, storage } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    // O segundo balde faz o put da URL nova estourar a cota.
    const { buckets } = installCaches({ failPut: (url) => (url === TRACK_B.url ? quotaError() : null) })
    const limited = storeWith({
      storage,
      fetchMock: fetchOf(new Uint8Array(10).fill(2), { 'Content-Length': '10' }),
    })
    void buckets
    const res = await limited.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'space' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
  })

  it('guarda além dos tetos do cache automático sem tocar nele', async () => {
    const mega = 1024 * 1024
    const perSong = 21 * mega
    const fetchMock = vi.fn(async () =>
      streamResponse([new Uint8Array(perSong).fill(5)], {
        'Content-Length': String(perSong),
        'Content-Type': 'audio/mp4',
      }),
    )
    const { store, buckets } = depsOf({ fetchMock })
    const songs = ['m1', 'm2', 'm3', 'm4', 'm5']
    for (let i = 0; i < songs.length; i++) {
      const track: AudioTrack = { group: 'G', name: `F${i}`, url: `https://cdn/big-${i}.m4a?h=1` }
      const res = await store.keep(songs[i]!, track)
      expect(res.ok).toBe(true)
    }
    for (let i = 0; i < songs.length; i++) {
      expect(await store.match(`https://cdn/big-${i}.m4a?h=1`)).not.toBeNull()
      expect(await store.check(songs[i]!)).toBe('ok')
    }
    expect(buckets.has(REF_BUCKET)).toBe(false)
  }, 60000)

  it('duas músicas na mesma URL: tirar uma mantém o arquivo', async () => {
    const shared: AudioTrack = { group: 'Referência', name: 'Cantado', url: 'https://cdn/x.m4a?h=1' }
    const other: AudioTrack = { group: 'Referência', name: 'Cantado', url: 'https://cdn/x.m4a?h=1' }
    const { store } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', shared)).ok).toBe(true)
    expect((await store.keep('mus-2', other)).ok).toBe(true)
    await store.remove('mus-1')
    expect(store.record('mus-1')).toBeNull()
    expect(await store.match(shared.url)).not.toBeNull()
    expect(store.record('mus-2')?.url).toBe(shared.url)
    expect(await store.check('mus-2')).toBe('ok')
  })

  it('tirar apaga arquivo e registro', async () => {
    const { store } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    await store.remove('mus-1')
    expect(store.record('mus-1')).toBeNull()
    expect(await store.match(TRACK_A.url)).toBeNull()
    expect(await store.check('mus-1')).toBe('none')
  })

  it('check conta none, ok e missing', async () => {
    const { store, buckets } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect(await store.check('mus-1')).toBe('none')
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    expect(await store.check('mus-1')).toBe('ok')
    await buckets.get(AUDIO_PIN_CACHE_NAME)?.delete(TRACK_A.url)
    expect(await store.check('mus-1')).toBe('missing')
  })

  it('registro corrompido lê como nada', async () => {
    const storage = makeStorage({ [audioPinStorageKey('mus-1')]: 'quebrado{{{' })
    const { store } = depsOf({ fetchMock: fetchOf(new Uint8Array(1)), storage })
    expect(store.record('mus-1')).toBeNull()
    expect(await store.check('mus-1')).toBe('none')
  })

  it('sem songId nada é guardado', async () => {
    const fetchMock = fetchOf(new Uint8Array(10))
    const { store } = depsOf({ fetchMock })
    await expect(store.keep('', TRACK_A)).resolves.toEqual({ ok: false, reason: 'fail' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(store.record('')).toBeNull()
    expect(await store.check('')).toBe('none')
    await store.remove('')
  })

  it('sem caches e sem storage não joga erro', async () => {
    const store = createAudioPinStore({
      caches: null,
      storage: null,
      fetch: null,
      persist: null,
    })
    expect(store.record('mus-1')).toBeNull()
    expect(await store.match(TRACK_A.url)).toBeNull()
    expect(await store.check('mus-1')).toBe('none')
    expect(store.choice()).toBeNull()
    store.setChoice({ group: 'G', name: 'N' })
    await expect(store.keep('mus-1', TRACK_A)).resolves.toEqual({ ok: false, reason: 'fail' })
    store.cancel('mus-1')
    await store.remove('mus-1')
  })

  it('a escolha vai e volta do aparelho', () => {
    const storage = makeStorage()
    const { store } = depsOf({ fetchMock: fetchOf(new Uint8Array(1)), storage })
    expect(store.choice()).toBeNull()
    store.setChoice({ group: 'Com guia', name: 'Piano' })
    expect(store.choice()).toEqual({ group: 'Com guia', name: 'Piano' })
    storage.setItem('titan-chordpro:audio-track', 'lixo')
    expect(store.choice()).toBeNull()
  })

  it('pede persistência uma vez por loja', async () => {
    const persist = vi.fn(async () => true)
    const { store } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)), persist })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    expect((await store.keep('mus-2', TRACK_B)).ok).toBe(true)
    expect(persist).toHaveBeenCalledTimes(1)
  })
})
