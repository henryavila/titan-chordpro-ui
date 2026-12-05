import { computed, ref, type ComputedRef, type Ref } from 'vue'
import type { AudioArt, AudioTrack } from '@henryavila/titan-chordpro-ui'
import type { useAudioRef } from './useAudioRef'

type AudioState = Pick<
  ReturnType<typeof useAudioRef>,
  'playing' | 'current' | 'duration' | 'error' | 'failed'
>

/** Props of the open card and its track list. */
export type AudioRefBind = {
  playing: boolean
  current: number
  duration: number
  error: boolean
  failed: ReadonlySet<string>
  playable: (t: AudioTrack) => boolean
  offline: boolean
  title: string
  artist: string
  art?: string | null
  artWidth?: number
  artHeight?: number
  tracks: AudioTrack[]
  track: AudioTrack | null
}

/**
 * The card binds read from many places; this keeps the mount in one piece —
 * props and the track-list flag the viewer pins the chrome with.
 */
export function useAudioRefBind(deps: {
  audio: AudioState
  title: Ref<string>
  artist: Ref<string>
  art: Ref<AudioArt | null>
  tracks: Ref<AudioTrack[]>
  track: Ref<AudioTrack | null>
  playable: (t: AudioTrack) => boolean
  online: Ref<boolean>
}): {
  bind: ComputedRef<AudioRefBind>
  /** Which track list the musician is choosing: like any open sheet, it pins the chrome. */
  tracksOpen: Ref<boolean>
} {
  const tracksOpen = ref(false)
  const bind = computed((): AudioRefBind => ({
    playing: deps.audio.playing.value,
    current: deps.audio.current.value,
    duration: deps.audio.duration.value,
    error: deps.audio.error.value,
    failed: deps.audio.failed.value,
    playable: deps.playable,
    offline: !deps.online.value,
    title: deps.title.value,
    artist: deps.artist.value,
    art: deps.art.value?.url,
    artWidth: deps.art.value?.width,
    artHeight: deps.art.value?.height,
    tracks: deps.tracks.value,
    track: deps.track.value,
  }))
  return { bind, tracksOpen }
}
