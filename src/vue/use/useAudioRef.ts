import { onUnmounted, ref, watch, type Ref } from 'vue'
import { fillAudioCache, matchAudio } from './audio-cache'

export const AUDIO_SKIP_SEC = 10

function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError'
}

export type AudioRefOpts = {
  createAudio?: () => HTMLAudioElement
  cacheMatch?: (url: string) => Promise<Blob | null>
  cacheFill?: (url: string) => Promise<void>
  /**
   * Setlist song (or host song id). A new value reloads from 0 even when the
   * URL is the same, so skip-song does not keep playing the previous place.
   */
  identity?: Ref<string>
}

/**
 * Independent reference transport. Does not drive Rolar, `{duration:}`, or
 * the metronome. Cache is keyed by the full URL (hash change = new file).
 */
export function useAudioRef(url: Ref<string | null>, opts: AudioRefOpts = {}) {
  const playing = ref(false)
  const current = ref(0)
  const duration = ref(0)
  const error = ref(false)
  const fromCache = ref(false)
  const failed = ref<ReadonlySet<string>>(new Set<string>())
  const failedView: Readonly<Ref<ReadonlySet<string>>> = failed

  let el: HTMLAudioElement | null = null
  let blobUrl: string | null = null
  let generation = 0
  let srcGen = 0
  /** URL the element is currently loading, for the failure memo. */
  let sourceUrl: string | null = null
  /** Position to reapply once the new source knows its duration. */
  let pendingRestore: { generation: number; at: number } | null = null
  /**
   * Resume intent across overlapping reloads: set when a reload starts while
   * playing (or while a previous reload still meant to resume). Cleared when
   * the musician pauses or the song identity changes.
   */
  let wantResume = false
  let lastIdentity = opts.identity?.value ?? ''

  const cacheMatch = opts.cacheMatch ?? matchAudio
  const cacheFill = opts.cacheFill ?? fillAudioCache

  function markFailed(at: string | null) {
    if (!at || failed.value.has(at)) return
    failed.value = new Set(failed.value).add(at)
  }

  function markPlayed(at: string | null) {
    if (!at || !failed.value.has(at)) return
    const next = new Set(failed.value)
    next.delete(at)
    failed.value = next
  }

  function dropBlob() {
    if (!blobUrl) return
    URL.revokeObjectURL(blobUrl)
    blobUrl = null
  }

  function applyPendingRestore() {
    const pending = pendingRestore
    if (!pending) return
    if (pending.generation !== generation) {
      pendingRestore = null
      return
    }
    // Metadata from the old source can still arrive while the new one is being
    // fetched; wait for the generation that actually owns a source.
    if (pending.generation !== srcGen) return
    const node = el
    if (!node) {
      pendingRestore = null
      return
    }
    const d = node.duration
    const at =
      Number.isFinite(d) && d > 0 ? Math.max(0, Math.min(d, pending.at)) : Math.max(0, pending.at)
    try {
      node.currentTime = at
      current.value = node.currentTime
    } catch {
      /* not seekable yet */
    }
    pendingRestore = null
  }

  function positionBeforeReload(): number {
    const at = pendingRestore ? pendingRestore.at : el ? el.currentTime : current.value
    return Number.isFinite(at) ? at : current.value
  }

  function bind(node: HTMLAudioElement) {
    node.addEventListener('timeupdate', () => {
      current.value = node.currentTime
    })
    node.addEventListener('durationchange', () => {
      const d = node.duration
      duration.value = Number.isFinite(d) ? d : 0
    })
    node.addEventListener('loadedmetadata', () => {
      applyPendingRestore()
    })
    node.addEventListener('play', () => {
      playing.value = true
      error.value = false
      markPlayed(sourceUrl)
    })
    node.addEventListener('pause', () => {
      playing.value = false
    })
    node.addEventListener('ended', () => {
      playing.value = false
    })
    node.addEventListener('error', () => {
      if (srcGen !== generation) return
      if (!node.getAttribute('src')) return
      error.value = true
      playing.value = false
      markFailed(sourceUrl)
    })
  }

  function ensure(): HTMLAudioElement {
    if (el) return el
    el = (opts.createAudio ?? (() => new Audio()))()
    el.preload = 'metadata'
    bind(el)
    return el
  }

  async function load(next: string | null, keepAt: number | null = null) {
    const id = opts.identity?.value ?? ''
    if (id !== lastIdentity) {
      lastIdentity = id
      wantResume = playing.value && !!next
    } else if (next) {
      wantResume = playing.value || wantResume
    } else {
      wantResume = false
    }
    const gen = ++generation
    const node = el
    pendingRestore = keepAt != null ? { generation: gen, at: keepAt } : null
    sourceUrl = null
    if (node) {
      node.pause()
      try {
        node.currentTime = 0
      } catch {
        /* not seekable yet */
      }
      node.removeAttribute('src')
      node.load()
    }
    dropBlob()
    playing.value = false
    current.value = 0
    duration.value = 0
    error.value = false
    fromCache.value = false
    if (!next) return
    const audio = ensure()
    const blob = await cacheMatch(next)
    if (gen !== generation) return
    if (blob) {
      blobUrl = URL.createObjectURL(blob)
      audio.src = blobUrl
      fromCache.value = true
    } else {
      audio.src = next
      void cacheFill(next)
    }
    srcGen = gen
    sourceUrl = next
    error.value = false
    try {
      audio.currentTime = 0
    } catch {
      /* not seekable yet */
    }
    current.value = 0
    if (gen === generation && wantResume) {
      wantResume = false
      void play()
    }
  }

  async function play() {
    if (!el || !url.value) return
    const gen = generation
    try {
      await el.play()
    } catch (err) {
      if (gen !== generation) return
      if (isAbortError(err)) return
      error.value = true
      markFailed(sourceUrl ?? url.value)
    }
  }

  function pause() {
    wantResume = false
    el?.pause()
  }

  function toggle() {
    if (playing.value) pause()
    else void play()
  }

  function seek(t: number) {
    if (!el) return
    const cap = duration.value || el.duration || 0
    const next = cap > 0 ? Math.max(0, Math.min(cap, t)) : Math.max(0, t)
    el.currentTime = next
    current.value = el.currentTime
    if (pendingRestore) pendingRestore.at = current.value
  }

  function skip(dir: -1 | 1) {
    seek((el?.currentTime ?? current.value) + dir * AUDIO_SKIP_SEC)
  }

  watch(
    [url, () => opts.identity?.value ?? ''],
    ([u, id], old) => {
      const keep = !!old && u !== null && u !== old[0] && id === old[1]
      void load(u, keep ? positionBeforeReload() : null)
    },
    { immediate: true },
  )

  onUnmounted(() => {
    generation += 1
    pendingRestore = null
    sourceUrl = null
    el?.pause()
    dropBlob()
    el = null
  })

  return {
    playing,
    current,
    duration,
    error,
    failed: failedView,
    fromCache,
    play,
    pause,
    toggle,
    seek,
    skip,
  }
}
