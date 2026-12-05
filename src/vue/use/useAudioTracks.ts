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
  let probeGen = 0
  /** Re-probe the current list; neighbour confirmations stay, so switching
   * song offline never crosses a null. Only entries of the current list can
   * go stale, so only those are dropped. */
  async function refreshCurrent(): Promise<void> {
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
  }
  watch(tracks, () => {
    void refreshCurrent()
  }, { immediate: true })
  watch(
    () => opts.online.value,
    (on) => {
      // A file may have entered the automatic bucket after the last probe;
      // going offline re-reads it, or a cached track counts as unplayable.
      if (!on) void refreshCurrent()
    },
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
    if (!hits.size) return
    cachedUrls.value = new Set([...cachedUrls.value, ...hits])
  }

  const pinnedUrl = computed<string | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    try {
      return opts.pin.record(id)?.url ?? null
    } catch {
      return null
    }
  })

  const pinnedChoice = computed<{ group: string; name: string } | null>(() => {
    const id = opts.songId.value
    if (!id) return null
    try {
      const rec = opts.pin.record(id)
      return rec ? { group: rec.group, name: rec.name } : null
    } catch {
      return null
    }
  })

  function isPlayable(t: AudioTrack): boolean {
    const kept = pinnedUrl.value
    return (kept != null && t.url === kept) || cachedUrls.value.has(t.url)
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

  /** The track that would open in any chart source, with the current choice.
   * A file may hold several charts; only the chart that would open counts,
   * never every chart of the file mixed together. */
  function openingTrackOf(source: string, chartId?: string): AudioTrack | null {
    if (!source || !source.trim()) return null
    try {
      return pick(audioTrackListOf(chartDocument(source, chartId)))
    } catch {
      return null
    }
  }

  return { tracks, track, choice, select, label, labelText, cacheMatch, openingTrackOf, probeUrls, isPlayable }
}
