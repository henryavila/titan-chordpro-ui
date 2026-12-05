import { computed, reactive, watch, type Ref } from 'vue'
import { audioTrackKey, isAudioPinStale, type AudioPinRecord, type AudioTrack } from '@henryavila/titan-chordpro-ui'
import type { AudioPinCheck, AudioPinKeepResult, AudioPinStore } from './audio-pin'
import { audioTrackLabelText } from '../audio-track-label'

/** The download icon of one row or of the card: the playback states stay apart. */
export type AudioPinRowState = 'none' | 'busy' | 'saved' | 'fail' | 'space'

export type AudioPinFoot = 'rule' | 'space' | 'offline'

export type UseAudioPinViewOpts = {
  pin: AudioPinStore
  /** Setlist song id (or `songId`); empty means no pinned lookup. */
  songId: Ref<string>
  /** Tracks of the song on screen. */
  tracks: Ref<AudioTrack[]>
  /** The track that is playing. */
  track: Ref<AudioTrack | null>
  online: Ref<boolean>
}

type SongPinState = {
  /** What the card line and the saved icons show (null when nothing usable). */
  kept: AudioPinRecord | null
  /** Last record read from storage, even when its file is gone or stale. */
  raw: AudioPinRecord | null
  missing: boolean
  busyKey: string | null
  progress: number | null
  failKey: string | null
  failReason: 'fail' | 'space' | null
  failBytes: number | null
  failUrl: string | null
  verifiedKey: string | null
}

function freshSongState(): SongPinState {
  return {
    kept: null,
    raw: null,
    missing: false,
    busyKey: null,
    progress: null,
    failKey: null,
    failReason: null,
    failBytes: null,
    failUrl: null,
    verifiedKey: null,
  }
}

function tracksKeyOf(list: readonly AudioTrack[]): string {
  return list.map((t) => `${t.group}${t.name}${t.url}`).join('|')
}

async function probeBytes(url: string): Promise<number | null> {
  try {
    const run = globalThis.fetch
    if (typeof run !== 'function') return null
    const res = await run(url, { method: 'HEAD' })
    const total = Number(res.headers.get('Content-Length'))
    return Number.isFinite(total) && total > 0 ? total : null
  } catch {
    return null
  }
}

/**
 * One kept track per song on the device. The store owns files and records;
 * this owns what the card and the list show: per-song icon state, progress,
 * the kept line, the footer, and the background re-keeps (evicted file,
 * replaced file). A running keep belongs to its song: changing song never
 * cancels it, and its state shows again when the musician returns.
 */
export function useAudioPinView(opts: UseAudioPinViewOpts) {
  /** Per-song UI state; the running keeps write here by song id. */
  const songs = reactive(new Map<string, SongPinState>())

  function stateFor(id: string): SongPinState {
    let st = songs.get(id)
    if (!st) {
      st = freshSongState()
      songs.set(id, st)
    }
    return st
  }

  function keyOf(t: AudioTrack): string {
    return audioTrackKey(t)
  }

  async function runKeep(
    id: string,
    t: AudioTrack,
  ): Promise<{ record: AudioPinRecord; replaced: AudioPinRecord | null } | null> {
    const key = keyOf(t)
    const st = stateFor(id)
    if (st.busyKey === key) return null
    st.busyKey = key
    st.progress = null
    st.failKey = null
    st.failReason = null
    st.failBytes = null
    st.failUrl = null
    let res: AudioPinKeepResult
    try {
      res = await opts.pin.keep(id, t, {
        onProgress: (f) => {
          const cur = stateFor(id)
          if (cur.busyKey === key) cur.progress = f
        },
      })
    } catch {
      res = { ok: false, reason: 'fail' }
    }
    const cur = stateFor(id)
    if (!res.ok) {
      if (cur.busyKey === key) {
        cur.busyKey = null
        cur.progress = null
      }
      if (res.reason === 'aborted') return null
      cur.failKey = key
      cur.failReason = res.reason === 'space' ? 'space' : 'fail'
      cur.failUrl = t.url
      cur.failBytes = null
      if (res.reason === 'space') cur.failBytes = await probeBytes(t.url)
      return null
    }
    if (cur.busyKey === key) {
      cur.busyKey = null
      cur.progress = null
    }
    cur.kept = res.record
    cur.raw = res.record
    cur.missing = false
    cur.failKey = null
    cur.failReason = null
    cur.failBytes = null
    cur.failUrl = null
    return { record: res.record, replaced: res.replaced }
  }

  /** Re-keep the matching track in the background: no toast, same icon states. */
  function backgroundKeep(id: string, t: AudioTrack): void {
    void runKeep(id, t)
  }

  async function verify(id: string): Promise<void> {
    const st = stateFor(id)
    let raw: AudioPinRecord | null = null
    try {
      raw = opts.pin.record(id)
    } catch {
      raw = null
    }
    const list = opts.tracks.value
    const tkey = tracksKeyOf(list)
    if (st.verifiedKey === tkey) return
    st.verifiedKey = tkey
    st.raw = raw
    if (!raw) {
      st.kept = null
      st.missing = false
      return
    }
    const match = list.find((t) => keyOf(t) === raw.key) ?? null
    if (!match) {
      st.kept = raw
      st.missing = false
      return
    }
    if (!isAudioPinStale(raw, match)) {
      let status: AudioPinCheck = 'none'
      try {
        status = await opts.pin.check(id)
      } catch {
        status = 'none'
      }
      const cur = stateFor(id)
      if (status === 'missing') {
        cur.missing = true
        cur.kept = null
        if (opts.online.value) backgroundKeep(id, match)
        return
      }
      cur.missing = false
      cur.kept = raw
      return
    }
    // Stale record: same track, the host replaced the file. Online the new
    // URL downloads in the background and the old file stays until it lands;
    // offline the old file keeps playing.
    if (opts.online.value) {
      st.kept = raw
      st.missing = false
      backgroundKeep(id, match)
      return
    }
    st.kept = raw
    st.missing = false
  }

  watch(
    [() => opts.songId.value, () => opts.tracks.value],
    ([id]) => {
      if (!id) return
      stateFor(id)
      void verify(id)
    },
    { immediate: true },
  )

  const hasPin = computed(() => !!opts.songId.value)

  function stateOf(id: string): SongPinState | null {
    if (!id) return null
    return songs.get(id) ?? null
  }

  function statusOf(t: AudioTrack): AudioPinRowState {
    const id = opts.songId.value
    if (!id) return 'none'
    const st = stateOf(id)
    if (!st) return 'none'
    const key = keyOf(t)
    if (st.busyKey === key) return 'busy'
    if (st.kept && keyOf(st.kept) === key) return 'saved'
    if (st.failKey === key) return st.failReason === 'space' ? 'space' : 'fail'
    return 'none'
  }

  function progressOf(t: AudioTrack): number | null {
    const id = opts.songId.value
    if (!id) return null
    const st = stateOf(id)
    if (!st || st.busyKey !== keyOf(t)) return null
    return st.progress
  }

  const keptLabel = computed<string | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    const kept = stateOf(id)?.kept
    if (!kept) return null
    const inList = opts.tracks.value.find((t) => keyOf(t) === kept.key)
    if (inList) return audioTrackLabelText(inList, opts.tracks.value)
    return kept.group ? `${kept.name} · ${kept.group}` : kept.name
  })

  const busy = computed(() => {
    const id = opts.songId.value
    if (!id) return false
    return !!stateOf(id)?.busyKey
  })

  const busyProgress = computed<number | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    const st = stateOf(id)
    if (!st?.busyKey) return null
    return st.progress
  })

  const foot = computed<AudioPinFoot>(() => {
    if (!opts.online.value) return 'offline'
    const id = opts.songId.value
    const st = id ? stateOf(id) : null
    if (st?.failReason === 'space') return 'space'
    return 'rule'
  })

  const spaceBytes = computed<number | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    return stateOf(id)?.failBytes ?? null
  })

  /** The old file still covers the track offline after the host replaced it. */
  function coversOffline(t: AudioTrack): boolean {
    const id = opts.songId.value
    if (!id) return false
    const st = stateOf(id)
    const raw = st?.raw
    if (!raw || st?.missing) return false
    return keyOf(t) === raw.key
  }

  async function matchFallback(url: string): Promise<Blob | null> {
    const id = opts.songId.value
    if (!id || !url) return null
    const st = stateOf(id)
    const raw = st?.raw
    if (!raw || st?.missing || url === raw.url) return null
    const t = opts.tracks.value.find((c) => c.url === url)
    if (!t || keyOf(t) !== raw.key) return null
    try {
      return await opts.pin.match(raw.url)
    } catch {
      return null
    }
  }

  /** A tap on a download icon: keep, cancel, remove, or retry. */
  async function tap(
    t: AudioTrack,
  ): Promise<{ record: AudioPinRecord; replaced: AudioPinRecord | null } | null> {
    const id = opts.songId.value
    if (!id) return null
    const st = stateOf(id)
    const key = keyOf(t)
    if (st?.busyKey === key) {
      try {
        opts.pin.cancel(id)
      } catch {
        /* cancel never throws */
      }
      return null
    }
    if (st?.kept && keyOf(st.kept) === key) {
      try {
        await opts.pin.remove(id)
      } catch {
        /* remove is best effort */
      }
      const cur = stateFor(id)
      cur.kept = null
      try {
        cur.raw = opts.pin.record(id)
      } catch {
        cur.raw = null
      }
      cur.missing = false
      cur.failKey = null
      cur.failReason = null
      cur.failBytes = null
      cur.failUrl = null
      return null
    }
    return runKeep(id, t)
  }

  return {
    hasPin,
    statusOf,
    progressOf,
    keptLabel,
    busy,
    busyProgress,
    foot,
    spaceBytes,
    coversOffline,
    matchFallback,
    tap,
  }
}
