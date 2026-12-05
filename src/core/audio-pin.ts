import { audioTrackKey } from './audio-tracks'
import { STORE_KEYS } from './storage'

/** Own Cache Storage bucket: the automatic cache LRU and caps never touch it. */
export const AUDIO_PIN_CACHE_NAME = 'titan-chordpro-audio-pinned-v1'
/** Last chosen track (group + name), shared across songs. */
export const AUDIO_TRACK_CHOICE_KEY: string = STORE_KEYS.audioTrackChoice

export type AudioPinRecord = {
  key: string
  group: string
  name: string
  url: string
  bytes: number
  at: number
}

const PIN_PREFIX: string = STORE_KEYS.audioPinPrefix

export function audioPinStorageKey(songId: string): string {
  return `${PIN_PREFIX}${songId}`
}

function isRecordShape(data: unknown): data is Record<string, unknown> {
  return !!data && typeof data === 'object' && !Array.isArray(data)
}

/** Parses a stored pin record; anything off-shape (or off-identity) is `null`. */
export function readAudioPinRecord(raw: string | null): AudioPinRecord | null {
  if (typeof raw !== 'string' || !raw) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecordShape(data)) return null
  const { key, group, name, url, bytes, at } = data
  if (typeof key !== 'string') return null
  if (typeof group !== 'string' || typeof name !== 'string' || !name) return null
  if (typeof url !== 'string' || !url) return null
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return null
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  if (key !== audioTrackKey({ group, name })) return null
  return { key, group, name, url, bytes, at }
}

/** Same track (group + name) but the host replaced the file (another URL). */
export function isAudioPinStale(
  record: AudioPinRecord | null | undefined,
  track: { group: string; name: string; url: string } | null | undefined,
): boolean {
  if (!record || !track) return false
  if (
    typeof record.group !== 'string' ||
    typeof record.name !== 'string' ||
    typeof record.url !== 'string'
  ) {
    return false
  }
  if (typeof track.group !== 'string' || typeof track.name !== 'string') return false
  if (typeof track.url !== 'string') return false
  return audioTrackKey(record) === audioTrackKey(track) && record.url !== track.url
}

export function readTrackChoice(raw: string | null): { group: string; name: string } | null {
  if (typeof raw !== 'string' || !raw) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecordShape(data)) return null
  const { group, name } = data
  if (typeof group !== 'string' || typeof name !== 'string' || !name) return null
  return { group, name }
}
