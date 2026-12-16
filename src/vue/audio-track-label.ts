import { audioTrackLabel, type AudioTrack } from '@henryavila/titan-chordpro-ui'

/**
 * Track name for the player. The group joins after a dot only when another
 * group repeats the name, so the label stays unambiguous. One place: the
 * open card and `useAudioTracks` both read from here.
 */
export function audioTrackLabelText(t: AudioTrack, all: AudioTrack[]): string {
  const l = audioTrackLabel(t, all)
  return l.group ? `${l.name} · ${l.group}` : l.name
}
