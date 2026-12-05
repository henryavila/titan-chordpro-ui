import { computed, ref, watch, type Ref } from 'vue'
import {
  audioTrackLabel,
  audioTrackListOf,
  chartDocument,
  pickAudioTrack,
  type AudioTrack,
} from '@henryavila/titan-chordpro-ui'
import { hasAudio, matchAudio } from './audio-cache'
import type { AudioPinStore } from './audio-pin'
import { audioTrackLabelText } from '../audio-track-label'

export type UseAudioTracksOpts = {
  /** Chart source of the song on screen; empty in edit mode. */
  source: Ref<string>
  /** Setlist song id (or `songId`); empty means no pinned lookup. */
  songId: Ref<string>
  online: Ref<boolean>
  pin: AudioPinStore
}

/**
 * The reference player plays a list of tracks, not a fixed pair. The
 * musician's track keeps playing from song to song (same group and name),
 * the choice is stored on the device on every pick, and read back on mount.
 */
export function useAudioTracks(opts: UseAudioTracksOpts) {
  const tracks = computed<AudioTrack[]>(() => {
    const src = opts.source.value
    if (!src || !src.trim()) return []
    try {
      return audioTrackListOf(src)
    } catch {
      return []
    }
  })

  /** The stored choice. Only `select` writes it — opening a song never does. */
  const choice = ref<{ group: string; name: string } | null>(null)
  try {
    choice.value = opts.pin.choice()
  } catch {
    choice.value = null
  }

  /** URLs of the current list already in the automatic bucket. */
  const cachedUrls = ref<ReadonlySet<string>>(new Set<string>())
  /** URLs whose cache state was already probed (hit or miss). Only a track
   * still outside this set counts as unknown while the probe pends. */
  const knownUrls = ref<ReadonlySet<string>>(new Set<string>())
  /**
   * The probe of the list on screen is still running. While it pends, a track
   * whose cache state is still unknown counts as playable for the offline
   * rule, so switching song offline never crosses a null; when the probe
   * ends the selection is recomputed with the real state.
   */
  const probePending = ref(false)
  let probeGen = 0
  /** Re-probe the current list; neighbour confirmations stay, so switching
   * song offline never crosses a null. Only entries of the current list can
   * go stale, so only those are dropped. */
  async function refreshCurrent(): Promise<void> {
    probePending.value = true
    const gen = ++probeGen
    const list = tracks.value
    const hits = new Set<string>()
    await Promise.all(
      list.map(async (t) => {
        try {
          if (await hasAudio(t.url)) hits.add(t.url)
        } catch {
          /* offline probe only */
        }
      }),
    )
    if (gen !== probeGen) return
    const keep = new Set<string>()
    cachedUrls.value.forEach((u) => {
      if (!tracks.value.some((t) => t.url === u)) keep.add(u)
    })
    hits.forEach((u) => keep.add(u))
    cachedUrls.value = keep
    knownUrls.value = new Set([...knownUrls.value, ...list.map((t) => t.url)])
    probePending.value = false
  }
  watch(tracks, () => {
    probePending.value = true
    void refreshCurrent()
  }, { immediate: true, flush: 'sync' })
  watch(
    () => opts.online.value,
    (on) => {
      // A file may have entered the automatic bucket after the last probe;
      // going offline re-reads it, or a cached track counts as unplayable.
      if (!on) {
        probePending.value = true
        void refreshCurrent()
      }
    },
    { flush: 'sync' },
  )

  /** Confirm URLs present in the automatic bucket (prefetch fills neighbours).
   * Entries only ever join here; `refreshCurrent` drops the stale ones of the
   * list on screen. */
  async function probeUrls(urls: readonly string[]): Promise<void> {
    const hits = new Set<string>()
    await Promise.all(
      (urls ?? []).map(async (u) => {
        try {
          if (u && (await hasAudio(u))) hits.add(u)
        } catch {
          /* offline probe only */
        }
      }),
    )
    const seen = (urls ?? []).filter((u) => !!u)
    if (seen.length) knownUrls.value = new Set([...knownUrls.value, ...seen])
    if (!hits.size) return
    cachedUrls.value = new Set([...cachedUrls.value, ...hits])
  }

  const pinnedUrl = computed<string | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    // The record lives outside Vue reactivity: re-read it whenever the
    // network state moves, so a track kept in this session counts offline.
    void opts.online.value
    try {
      return opts.pin.record(id)?.url ?? null
    } catch {
      return null
    }
  })

  const pinnedChoice = computed<{ group: string; name: string } | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    // Same re-read as the URL above: the choice follows the stored record.
    void opts.online.value
    try {
      const rec = opts.pin.record(id)
      return rec ? { group: rec.group, name: rec.name } : null
    } catch {
      return null
    }
  })

  function isPlayable(t: AudioTrack): boolean {
    const kept = pinnedUrl.value
    if (kept != null && t.url === kept) return true
    // A replaced file still covers its track offline through the old kept
    // file: the record shares the group and name but not the URL. Count it
    // as playable so the offline pick keeps the musician's track instead of
    // switching to another cached one, and so tapping its row switches back.
    const pinned = pinnedChoice.value
    if (pinned && t.group === pinned.group && t.name === pinned.name) return true
    if (cachedUrls.value.has(t.url)) return true
    // Offline, while the probe of the list on screen pends, an unknown track
    // counts as playable so the selection never crosses a null. A neighbour
    // already probed and found absent is known, not unknown: it stays
    // unplayable so a known cached track wins at once. Only tracks of the
    // list on screen qualify; neighbour lists stay strict.
    if (!opts.online.value && probePending.value && !knownUrls.value.has(t.url) && tracks.value.some((c) => c.url === t.url)) {
      return true
    }
    return false
  }

  function pick(list: AudioTrack[]): AudioTrack | null {
    return pickAudioTrack(list, {
      chosen: choice.value,
      pinned: pinnedChoice.value,
      offline: !opts.online.value,
      playable: isPlayable,
    })
  }

  const track = computed<AudioTrack | null>(() => pick(tracks.value))

  function select(t: AudioTrack): void {
    choice.value = { group: t.group, name: t.name }
    try {
      opts.pin.setChoice({ group: t.group, name: t.name })
    } catch {
      /* the choice stays in memory for this mount */
    }
  }

  const label = computed<{ name: string; group: string | null }>(() => {
    const t = track.value
    if (!t) return { name: '', group: null }
    return audioTrackLabel(t, tracks.value)
  })

  const labelText = computed(() => {
    const t = track.value
    if (!t) return ''
    return audioTrackLabelText(t, tracks.value)
  })

  /** The kept file first, then the automatic cache, then the network. */
  async function cacheMatch(url: string): Promise<Blob | null> {
    if (!url) return null
    try {
      const kept = await opts.pin.match(url)
      if (kept) return kept
    } catch {
      /* fall through to the automatic cache */
    }
    try {
      return await matchAudio(url)
    } catch {
      return null
    }
  }

  /** Every track of one chart source, in file order. A file may hold several
   * charts; only the chart that would open counts, never every chart of the
   * file mixed together. Prefetch probes these offline (no fetch), so the
   * offline rule knows them before the musician gets there. */
  function tracksOf(source: string, chartId?: string): AudioTrack[] {
    if (!source || !source.trim()) return []
    try {
      return audioTrackListOf(chartDocument(source, chartId))
    } catch {
      return []
    }
  }

  /** The track that would open in any chart source, with the current choice.
   * Always the online rule (chosen, else first): prefetch probes this
   * candidate to learn its cache state, and the offline rule applies when the
   * song actually opens. A file may hold several charts; only the chart that
   * would open counts, never every chart of the file mixed together. */
  function openingTrackOf(source: string, chartId?: string): AudioTrack | null {
    const list = tracksOf(source, chartId)
    if (!list.length) return null
    try {
      return pickAudioTrack(list, { chosen: choice.value })
    } catch {
      return null
    }
  }

  return { tracks, track, choice, select, label, labelText, cacheMatch, openingTrackOf, tracksOf, probeUrls, isPlayable }
}
