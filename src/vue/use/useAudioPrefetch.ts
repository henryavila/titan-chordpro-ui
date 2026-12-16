import { computed, watch, type Ref } from 'vue'
import type { AudioTrack } from '@henryavila/titan-chordpro-ui'
import { fillAudioCache } from './audio-cache'
import type { useSetlist } from './useSetlist'

export type AudioPrefetchOpts = {
  setlist: Pick<ReturnType<typeof useSetlist>, 'on' | 'list' | 'si' | 'current' | 'sourceAt'>
  prefetchAll: () => boolean
  hostSource: () => string
  screenChartId: () => string
  /**
   * The chart the musician chose for a song, while it is still the programmed
   * one. The host may reprogram the song (`followProgram` drops the pick when
   * `programmed` changes); a stale pick never wins over the current program.
   */
  chartPicked: (songId: string, programmed: string) => string | undefined
  /** The stored track choice. Picking a track re-runs the fill below. */
  choice: Ref<{ group: string; name: string } | null>
  openingTrackOf: (source: string, chartId?: string) => AudioTrack | null
  /** Every track of one chart, in file order. Probed offline (no fetch). */
  tracksOf: (source: string, chartId?: string) => AudioTrack[]
  /** Confirm URLs present in the automatic bucket, so the offline rule sees them. */
  probeUrls: (urls: readonly string[]) => Promise<void>
  /** Offline the probe runs without the fetch, so the rule knows the files. */
  online: Ref<boolean>
}

/**
 * Fill the automatic cache with only the track that would open in each song
 * (the song on screen and its neighbours, or every song with `prefetchAll`).
 * One chart per song, never every chart of a file mixed together.
 */
export function useAudioPrefetch(opts: AudioPrefetchOpts): void {
  /**
   * The chart a target would open. The song on screen uses the chart on
   * screen (the musician may have switched); a neighbour uses the choice it
   * already has while that choice still matches the programmed id, else the
   * programmed id, else the file default.
   */
  function chartIdFor(songId: string, programmed: string): string | undefined {
    const clean = String(programmed ?? '').trim()
    const picked = songId ? opts.chartPicked(songId, clean) : undefined
    if (opts.setlist.current.value?.id === songId) {
      return opts.screenChartId() || picked || clean || undefined
    }
    return picked || clean || undefined
  }

  const targets = computed(() => {
    if (!opts.setlist.on.value) return [{ src: opts.hostSource(), chart: opts.screenChartId() }]
    const songs = opts.setlist.list.value
    const at = opts.setlist.si.value
    const idxs = opts.prefetchAll()
      ? songs.map((_, i) => i)
      : [at - 1, at, at + 1].filter((i) => i >= 0 && i < songs.length)
    return idxs.map((i) => {
      const song = songs[i]!
      return { src: opts.setlist.sourceAt(i), chart: chartIdFor(song.id, String(song.chartId ?? '').trim()) }
    })
  })

  watch(
    [targets, opts.choice, opts.online],
    ([list]) => {
      const offline = !opts.online.value
      for (const t of list) {
        if (!t.src) continue
        if (offline) {
          // No fetch offline: only confirm what is already in the automatic
          // bucket, so the offline rule knows the neighbour files.
          const all = opts.tracksOf(t.src, t.chart)
          if (all.length) void opts.probeUrls(all.map((a) => a.url))
          continue
        }
        const open = opts.openingTrackOf(t.src, t.chart)
        if (open) void fillAudioCache(open.url).then(() => opts.probeUrls([open.url]))
      }
    },
    { immediate: true },
  )
}
