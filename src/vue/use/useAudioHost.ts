import { computed, type ComputedRef, type Ref } from 'vue'
import type { AudioArt, AudioTrack } from '@henryavila/titan-chordpro-ui'
import { useAudioRef } from './useAudioRef'
import { useAudioRefBind, type AudioRefBind } from './useAudioRefBind'
import { createAudioPinStore } from './audio-pin'
import { useAudioTracks } from './useAudioTracks'
import { useAudioPinView, type AudioPinFoot, type AudioPinRowState } from './useAudioPinView'
import { audioTrackLabelText } from '../audio-track-label'

/** Extra card props the pin state drives; merged into the card bind. */
export type AudioHostPinBind = {
  hasPin: boolean
  pinStateOf: (t: AudioTrack) => AudioPinRowState
  pinProgressOf: (t: AudioTrack) => number | null
  pinFoot: AudioPinFoot
  pinSpaceBytes: number | null
  pinSpaceRetains: boolean
  keptLabel: string | null
  pinBusy: boolean
  pinBusyProgress: number | null
  pinVisible: boolean
}

export type UseAudioHostOpts = {
  /** Chart source of the song on screen; empty in edit mode. */
  source: Ref<string>
  /** Setlist song id (or `songId`); empty means no pinned lookup. */
  songId: Ref<string>
  online: Ref<boolean>
  title: Ref<string>
  artist: Ref<string>
  art: Ref<AudioArt | null>
  toast: (msg: string) => void
}

/**
 * Everything the reference-audio card owns: the track list, the transport,
 * the kept track on the device, and the card bind (with the pin props).
 * TitanChordpro keeps the chrome around it; the prefetch reads the track
 * helpers back from here.
 */
export function useAudioHost(opts: UseAudioHostOpts): {
  bind: ComputedRef<AudioRefBind & AudioHostPinBind>
  tracksOpen: Ref<boolean>
  audio: ReturnType<typeof useAudioRef>
  url: ComputedRef<string | null>
  key: ComputedRef<string>
  album: ComputedRef<string>
  selectTrack: (t: AudioTrack) => void
  trackChoice: Ref<{ group: string; name: string } | null>
  openingTrackOf: (source: string, chartId?: string) => AudioTrack | null
  tracksOf: (source: string, chartId?: string) => AudioTrack[]
  probeUrls: (urls: readonly string[]) => Promise<void>
  onPin: (t: AudioTrack) => Promise<void>
} {
  const pin = createAudioPinStore()
  const tracksApi = useAudioTracks({
    source: opts.source,
    songId: opts.songId,
    online: opts.online,
    pin,
  })
  const { tracks, track } = tracksApi

  const pinView = useAudioPinView({
    pin,
    songId: opts.songId,
    tracks,
    track,
    online: opts.online,
  })

  /** The kept file still covers its track offline after the host replaced it. */
  function playableCombined(t: AudioTrack): boolean {
    return tracksApi.isPlayable(t) || pinView.coversOffline(t)
  }

  /** The kept bucket first, then the automatic cache, then the network. */
  async function cacheMatchCombined(url: string): Promise<Blob | null> {
    const direct = await tracksApi.cacheMatch(url)
    if (direct) return direct
    return pinView.matchFallback(url)
  }

  /** Offline a stale track keeps showing even when the automatic probe finds
   * nothing: the old kept file covers it. */
  const coveredTrack = computed<AudioTrack | null>(() => {
    if (opts.online.value) return null
    if (track.value) return null
    return tracks.value.find((t) => pinView.coversOffline(t)) ?? null
  })
  const effectiveTrack = computed<AudioTrack | null>(() => track.value ?? coveredTrack.value)

  /** Offline after a replaced file the player goes back to the old kept file
   * (the new URL is unreachable): the source switch also reloads the element. */
  const url = computed(() => {
    const t = effectiveTrack.value
    if (!t) return null
    return pinView.offlinePlayUrl(t) ?? t.url
  })
  const album = computed(() =>
    effectiveTrack.value ? audioTrackLabelText(effectiveTrack.value, tracks.value) : '',
  )
  const key = computed(() => tracks.value.map((t) => t.url).join('|'))
  const audio = useAudioRef(url, {
    identity: opts.songId,
    cacheMatch: cacheMatchCombined,
  })

  const { bind: baseBind, tracksOpen } = useAudioRefBind({
    audio,
    title: opts.title,
    artist: opts.artist,
    art: opts.art,
    tracks,
    track: effectiveTrack,
    playable: playableCombined,
    online: opts.online,
    songId: opts.songId,
  })

  const pinVisible = computed(() => {
    const t = effectiveTrack.value
    if (!t) return false
    if (audio.failed.value.has(t.url)) return false
    return playableCombined(t)
  })

  const bind = computed(
    (): AudioRefBind & AudioHostPinBind => ({
      ...baseBind.value,
      hasPin: pinView.hasPin.value,
      pinStateOf: (t) => pinView.statusOf(t),
      pinProgressOf: (t) => pinView.progressOf(t),
      pinFoot: pinView.foot.value,
      pinSpaceBytes: pinView.spaceBytes.value,
      pinSpaceRetains: pinView.spaceRetainsKept.value,
      keptLabel: pinView.keptLabel.value,
      pinBusy: pinView.busy.value,
      pinBusyProgress: pinView.busyProgress.value,
      pinVisible: pinVisible.value,
    }),
  )

  async function onPin(t: AudioTrack) {
    const done = await pinView.tap(t)
    if (!done) return
    const newLabel = audioTrackLabelText(t, tracks.value)
    const old = done.replaced
    if (old && old.url !== done.record.url) {
      const oldTrack = tracks.value.find((c) => c.group === old.group && c.name === old.name)
      const oldLabel = oldTrack
        ? audioTrackLabelText(oldTrack, tracks.value)
        : old.group
          ? `${old.name} · ${old.group}`
          : old.name
      opts.toast(`No aparelho: ${newLabel} · Saiu ${oldLabel}`)
      return
    }
    opts.toast(`No aparelho: ${newLabel}`)
  }

  return {
    bind,
    tracksOpen,
    audio,
    url,
    key,
    album,
    selectTrack: tracksApi.select,
    trackChoice: tracksApi.choice,
    openingTrackOf: tracksApi.openingTrackOf,
    tracksOf: tracksApi.tracksOf,
    probeUrls: tracksApi.probeUrls,
    onPin,
  }
}
