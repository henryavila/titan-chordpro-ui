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
  /** Background re-keep in flight (`busyKey` is the same job): key and URL. */
  bgKey: string | null
  bgUrl: string | null
  /** The background started from a stale list (song id landed before tracks). */
  bgStale: boolean
  progress: number | null
  failKey: string | null
  failReason: 'fail' | 'space' | null
  failBytes: number | null
  failUrl: string | null
  /** Whether the last `space` failure came from a background re-keep. */
  failBg: boolean
  verifiedKey: string | null
}

function freshSongState(): SongPinState {
  return {
    kept: null,
    raw: null,
    missing: false,
    busyKey: null,
    bgKey: null,
    bgUrl: null,
    bgStale: false,
    progress: null,
    failKey: null,
    failReason: null,
    failBytes: null,
    failUrl: null,
    failBg: false,
    verifiedKey: null,
  }
}

function tracksKeyOf(list: readonly AudioTrack[]): string {
  return list.map((t) => `${t.group}${t.name}${t.url}`).join('|')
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

  /** A background re-keep only ever owns its own markers; a tap clears them. */
  function releaseBg(st: SongPinState, key: string, isBg: boolean): void {
    if (isBg && st.bgKey === key) {
      st.bgKey = null
      st.bgUrl = null
      st.bgStale = false
    }
  }

  /** Last verify entry: detects a stale list (song id landed before tracks). */
  let prevVerifyId: string | null = null
  let prevVerifyKey: string | null = null

  async function runKeep(
    id: string,
    t: AudioTrack,
    via?: { background?: boolean; stale?: boolean },
  ): Promise<{ record: AudioPinRecord; replaced: AudioPinRecord | null } | null> {
    const key = keyOf(t)
    const st = stateFor(id)
    if (st.busyKey === key) return null
    const isBg = via?.background === true
    // A background re-keep never preempts the musician: when the musician's
    // own keep is running (`busyKey` is not the background's), the background
    // does not even start. The musician's keep always wins and aborts a
    // running background through the store.
    if (isBg && st.busyKey && st.busyKey !== st.bgKey) return null
    if (isBg) {
      st.bgKey = key
      st.bgUrl = t.url
      st.bgStale = via?.stale === true
    } else {
      st.bgKey = null
      st.bgUrl = null
      st.bgStale = false
    }
    st.busyKey = key
    st.progress = null
    st.failKey = null
    st.failReason = null
    st.failBytes = null
    st.failUrl = null
    st.failBg = false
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
      releaseBg(cur, key, isBg)
      if (res.reason === 'aborted') return null
      cur.failKey = key
      cur.failReason = res.reason === 'space' ? 'space' : 'fail'
      cur.failUrl = t.url
      cur.failBg = isBg
      cur.failBytes = res.reason === 'space' ? (res.total ?? null) : null
      return null
    }
    if (cur.busyKey === key) {
      cur.busyKey = null
      cur.progress = null
    }
    releaseBg(cur, key, isBg)
    cur.kept = res.record
    cur.raw = res.record
    cur.missing = false
    cur.failKey = null
    cur.failReason = null
    cur.failBytes = null
    cur.failUrl = null
    cur.failBg = false
    return { record: res.record, replaced: res.replaced }
  }

  /** Re-keep the matching track in the background: no toast, same icon states. */
  function backgroundKeep(id: string, t: AudioTrack, stale = false): void {
    void runKeep(id, t, { background: true, stale })
  }

  async function verify(id: string, list: readonly AudioTrack[]): Promise<void> {
    const entryKey = tracksKeyOf(list)
    // The setlist id lands before the new tracks: a verify with the new id
    // but the previous song's list is stale. Its background keep is marked so
    // an empty new list still cancels it, while an empty list from edit mode
    // (same song) never cancels the running re-keep.
    const entryStale =
      prevVerifyId !== null && prevVerifyId !== id && prevVerifyKey === entryKey && list.length > 0
    prevVerifyId = id
    prevVerifyKey = entryKey
    const st = stateFor(id)
    // A background keep started for a previous list of this song must not
    // land once the list moved on: the setlist id lands before the new
    // tracks, and the old URL would be stored under the new song. The
    // running job belongs to the background keep alone here (a tap clears
    // the markers), so aborting it never cancels the musician's own keep.
    // An empty list from the same song (edit mode, list not loaded yet)
    // never aborts: the song and the file did not change. An empty new list
    // after a stale start does abort: the background came from the previous
    // song's list.
    const bgGone = !!st.bgUrl && !list.some((t) => t.url === st.bgUrl)
    if (st.bgKey && st.busyKey === st.bgKey && st.bgUrl && bgGone && (list.length > 0 || st.bgStale)) {
      try {
        opts.pin.cancel(id)
      } catch {
        /* cancel never throws */
      }
      st.bgKey = null
      st.bgUrl = null
      st.bgStale = false
    }
    const tkey = tracksKeyOf(list)
    if (st.verifiedKey === tkey) return
    st.verifiedKey = tkey
    let raw: AudioPinRecord | null = null
    try {
      raw = opts.pin.record(id)
    } catch {
      raw = null
    }
    st.raw = raw
    if (!raw) {
      st.kept = null
      st.missing = false
      return
    }
    const match = list.find((t) => keyOf(t) === raw.key) ?? null
    // The file may be gone (evicted) or replaced even when the track left
    // the list or the record looks stale: always check before showing kept.
    let status: AudioPinCheck = 'none'
    try {
      status = await opts.pin.check(id)
    } catch {
      status = 'none'
    }
    // The song or its list may have moved on while the check ran; a stale
    // answer must not start a keep. The watcher already scheduled a verify
    // with the new list.
    if (opts.songId.value !== id || tracksKeyOf(opts.tracks.value) !== tkey) {
      const latest = stateFor(id)
      if (latest.verifiedKey === tkey) latest.verifiedKey = null
      return
    }
    const cur = stateFor(id)
    if (status === 'missing') {
      cur.missing = true
      cur.kept = null
      if (opts.online.value && match) backgroundKeep(id, match, entryStale)
      return
    }
    cur.missing = false
    cur.kept = raw
    // Stale record: same track, the host replaced the file. Online the new
    // URL downloads in the background and the old file stays until it lands;
    // offline the old file keeps playing.
    if (match && isAudioPinStale(raw, match) && opts.online.value) {
      backgroundKeep(id, match, entryStale)
    }
  }

  watch(
    [() => opts.songId.value, () => opts.tracks.value],
    ([id, list]) => {
      if (!id) return
      stateFor(id)
      void verify(id, list)
    },
    { immediate: true },
  )

  // A song opened offline with an evicted or stale kept file cannot re-keep
  // until the network returns: re-verify then so the background keep starts.
  watch(
    () => opts.online.value,
    (on) => {
      if (!on) return
      const id = opts.songId.value
      if (!id) return
      stateFor(id).verifiedKey = null
      void verify(id, opts.tracks.value)
    },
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

  /** A background re-keep out of space keeps the current track: the footer
   * must not ask for a tap (it would remove the only kept copy). */
  const spaceRetainsKept = computed<boolean>(() => {
    const id = opts.songId.value
    if (!id) return false
    const st = stateOf(id)
    return !!st && st.failReason === 'space' && st.failBg && !!st.kept
  })

  /** The old file still covers the track offline after the host replaced it.
   * Online the player streams the new URL instead. */
  function coversOffline(t: AudioTrack): boolean {
    const id = opts.songId.value
    if (!id) return false
    const st = stateOf(id)
    const raw = st?.raw
    if (!raw || st?.missing) return false
    return keyOf(t) === raw.key
  }

  /** Offline the player goes back to the old kept file (new URL unreachable).
   * Sync so the host can switch the element source and reload on drop. */
  function offlinePlayUrl(t: AudioTrack): string | null {
    if (opts.online.value) return null
    const id = opts.songId.value
    if (!id) return null
    const st = stateOf(id)
    const raw = st?.raw
    if (!raw || st?.missing || t.url === raw.url) return null
    if (keyOf(t) !== raw.key) return null
    if (!opts.tracks.value.some((c) => c.url === t.url)) return null
    return raw.url
  }

  async function matchFallback(url: string): Promise<Blob | null> {
    // Online the player streams the new URL; the old file only stands in
    // for it while offline.
    if (opts.online.value) return null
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
      // Removing the kept track while another one downloads (swap) removes
      // only that record: the store keeps a different-URL job running, and
      // when it lands it becomes the kept track with a first-keep toast.
      // Pass the removed URL so a record B written in the gap is not deleted.
      const removedUrl = st.kept.url
      try {
        await opts.pin.remove(id, removedUrl)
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
      cur.failBg = false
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
    spaceRetainsKept,
    coversOffline,
    offlinePlayUrl,
    matchFallback,
    tap,
  }
}
