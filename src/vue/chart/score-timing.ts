import type { model } from '@coderline/alphatab'
import { beatsPerBar, marksPerBeat, scoreClock, type ScoreBarClock, type ScoreMoment } from '@henryavila/titan-chordpro-ui'

export type ScoreTiming = {
  text: string
  barCount: number
  seconds: number[]
  /** Plays of each shown bar, in excerpt order. */
  plays: number[]
  /** Click tempo: quarter BPM, or the dotted-quarter BPM in a compound meter. */
  moments: ScoreMoment[]
  start: number
}

/** Bar lengths and click changes for the bars the reference actually shows. */
export function timingFromScore(score: model.Score, text: string, start: number, end?: number, order?: readonly number[]): ScoreTiming {
  const barCount = score.masterBars.length
  const last = Math.min(end ?? barCount, barCount)
  const base = Math.max(0, start - 1)
  const slice = score.masterBars.slice(base, last)
  const initial = score.tempo > 0 ? score.tempo : 120
  const bars: ScoreBarClock[] = slice.map((bar) => {
    const meter = `${bar.timeSignatureNumerator}/${bar.timeSignatureDenominator}`
    const ticks = Math.max(0, bar.calculateDuration())
    const fullTicks = Math.max(0, bar.calculateDuration(false))
    return {
      ticks,
      beats: beatsPerBar(meter),
      meter,
      // alphaTab stores tempo positions relative to the full metre, also in a
      // pickup bar. The clock walks the bar's actual ticks, so convert.
      tempos: bar.tempoAutomations.map((change) => ({
        ratio: ticks > 0 && fullTicks > ticks
          ? Math.min(1, Math.max(0, change.ratioPosition * fullTicks / ticks))
          : change.ratioPosition,
        bpm: change.value,
      })),
    }
  })
  const clock = scoreClock(bars, initial, order?.filter((index) => index >= base && index < last).map((index) => index - base))
  const moments = clock.moments.map((moment) => ({
    ...moment,
    bpm: marksPerBeat(moment.meter) === 3 ? (moment.bpm * 2) / 3 : moment.bpm,
  }))
  return { text, barCount, seconds: clock.seconds, plays: clock.plays, moments, start }
}

/** Seconds of one drawn system, indexed from the excerpt's first bar. */
export function systemSeconds(seconds: readonly number[], start: number, first: number, last: number): number {
  let sum = 0
  for (let bar = first; bar <= last; bar++) sum += seconds[bar - start] ?? 0
  return sum
}

/** Highest play count in one drawn system, indexed from the excerpt's first bar. */
export function systemPlays(plays: readonly number[], start: number, first: number, last: number): number {
  let max = 0
  for (let bar = first; bar <= last; bar++) max = Math.max(max, plays[bar - start] ?? 0)
  return max
}

/**
 * Index into `seconds` of the bar holding the linear playhead `t`.
 * The page time is a sum of plays laid out in file order, so a boundary
 * belongs to the bar that starts there; zero-length bars never hold it.
 * At or before the top (`t <= 0`) there is no bar (-1); at and beyond the
 * end the last played bar holds it.
 */
export function barAt(seconds: readonly number[], t: number): number {
  if (!(t > 0)) return -1
  let start = 0
  let last = -1
  for (let i = 0; i < seconds.length; i++) {
    const duration = seconds[i] ?? 0
    if (!(duration > 0)) continue
    last = i
    const end = start + duration
    if (t >= start && t < end) return i
    start = end
  }
  return last
}
