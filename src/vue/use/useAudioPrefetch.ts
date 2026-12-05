import { computed, watch, type Ref } from 'vue'
import type { AudioTrack } from '@henryavila/titan-chordpro-ui'
import { fillAudioCache } from './audio-cache'
import type { useSetlist } from './useSetlist'

export type AudioPrefetchOpts = {
  setlist: Pick<ReturnType<typeof useSetlist>, 'on' | 'list' | 'si' | 'current' | 'sourceAt'>
  prefetchAll: () => boolean
  hostSource: () => string
  screenChartId: () => string
  /** The chart the musician chose for a song, if they chose one. */
  chartPicked: (songId: string) => string | undefined
  /** The stored track choice. Picking a track re-runs the fill below. */
  choice: Ref<{ group: string; name: string } | null>
  openingTrackOf: (source: string, chartId?: string) => AudioTrack | null
  /** Confirm URLs present in the automatic bucket, so the offline rule sees them. */
  probeUrls: (urls: readonly string[]) => Promise<void>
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
   * already has, else the programmed id, else the file default.
   */
  function chartIdFor(songId: string, programmed: string): string | undefined {
    const picked = songId ? opts.chartPicked(songId) : undefined
    if (opts.setlist.current.value?.id === songId) {
      return opts.screenChartId() || picked || programmed || undefined
    }
    return picked || programmed || undefined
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
      return { src: opts.setlist.sourceAt(i), chart: chartIdFor(song.id, String(song.chartId ?? '')) }
    })
  })

  watch(
    [targets, opts.choice],
    ([list]) => {
      for (const t of list) {
        if (!t.src) continue
        const open = opts.openingTrackOf(t.src, t.chart)
        if (open) void fillAudioCache(open.url).then(() => opts.probeUrls([open.url]))
      }
    },
    { immediate: true },
  )
}
