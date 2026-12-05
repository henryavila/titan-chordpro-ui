import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AUDIO_PIN_CACHE_NAME,
  audioPinStorageKey,
  audioTrackKey,
  type AudioTrack,
} from '../../src/core/index'
import { createAudioPinStore } from '../../src/vue/use/audio-pin'

type Stored = { body: ArrayBuffer; type: string; status: number }
type Store = Map<string, Stored>

const REF_BUCKET = 'titan-chordpro-audio-ref-v1'

/** Ganchos mutáveis: o teste muda o comportamento do balde no meio do caso. */
type CacheHooks = {
  failPut?: (url: string) => Error | null
  /** Segura o `put` dessa URL até a promessa resolver (simula `put` pendente). */
  gatePut?: (url: string) => Promise<void> | null
  /** Roda depois de gravar o arquivo no `put` (simula o vão antes do registro). */
  afterPut?: (url: string) => Promise<void> | void | null
  /** Segura a abertura nº `n` do balde até a promessa resolver. */
  gateOpen?: (n: number) => Promise<void> | null
}

function keyOf(req: RequestInfo): string {
  return typeof req === 'string' ? req : req.url
}

function installCaches(hooks: CacheHooks = {}) {
  const buckets = new Map<string, Store>()
  const putCalls: string[] = []
  const openCalls: string[] = []
  const cachesLike = {
    open: vi.fn(async (name: string) => {
      openCalls.push(name)
      const gate = hooks.gateOpen?.(openCalls.length)
      if (gate) await gate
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
          const err = hooks.failPut?.(url)
          if (err) throw err
          const body = await res.arrayBuffer()
          const gate = hooks.gatePut?.(url)
          if (gate) await gate
          store.set(url, {
            body,
            type: res.headers.get('Content-Type') || 'application/octet-stream',
            status: res.status,
          })
          await hooks.afterPut?.(url)
        },
        delete: async (req: RequestInfo) => store.delete(keyOf(req)),
      }
    }),
  }
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: cachesLike })
  return { buckets, cachesLike, putCalls, openCalls }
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

/** Busca que entrega `sizes` pedaços: o progresso tem que subir a cada um. */
function chunkedFetch(sizes: number[], headers: Record<string, string> = {}) {
  const total = sizes.reduce((a, b) => a + b, 0)
  const chunks = sizes.map((n, i) => new Uint8Array(n).fill(i + 1))
  return {
    total,
    fetchMock: vi.fn(async () =>
      streamResponse(chunks, { 'Content-Length': String(total), ...headers }),
    ),
  }
}

/** O segundo pedaço só sai quando o teste mandar, para segurar o baixar no meio. */
function gatedFetch(total: number, headers: Record<string, string> = {}) {
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const seenSignals: AbortSignal[] = []
  const firstSize = Math.max(1, Math.floor(total / 4))
  const first = new Uint8Array(firstSize).fill(1)
  const restSize = total - firstSize
  const rest = [new Uint8Array(restSize).fill(2)]
  const fetchMock = vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
    const signal = init?.signal
    if (signal) seenSignals.push(signal)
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
  return { fetchMock, release, seenSignals }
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
  hooks?: CacheHooks
}) {
  const { buckets, putCalls, openCalls } = installCaches(o.hooks)
  const storage = o.storage ?? makeStorage()
  const persist = o.persist ?? vi.fn(async () => true)
  const store = createAudioPinStore({
    caches: globalThis.caches as unknown as CacheStorage,
    storage,
    fetch: o.fetchMock as unknown as typeof fetch,
    persist: persist as unknown as () => Promise<boolean>,
  })
  return { store, buckets, storage, persist, putCalls, openCalls }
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
    const seen: (number | null)[] = []
    const { total, fetchMock } = chunkedFetch([10, 20, 30, 40])
    const { store, buckets } = depsOf({ fetchMock })
    const res = await store.keep('mus-1', { ...TRACK_A }, { onProgress: (f) => seen.push(f) })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.record.bytes).toBe(total)
    expect(res.record.url).toBe(TRACK_A.url)
    expect(res.replaced).toBeNull()
    // Um pedaço só não prova nada: são 4 pedaços, um aviso por pedaço.
    expect(seen).toHaveLength(4)
    expect(seen.every((f) => typeof f === 'number')).toBe(true)
    const nums = seen as number[]
    expect(nums[0]).toBeCloseTo(0.1, 5)
    expect(nums[1]).toBeCloseTo(0.3, 5)
    expect(nums[2]).toBeCloseTo(0.6, 5)
    expect(nums[3]).toBe(1)
    for (let i = 1; i < nums.length; i++) expect(nums[i]! > nums[i - 1]!).toBe(true)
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

  it('recarga da mesma URL abortada com put pendente mantém arquivo e registro', async () => {
    // A liberação existe antes do `put` começar: soltar e cancelar nunca
    // rodam com uma função vazia, então o teste não trava.
    let releasePut!: () => void
    const putGate = new Promise<void>((r) => (releasePut = r))
    let blockSecondPut = false
    const hooks: CacheHooks = {
      gatePut: (url) => {
        if (blockSecondPut && url === TRACK_A.url) return putGate
        return null
      },
    }
    const { store, storage, putCalls } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks,
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    expect(putCalls).toHaveLength(1)
    blockSecondPut = true
    const storeB = storeWith({ storage, fetchMock: fetchOf(new Uint8Array(10).fill(2)) })
    const pending = storeB.keep('mus-1', TRACK_A)
    await vi.waitFor(() => expect(putCalls).toHaveLength(2))
    storeB.cancel('mus-1')
    releasePut()
    await expect(pending).resolves.toEqual({ ok: false, reason: 'aborted' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('abortar no meio do put pendente limpa o arquivo novo e mantém o velho', async () => {
    let releasePut!: () => void
    const putGate = new Promise<void>((r) => (releasePut = r))
    let blockPut = false
    const hooks: CacheHooks = {
      gatePut: (url) => (blockPut && url === TRACK_B.url ? putGate : null),
    }
    const { store, buckets, storage, putCalls } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks,
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    blockPut = true
    const ctrl = new AbortController()
    const storeB = storeWith({ storage, fetchMock: fetchOf(new Uint8Array(10).fill(2)) })
    const pending = storeB.keep('mus-1', TRACK_B, { signal: ctrl.signal })
    await vi.waitFor(() => expect(putCalls).toContain(TRACK_B.url))
    ctrl.abort()
    releasePut()
    await expect(pending).resolves.toEqual({ ok: false, reason: 'aborted' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await pinnedBody(buckets, TRACK_A.url)).not.toBeNull()
    expect(await pinnedBody(buckets, TRACK_B.url)).toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('tirar no meio do put pendente mantém o baixar novo até virar guardada', async () => {
    let releasePut!: () => void
    const putGate = new Promise<void>((r) => (releasePut = r))
    let blockPut = false
    const hooks: CacheHooks = {
      gatePut: (url) => (blockPut && url === TRACK_B.url ? putGate : null),
    }
    const { store, buckets, putCalls } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks,
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    blockPut = true
    const pending = store.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(putCalls).toContain(TRACK_B.url))
    // Tira a guardada (A) enquanto B grava: B continua e vira a guardada.
    await store.remove('mus-1')
    releasePut()
    const done = await pending
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(done.replaced).toBeNull()
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    expect(await pinnedBody(buckets, TRACK_A.url)).toBeNull()
    expect(await pinnedBody(buckets, TRACK_B.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('tirar no meio do baixar mantém o novo até virar guardada', async () => {
    const { store, buckets, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const gated = gatedFetch(100, { 'Content-Length': '100' })
    const storeB = storeWith({ storage, fetchMock: gated.fetchMock })
    const pending = storeB.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(gated.fetchMock).toHaveBeenCalled())
    // Tira a guardada (A) enquanto B baixa: B continua e vira a guardada.
    await storeB.remove('mus-1')
    gated.release()
    const done = await pending
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(done.replaced).toBeNull()
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    expect(await pinnedBody(buckets, TRACK_A.url)).toBeNull()
    expect(await pinnedBody(buckets, TRACK_B.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('duas músicas na mesma URL: A solta X enquanto B grava X e o arquivo fica', async () => {
    const shared: AudioTrack = { group: 'Referência', name: 'Cantado', url: 'https://cdn/x.m4a?h=1' }
    let dropWhileStoring = false
    const hooks: CacheHooks = {
      afterPut: async (url) => {
        // B acabou de gravar X e ainda não escreveu o registro: A solta X
        // bem nesse vão. O arquivo tem que sobreviver para o registro de B.
        if (dropWhileStoring && url === shared.url) await store.remove('mus-1')
      },
    }
    const { store } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(7)),
      hooks,
    })
    expect((await store.keep('mus-1', shared)).ok).toBe(true)
    dropWhileStoring = true
    const done = await store.keep('mus-2', { ...shared })
    expect(done.ok).toBe(true)
    expect(store.record('mus-1')).toBeNull()
    expect(store.record('mus-2')?.url).toBe(shared.url)
    expect(await store.match(shared.url)).not.toBeNull()
    expect(await store.check('mus-2')).toBe('ok')
  })

  it('URL em voo iniciada durante o abrir do apagar não é apagada', async () => {
    // O `remove` confere o voo antes de abrir o balde; um `keep` da mesma URL
    // que começa nesse vão tem que segurar o apagar depois do abrir também.
    const shared: AudioTrack = { group: 'Referência', name: 'Cantado', url: 'https://cdn/x-f01.m4a?h=1' }
    let releaseOpen!: () => void
    const openGate = new Promise<void>((r) => (releaseOpen = r))
    let releaseAfter!: () => void
    const afterGate = new Promise<void>((r) => (releaseAfter = r))
    let blockAfter = false
    let afterEntered = false
    const hooks: CacheHooks = {
      gateOpen: () => null,
      afterPut: async (url) => {
        if (blockAfter && url === shared.url) {
          afterEntered = true
          await afterGate
        }
      },
    }
    const { store, buckets, openCalls } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(7)),
      hooks,
    })
    expect((await store.keep('mus-1', shared)).ok).toBe(true)
    const baseline = openCalls.length
    hooks.gateOpen = (n) => (n === baseline + 1 ? openGate : null)
    blockAfter = true
    const pendingRemove = store.remove('mus-1')
    await vi.waitFor(() => expect(openCalls.length).toBe(baseline + 1))
    const pendingKeep = store.keep('mus-2', { ...shared })
    await vi.waitFor(() => expect(afterEntered).toBe(true))
    releaseOpen()
    await pendingRemove
    releaseAfter()
    const done = await pendingKeep
    expect(done.ok).toBe(true)
    expect(store.record('mus-2')?.url).toBe(shared.url)
    expect(await pinnedBody(buckets, shared.url)).not.toBeNull()
    expect(await store.check('mus-2')).toBe('ok')
  })

  it('tirar não desconta o voo de outra loja', async () => {
    // O desconto do voo próprio vale só para o job desta loja: um `keep` de
    // outra loja com a mesma URL não anula o voo de outra música aqui.
    const shared: AudioTrack = { group: 'Referência', name: 'Cantado', url: 'https://cdn/x-f02.m4a?h=1' }
    let releaseAfter!: () => void
    const afterGate = new Promise<void>((r) => (releaseAfter = r))
    let blockAfter = false
    let afterEntered = false
    const hooks: CacheHooks = {
      afterPut: async (url) => {
        if (blockAfter && url === shared.url) {
          afterEntered = true
          await afterGate
        }
      },
    }
    const { store, buckets, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(7)),
      hooks,
    })
    expect((await store.keep('mus-1', shared)).ok).toBe(true)
    blockAfter = true
    const pendingKeep = store.keep('mus-2', { ...shared })
    await vi.waitFor(() => expect(afterEntered).toBe(true))
    const gated = gatedFetch(100, { 'Content-Length': '100' })
    const other = storeWith({ storage, fetchMock: gated.fetchMock })
    const pendingOther = other.keep('mus-1', { ...shared })
    await vi.waitFor(() => expect(gated.fetchMock).toHaveBeenCalled())
    await store.remove('mus-1')
    expect(await pinnedBody(buckets, shared.url)).not.toBeNull()
    other.cancel('mus-1')
    gated.release()
    await expect(pendingOther).resolves.toEqual({ ok: false, reason: 'aborted' })
    releaseAfter()
    const done = await pendingKeep
    expect(done.ok).toBe(true)
    expect(await pinnedBody(buckets, shared.url)).not.toBeNull()
    expect(await store.check('mus-2')).toBe('ok')
  })

  it('resposta 200 vazia mantém A guardada', async () => {
    const { store, storage } = depsOf({ fetchMock: fetchOf(new Uint8Array(10).fill(1)) })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const empty = storeWith({
      storage,
      fetchMock: fetchOf(new Uint8Array(0), { 'Content-Length': '0' }),
    })
    const res = await empty.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'fail' })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })

  it('troca de outra aba no meio do baixar não deixa arquivo sem registro', async () => {
    const TRACK_C: AudioTrack = { group: 'Referência', name: 'Guia', url: 'https://cdn/c.m4a?h=1' }
    const { store, buckets, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const { fetchMock, release } = gatedFetch(100, { 'Content-Length': '100' })
    const storeB = storeWith({ storage, fetchMock })
    const pending = storeB.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    // Outra aba troca A por C enquanto B baixa: escreve o registro e o arquivo
    // de C e apaga o de A, como faria um `keep` bem-sucedido.
    storage.setItem(
      audioPinStorageKey('mus-1'),
      JSON.stringify({
        key: audioTrackKey({ group: TRACK_C.group, name: TRACK_C.name }),
        group: TRACK_C.group,
        name: TRACK_C.name,
        url: TRACK_C.url,
        bytes: 50,
        at: Date.now(),
      }),
    )
    buckets
      .get(AUDIO_PIN_CACHE_NAME)
      ?.set(TRACK_C.url, { body: new Uint8Array(50).fill(4).buffer as ArrayBuffer, type: 'audio/mp4', status: 200 })
    buckets.get(AUDIO_PIN_CACHE_NAME)?.delete(TRACK_A.url)
    release()
    const done = await pending
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    // C foi o registro de fato substituído: o arquivo dele não pode ficar órfão.
    expect(await pinnedBody(buckets, TRACK_C.url)).toBeNull()
    expect(await pinnedBody(buckets, TRACK_B.url)).not.toBeNull()
    expect(await pinnedBody(buckets, TRACK_A.url)).toBeNull()
  })

  it('apagar a faixa velha não leva o arquivo que outra música acabou de guardar', async () => {
    const hooks: CacheHooks = {}
    const { store, buckets, storage, openCalls } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks,
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const baseline = openCalls.length
    // Segura a abertura do balde que apaga a faixa velha: nesse vão a outra
    // música guarda a mesma URL (a velha de mus-1). A checagem tem que ver
    // esse registro novo e desistir do apagar.
    let releaseOpen: () => void = () => {}
    const gate = new Promise<void>((r) => (releaseOpen = r))
    hooks.gateOpen = (n) => (n === baseline + 2 ? gate : null)
    const pending = store.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(openCalls.length).toBe(baseline + 2))
    storage.setItem(
      audioPinStorageKey('mus-2'),
      JSON.stringify({
        key: audioTrackKey({ group: TRACK_A.group, name: TRACK_A.name }),
        group: TRACK_A.group,
        name: TRACK_A.name,
        url: TRACK_A.url,
        bytes: 10,
        at: Date.now(),
      }),
    )
    buckets
      .get(AUDIO_PIN_CACHE_NAME)
      ?.set(TRACK_A.url, { body: new Uint8Array(10).fill(8).buffer as ArrayBuffer, type: 'audio/mp4', status: 200 })
    releaseOpen()
    const done = await pending
    expect(done.ok).toBe(true)
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    expect(store.record('mus-2')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
    expect(await store.check('mus-2')).toBe('ok')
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
    // Sem soltar a porteira: o primeiro tem que abortar sozinho, pelo sinal.
    // Se o segundo não cancelar o baixar, o lento fica preso aqui e o teste estoura.
    await expect(slow).resolves.toEqual({ ok: false, reason: 'aborted' })
    expect(firstGate.seenSignals[0]?.aborted).toBe(true)
    const done = await fast
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(store1.record('mus-1')?.url).toBe(TRACK_B.url)
  }, 10000)

  it('sem espaço mantém A guardada', async () => {
    // O mesmo balde do começo ao fim: se o produto apagar A antes do `put`,
    // o `match` abaixo acusa (com balde novo o defeito ficava invisível).
    const failUrls = new Set<string>()
    const { store, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks: { failPut: (url) => (failUrls.has(url) ? quotaError() : null) },
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    failUrls.add(TRACK_B.url)
    const limited = storeWith({
      storage,
      fetchMock: fetchOf(new Uint8Array(10).fill(2), { 'Content-Length': '10' }),
    })
    const res = await limited.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'space', total: 10 })
    expect(store.record('mus-1')?.url).toBe(TRACK_A.url)
    expect(await store.match(TRACK_A.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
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

  it('F07: sem espaço carrega o tamanho que o baixar leu (sem HEAD)', async () => {
    const failUrls = new Set<string>()
    const { store, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1), { 'Content-Length': '10' }),
      hooks: { failPut: (url) => (failUrls.has(url) ? quotaError() : null) },
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    failUrls.add(TRACK_B.url)
    const limited = storeWith({
      storage,
      fetchMock: fetchOf(new Uint8Array(10).fill(2), { 'Content-Length': '10' }),
    })
    const res = await limited.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'space', total: 10 })
  })

  it('F07: sem espaço sem tamanho conhecido volta sem número', async () => {
    const failUrls = new Set<string>()
    const { store, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks: { failPut: (url) => (failUrls.has(url) ? quotaError() : null) },
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    failUrls.add(TRACK_B.url)
    const limited = storeWith({ storage, fetchMock: fetchOf(new Uint8Array(10).fill(2)) })
    const res = await limited.keep('mus-1', TRACK_B)
    expect(res).toEqual({ ok: false, reason: 'space', total: null })
  })

  it('F08: tirar a guardada no meio da troca não cancela o baixar novo', async () => {
    const { store, buckets, storage } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    const total = 100
    const { fetchMock, release } = gatedFetch(total, { 'Content-Length': String(total) })
    const storeB = storeWith({ storage, fetchMock })
    const pending = storeB.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    // Tira a guardada (A) enquanto B baixa: B continua.
    await store.remove('mus-1')
    release()
    const done = await pending
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    expect(await pinnedBody(buckets, TRACK_B.url)).not.toBeNull()
  })

  it('F02: tirar A depois que B gravou o registro mantém B', async () => {
    let releasePut!: () => void
    const putGate = new Promise<void>((r) => (releasePut = r))
    let blockPut = false
    const hooks: CacheHooks = {
      gatePut: (url) => (blockPut && url === TRACK_B.url ? putGate : null),
    }
    const { store, buckets, storage, putCalls } = depsOf({
      fetchMock: fetchOf(new Uint8Array(10).fill(1)),
      hooks,
    })
    expect((await store.keep('mus-1', TRACK_A)).ok).toBe(true)
    blockPut = true
    const pending = store.keep('mus-1', TRACK_B)
    await vi.waitFor(() => expect(putCalls).toContain(TRACK_B.url))
    // B ainda está no `put`, mas o registro novo já foi escrito por outra
    // via (o vão entre escrever e resolver): tirar A (esperado) não pode
    // apagar B nem abortar o voo.
    storage.setItem(
      audioPinStorageKey('mus-1'),
      JSON.stringify({
        key: audioTrackKey({ group: TRACK_B.group, name: TRACK_B.name }),
        group: TRACK_B.group,
        name: TRACK_B.name,
        url: TRACK_B.url,
        bytes: 10,
        at: Date.now(),
      }),
    )
    await store.remove('mus-1', TRACK_A.url)
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    releasePut()
    const done = await pending
    expect(done.ok).toBe(true)
    if (!done.ok) return
    expect(done.record.url).toBe(TRACK_B.url)
    expect(store.record('mus-1')?.url).toBe(TRACK_B.url)
    expect(await pinnedBody(buckets, TRACK_B.url)).not.toBeNull()
    expect(await store.check('mus-1')).toBe('ok')
  })
})
