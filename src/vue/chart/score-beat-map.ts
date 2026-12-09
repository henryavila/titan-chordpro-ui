import type { model } from '@coderline/alphatab'

/**
 * Musical position of a beat, stable across the player's and the drawn
 * private score copies: `${masterBar}:${voice}:${beat}` (all 0-based).
 * The two scores come from the same isolated excerpt, so beat order inside
 * a bar matches and ids (regenerated per copy) are never used.
 */
export type ScoreBeatKey = string

function masterIndexOf(beat: model.Beat): number {
  const bar = beat.voice?.bar as unknown as
    | { masterBar?: { index?: number }; index?: number }
    | null
    | undefined
  const viaMaster = bar?.masterBar
  if (viaMaster && typeof viaMaster.index === 'number') return viaMaster.index
  return typeof bar?.index === 'number' ? bar.index : 0
}

export function beatKeyOf(beat: model.Beat): ScoreBeatKey {
  return `${masterIndexOf(beat)}:${beat.voice?.index ?? 0}:${beat.index ?? 0}`
}

/** 1-based master bar holding the beat (for the "Compasso N" live text). */
export function barOfBeatKey(key: ScoreBeatKey): number {
  const master = Number(key.split(':')[0])
  return Number.isInteger(master) && master >= 0 ? master + 1 : 0
}

function beatsOfTrack(score: model.Score, track: number): model.Beat[] {
  const target = (score as unknown as { tracks?: unknown } | null | undefined)?.tracks as
    | Array<{
        staves?: Array<{
          bars?: Array<{
            voices?: Array<{ beats?: Array<model.Beat | null | undefined> | null | undefined } | null | undefined>
          } | null | undefined>
        } | null | undefined>
      } | null | undefined>
    | undefined
  if (!Array.isArray(target)) return []
  const out: model.Beat[] = []
  for (const staff of target[track - 1]?.staves ?? []) {
    for (const bar of staff?.bars ?? []) {
      for (const voice of bar?.voices ?? []) {
        for (const beat of voice?.beats ?? []) if (beat) out.push(beat)
      }
    }
  }
  return out
}

/** First beat of the 1-based track in file order, or null on an empty track. */
export function findScoreBeat(
  score: model.Score,
  track: number,
  key: ScoreBeatKey,
): model.Beat | null {
  for (const beat of beatsOfTrack(score, track)) if (beatKeyOf(beat) === key) return beat
  return null
}

/** Key of the first beat at or after the 0-based master bar: where the cursor sits before the first ▶. */
export function firstBeatKeyOfTrack(
  score: model.Score,
  track: number,
  fromMaster = 0,
): ScoreBeatKey | null {
  for (const beat of beatsOfTrack(score, track)) {
    if (masterIndexOf(beat) >= fromMaster) return beatKeyOf(beat)
  }
  return null
}

/** Every beat key of the track, in file order (repeats unfolded by the caller). */
export function beatKeysOfTrack(score: model.Score, track: number): ScoreBeatKey[] {
  return beatsOfTrack(score, track).map(beatKeyOf)
}
