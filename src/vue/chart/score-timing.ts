import type { model } from '@coderline/alphatab'
import { beatsPerBar, marksPerBeat, scoreClock, type ScoreBarClock, type ScoreMoment } from '@henryavila/titan-chordpro-ui'

export type ScoreTiming = {
  text: string
  barCount: number
  seconds: number[]
  /** Click beats of each shown bar, in excerpt order (4/4 is 4, 6/8 is 2). */
  beats: number[]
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
  return { text, barCount, seconds: clock.seconds, beats: bars.map((bar) => bar.beats), plays: clock.plays, moments, start }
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

/** Beat rail of the Partitura reading: the bar and click beat under the playhead. */
export type ScoreRail = {
  /** Index of the bar holding `t`, or -1 at/before the top. */
  bar: number
  /** Zero-based click beat inside that bar (0 is the downbeat). */
  beat: number
  /** Click beats in that bar, from its time signature. */
  beats: number
}

/** Start of a bar in linear page time; zero-length bars consume nothing. */
function barStart(seconds: readonly number[], bar: number): number {
  let start = 0
  for (let i = 0; i < bar; i++) start += seconds[i] ?? 0
  return start
}

/**
 * The beat rail's position, on the same clock as the band.
 *
 * `seconds[i]` is the whole page time of bar `i`, so a bar with repeats holds
 * the page while its beats cycle once per play. That keeps the click resetting
 * to 1 exactly when the band reaches the next bar, and honours the bar's time
 * signature instead of a song-wide count. `t` is the linear playhead, never a
 * fraction of the scroll.
 *
 * `anchor` is where this bar entered the rendered page (defaults to its true
 * barline). The band changes bar on the scroll clock's update, which can land
 * inside the new bar; anchoring the first beat there makes the rail read 1 on
 * the same frame the band moves, instead of arriving already on beat 2.
 */
export function scoreRailAt(
  seconds: readonly number[],
  beats: readonly number[],
  plays: readonly number[],
  t: number,
  anchor?: number,
): ScoreRail {
  const bar = barAt(seconds, t)
  const firstBeats = Math.max(1, Math.round(beats[0] ?? 4))
  if (bar < 0) return { bar, beat: 0, beats: firstBeats }
  const beatsInBar = Math.max(1, Math.round(beats[bar] ?? firstBeats))
  const passes = Math.max(1, Math.round(plays[bar] ?? 1))
  const duration = seconds[bar] ?? 0
  if (!(duration > 0)) return { bar, beat: 0, beats: beatsInBar }
  const offset = Math.max(0, t - (anchor ?? barStart(seconds, bar)))
  const cycles = beatsInBar * passes
  const index = Math.max(0, Math.min(cycles - 1, Math.floor((offset / duration) * cycles)))
  return { bar, beat: index % beatsInBar, beats: beatsInBar }
}
