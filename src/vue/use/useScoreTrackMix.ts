import { ref } from 'vue'
import type { ScorePlayer } from '../chart/score-player'
import type { ScorePlaybackSource } from './score-playback-state'

/**
 * Whole-song Faixas mix (Partitura reading only): 1-based file track index
 * → muted/soloed. Solo cards ignore it (all guards return early).
 */
export function useScoreTrackMix(
  source: ScorePlaybackSource,
  opts: { isWholeSong: () => boolean; getPlayer: () => ScorePlayer | null },
) {
  /** Faixas mix (whole-song only): 1-based file track index → muted/soloed. */
  const muted = ref<Record<number, boolean>>({})
  const soloed = ref<Record<number, boolean>>({})

  /** Every 1-based file track index, for the Faixas shortcuts. */
  function allTrackIndexes(): number[] {
    const count = source.getScore()?.tracks.length ?? 0
    return Array.from({ length: count }, (_, i) => i + 1)
  }

  function applyTrackMix(): void {
    const player = opts.getPlayer()
    if (!player || !opts.isWholeSong()) return
    for (const index of allTrackIndexes()) {
      player.setTrackMute(index, muted.value[index] === true)
      player.setTrackSolo(index, soloed.value[index] === true)
    }
  }

  /** Faixas: mute or unmute one file track (whole-song reading only). */
  function setTrackMute(index: number, mute: boolean): void {
    if (!opts.isWholeSong()) return
    muted.value = { ...muted.value, [index]: mute }
    opts.getPlayer()?.setTrackMute(index, mute)
  }

  /** Faixas: solo or unsolo one file track (whole-song reading only). */
  function setTrackSolo(index: number, solo: boolean): void {
    if (!opts.isWholeSong()) return
    soloed.value = { ...soloed.value, [index]: solo }
    opts.getPlayer()?.setTrackSolo(index, solo)
  }

  /** "Só esta faixa": hear only the reading track, to play along with the record. */
  function soloReadingTrack(): void {
    if (!opts.isWholeSong()) return
    const reading = source.getTrack()
    const next: Record<number, boolean> = {}
    for (const index of allTrackIndexes()) next[index] = index === reading
    soloed.value = next
    muted.value = { ...muted.value, [reading]: false }
    applyTrackMix()
  }

  /** "Tudo menos esta faixa": mute only the reading track, to play its part. */
  function muteReadingTrack(): void {
    if (!opts.isWholeSong()) return
    const reading = source.getTrack()
    const next: Record<number, boolean> = {}
    for (const index of allTrackIndexes()) next[index] = index === reading
    muted.value = next
    soloed.value = {}
    applyTrackMix()
  }

  function resetMix(): void {
    muted.value = {}
    soloed.value = {}
  }

  return {
    muted,
    soloed,
    allTrackIndexes,
    applyTrackMix,
    setTrackMute,
    setTrackSolo,
    soloReadingTrack,
    muteReadingTrack,
    resetMix,
  }
}
