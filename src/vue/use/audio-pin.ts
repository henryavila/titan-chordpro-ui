import {
  AUDIO_PIN_CACHE_NAME,
  AUDIO_TRACK_CHOICE_KEY,
  audioPinStorageKey,
  audioTrackKey,
  readAudioPinRecord,
  readTrackChoice,
  type AudioPinRecord,
  type AudioTrack,
} from '@henryavila/titan-chordpro-ui'

export type AudioPinKeepOk = {
  ok: true
  record: AudioPinRecord
  replaced: AudioPinRecord | null
}
export type AudioPinKeepFail =
  | { ok: false; reason: 'aborted' | 'fail' }
  | { ok: false; reason: 'space'; total?: number | null }
export type AudioPinKeepResult = AudioPinKeepOk | AudioPinKeepFail
export type AudioPinCheck = 'none' | 'ok' | 'missing'
export type AudioPinProgress = (fraction: number | null) => void

export type AudioPinKeepOpts = {
  onProgress?: AudioPinProgress
  signal?: AbortSignal | null
}

export type AudioPinDeps = {
  caches?: CacheStorage | null
  storage?: Storage | null
  fetch?: typeof fetch | null
  persist?: (() => unknown) | null
}

export type AudioPinStore = {
  record(songId: string): AudioPinRecord | null
  match(url: string): Promise<Blob | null>
  keep(songId: string, track: AudioTrack, opts?: AudioPinKeepOpts): Promise<AudioPinKeepResult>
  cancel(songId: string): void
  remove(songId: string, expectedUrl?: string): Promise<void>
  check(songId: string): Promise<AudioPinCheck>
  choice(): { group: string; name: string } | null
  setChoice(c: { group: string; name: string }): void
}

type Job = { controller: AbortController; url: string }

/** One download per song across every store: a second keep aborts the first. */
const jobs = new Map<string, Job>()

function cachesApi(deps: AudioPinDeps): CacheStorage | null {
  if (deps.caches !== undefined) return deps.caches
  try {
    return globalThis.caches ?? null
  } catch {
    return null
  }
}

function storageApi(deps: AudioPinDeps): Storage | null {
  if (deps.storage !== undefined) return deps.storage
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function fetchApi(deps: AudioPinDeps): typeof fetch | null {
  if (deps.fetch !== undefined) return deps.fetch
  try {
    return globalThis.fetch ?? null
  } catch {
    return null
  }
}

function persistApi(deps: AudioPinDeps): (() => unknown) | null {
  if (deps.persist !== undefined) return deps.persist
  try {
    const nav = globalThis.navigator as Navigator | undefined
    const storage = nav?.storage
    const persist = storage?.persist
    if (!storage || typeof persist !== 'function') return null
    return () => persist.call(storage)
  } catch {
    return null
  }
}

function abortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError')
}

function pinFail(message: string): Error {
  return Object.assign(new Error(message), { pinFail: true })
}

function isQuotaError(err: unknown): boolean {
  return (
    !!err && typeof err === 'object' && 'name' in err && err.name === 'QuotaExceededError'
  )
}

export function createAudioPinStore(deps: AudioPinDeps = {}): AudioPinStore {
  let persistAsked = false

  // URLs sendo baixadas ou gravadas por um `keep` desta loja (corridas entre abas estão fora do escopo).
  const inflight = new Map<string, number>()
  // Trabalhos iniciados por esta loja: o `remove` só desconta o voo próprio.
  const ownJobs = new Set<Job>()

  function trackInflight(url: string): void {
    inflight.set(url, (inflight.get(url) ?? 0) + 1)
  }

  function untrackInflight(url: string): void {
    const left = (inflight.get(url) ?? 0) - 1
    if (left <= 0) inflight.delete(url)
    else inflight.set(url, left)
  }

  async function openPinned(): Promise<Cache | null> {
    const api = cachesApi(deps)
    if (!api) return null
    try {
      return await api.open(AUDIO_PIN_CACHE_NAME)
    } catch {
      return null
    }
  }

  function withStorage<T>(fn: (storage: Storage) => T, fallback: T): T {
    const storage = storageApi(deps)
    if (!storage) return fallback
    try {
      return fn(storage)
    } catch {
      return fallback
    }
  }

  function readRecord(songId: string): AudioPinRecord | null {
    if (!songId) return null
    return withStorage((storage) => readAudioPinRecord(storage.getItem(audioPinStorageKey(songId))), null)
  }

  /** Tells whether any kept record (this song included) still points at `url`. */
  function isUrlUsed(url: string): boolean {
    return withStorage((storage) => {
      const prefix = audioPinStorageKey('')
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i)
        if (!k || !k.startsWith(prefix)) continue
        const rec = readAudioPinRecord(storage.getItem(k))
        if (rec && rec.url === url) return true
      }
      return false
    }, false)
  }

  /**
   * Deletes the cached file only when no kept record uses it anymore, and no
   * running `keep` in this store is downloading or storing it.
   * The inflight check runs before and after opening the cache: a `keep` that
   * starts while the open is pending already counts as in use.
   * The scan runs synchronously right before the delete, so nothing in this
   * thread can slip a record in between.
   */
  async function deleteUrlIfUnused(url: string, ownUrl?: string): Promise<void> {
    if (!url) return
    const own = ownUrl === url ? 1 : 0
    if ((inflight.get(url) ?? 0) > own) return
    const cache = await openPinned()
    if (!cache) return
    if ((inflight.get(url) ?? 0) > own) return
    if (isUrlUsed(url)) return
    try {
      await cache.delete(url)
    } catch {
      /* best effort */
    }
  }

  function ensurePersist(): void {
    if (persistAsked) return
    persistAsked = true
    try {
      void Promise.resolve(persistApi(deps)?.()).catch(() => {})
    } catch {
      /* best effort */
    }
  }

  async function download(
    url: string,
    signal: AbortSignal,
    onProgress?: AudioPinProgress,
  ): Promise<{ bytes: Uint8Array; type: string; total: number | null }> {
    const fetchFn = fetchApi(deps)
    if (!fetchFn) throw new Error('fetch unavailable')
    const res = await fetchFn(url, { mode: 'cors', credentials: 'omit', signal })
    if (!res.ok) throw pinFail(`status ${res.status}`)
    const totalRaw = Number(res.headers.get('Content-Length'))
    const total = Number.isFinite(totalRaw) && totalRaw > 0 ? totalRaw : null
    const type = res.headers.get('Content-Type') || 'application/octet-stream'
    if (!res.body || typeof res.body.getReader !== 'function') {
      const buf = new Uint8Array(await res.arrayBuffer())
      if (!buf.length) throw pinFail('empty body')
      onProgress?.(total ? Math.min(1, buf.length / total) : null)
      return { bytes: buf, type, total }
    }
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let received = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (signal.aborted) throw abortError()
        if (value) {
          chunks.push(value)
          received += value.length
          onProgress?.(total ? Math.min(1, received / total) : null)
        }
      }
    } finally {
      try {
        reader.releaseLock()
      } catch {
        /* already closed */
      }
    }
    if (!received) throw pinFail('empty body')
    const bytes = new Uint8Array(received)
    let at = 0
    for (const c of chunks) {
      bytes.set(c, at)
      at += c.length
    }
    return { bytes, type, total }
  }

  return {
    record(songId: string): AudioPinRecord | null {
      return readRecord(songId)
    },

    async match(url: string): Promise<Blob | null> {
      if (!url) return null
      try {
        const cache = await openPinned()
        if (!cache) return null
        const res = await cache.match(url)
        if (!res || !res.ok) return null
        const buf = await res.arrayBuffer()
        if (!buf.byteLength) return null
        return new Blob([buf], { type: res.headers.get('Content-Type') || 'application/octet-stream' })
      } catch {
        return null
      }
    },

    async keep(songId: string, track: AudioTrack, opts: AudioPinKeepOpts = {}): Promise<AudioPinKeepResult> {
      if (
        !songId ||
        !track ||
        typeof track.group !== 'string' ||
        typeof track.name !== 'string' ||
        !track.name ||
        typeof track.url !== 'string' ||
        !track.url
      ) {
        return { ok: false, reason: 'fail' }
      }
      const previous = readRecord(songId)
      const running = jobs.get(songId)
      if (running) {
        try {
          running.controller.abort()
        } catch {
          /* already settled */
        }
      }
      const controller = new AbortController()
      const job: Job = { controller, url: track.url }
      jobs.set(songId, job)
      ownJobs.add(job)
      trackInflight(track.url)
      const external = opts.signal ?? null
      const onExternalAbort = () => {
        try {
          controller.abort()
        } catch {
          /* noop */
        }
      }
      if (external) {
        if (external.aborted) controller.abort()
        else external.addEventListener('abort', onExternalAbort, { once: true })
      }
      const current = () => jobs.get(songId) === job && !controller.signal.aborted
      let storedUrl: string | null = null
      try {
        if (controller.signal.aborted) return { ok: false, reason: 'aborted' }
        let data: { bytes: Uint8Array; type: string; total: number | null }
        try {
          data = await download(track.url, controller.signal, opts.onProgress)
        } catch (err) {
          if (controller.signal.aborted || !current()) return { ok: false, reason: 'aborted' }
          if (err && typeof err === 'object' && 'pinFail' in err) return { ok: false, reason: 'fail' }
          if (err instanceof DOMException && err.name === 'AbortError') {
            return { ok: false, reason: 'aborted' }
          }
          return { ok: false, reason: 'fail' }
        }
        if (!current()) return { ok: false, reason: 'aborted' }
        const cache = await openPinned()
        if (!cache || !current()) {
          if (!current()) return { ok: false, reason: 'aborted' }
          return { ok: false, reason: 'fail' }
        }
        const blob = new Blob([data.bytes as unknown as BlobPart], { type: data.type })
        try {
          await cache.put(
            track.url,
            new Response(blob, { headers: { 'Content-Type': data.type } }),
          )
        } catch (err) {
          if (!current()) {
            return { ok: false, reason: 'aborted' }
          }
          if (isQuotaError(err)) return { ok: false, reason: 'space', total: data.total ?? null }
          return { ok: false, reason: 'fail' }
        }
        storedUrl = track.url
        if (!current()) {
          await deleteUrlIfUnused(storedUrl, track.url)
          return { ok: false, reason: 'aborted' }
        }
        // Another tab may have replaced the record while we downloaded:
        // drop the file we actually overwrote, never a stale snapshot.
        const latest = readRecord(songId)
        const next: AudioPinRecord = {
          key: audioTrackKey({ group: track.group, name: track.name }),
          group: track.group,
          name: track.name,
          url: track.url,
          bytes: blob.size,
          at: Date.now(),
        }
        const written = withStorage((storage) => {
          storage.setItem(audioPinStorageKey(songId), JSON.stringify(next))
          return true
        }, false)
        if (!written) {
          await deleteUrlIfUnused(storedUrl, track.url)
          return { ok: false, reason: 'fail' }
        }
        const victims = new Set<string>()
        if (previous && previous.url !== next.url) victims.add(previous.url)
        if (latest && latest.url !== next.url) victims.add(latest.url)
        for (const victim of victims) await deleteUrlIfUnused(victim, track.url)
        ensurePersist()
        return { ok: true, record: next, replaced: latest }
      } finally {
        untrackInflight(track.url)
        ownJobs.delete(job)
        if (external) external.removeEventListener('abort', onExternalAbort)
        if (jobs.get(songId) === job) jobs.delete(songId)
      }
    },

    cancel(songId: string): void {
      if (!songId) return
      try {
        jobs.get(songId)?.controller.abort()
      } catch {
        /* never throws */
      }
    },

    async remove(songId: string, expectedUrl?: string): Promise<void> {
      if (!songId) return
      const rec = readRecord(songId)
      const running = jobs.get(songId)
      // Tirar a guardada não cancela o baixar novo: só aborta quando o voo é
      // da própria faixa removida (mesma URL) ou quando não há registro.
      // Só desconta o voo próprio: um job de outra loja não está no inflight desta.
      const ownUrl = running && ownJobs.has(running) ? running.url : undefined
      // A troca escreveu o registro novo (B) antes de resolver, e o músico
      // tirou a guardada velha (A): tirar A remove só A, nunca B. Sem o
      // esperado não dá para saber: mantém o comportamento para os chamados antigos.
      if (expectedUrl && rec && rec.url !== expectedUrl) {
        await deleteUrlIfUnused(expectedUrl, ownUrl)
        return
      }
      if (running && (!rec || running.url === rec.url)) {
        jobs.delete(songId)
        try {
          running.controller.abort()
        } catch {
          /* never throws */
        }
      }
      withStorage((storage) => {
        storage.removeItem(audioPinStorageKey(songId))
      }, undefined)
      if (rec) await deleteUrlIfUnused(rec.url, ownUrl)
    },

    async check(songId: string): Promise<AudioPinCheck> {
      const rec = readRecord(songId)
      if (!rec) return 'none'
      try {
        const cache = await openPinned()
        if (!cache) return 'none'
        const hit = await cache.match(rec.url)
        return hit && hit.ok ? 'ok' : 'missing'
      } catch {
        return 'none'
      }
    },

    choice(): { group: string; name: string } | null {
      return withStorage((storage) => readTrackChoice(storage.getItem(AUDIO_TRACK_CHOICE_KEY)), null)
    },

    setChoice(c: { group: string; name: string }): void {
      if (!c || typeof c.group !== 'string' || typeof c.name !== 'string' || !c.name) return
      withStorage((storage) => {
        storage.setItem(AUDIO_TRACK_CHOICE_KEY, JSON.stringify({ group: c.group, name: c.name }))
      }, undefined)
    },
  }
}
