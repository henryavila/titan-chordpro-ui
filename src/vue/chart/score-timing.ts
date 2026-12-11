import type { model } from '@coderline/alphatab'
import { beatsPerBar, marksPerBeat, scoreClock, type ScoreBarClock, type ScoreBeatMark, type ScoreMoment } from '@henryavila/titan-chordpro-ui'

export type ScoreTiming = {
  text: string
  barCount: number
  seconds: number[]
  /**
   * Click beats that bar really holds, in excerpt order. A full 4/4 bar is 4
   * and a 6/8 bar is 2; a pickup counts only the beats it fills, so a
   * one-quarter anacrusis in 4/4 is 1, not 4.
   */
  beats: number[]
  /**
   * Seconds of one click beat, in excerpt order. A pickup's beat keeps the
   * duration its time signature gives it, so the count stops on its last beat
   * instead of squeezing a whole measure into the shorter bar.
   */
  beatSeconds: number[]
  /**
   * Where each click beat starts, in seconds from the bar's page start, for
   * every pass of the bar. Tempo changes inside the bar and a different tempo
   * between repeats are already applied, so the rail never averages them.
   */
  beatMarks?: ScoreBeatMark[][]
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
  const meters = slice.map((bar) => `${bar.timeSignatureNumerator}/${bar.timeSignatureDenominator}`)
  const fullBeats = meters.map((meter) => beatsPerBar(meter))
  const ticks = slice.map((bar) => Math.max(0, bar.calculateDuration()))
  const fullTicks = slice.map((bar) => Math.max(0, bar.calculateDuration(false)))
  const bars: ScoreBarClock[] = slice.map((bar, index) => ({
    ticks: ticks[index] ?? 0,
    beats: fullBeats[index] ?? 4,
    meter: meters[index] ?? '4/4',
    // The written beat unit (quarter in 4/4, dotted quarter in 6/8), so a
    // pickup counts real beats instead of stretching its short bar.
    beatTicks: (fullBeats[index] ?? 0) > 0 ? (fullTicks[index] ?? 0) / (fullBeats[index] ?? 1) : 0,
    // alphaTab stores tempo positions relative to the full metre, also in a
    // pickup bar. The clock walks the bar's actual ticks, so convert.
    tempos: bar.tempoAutomations.map((change) => ({
      ratio: (ticks[index] ?? 0) > 0 && (fullTicks[index] ?? 0) > (ticks[index] ?? 0)
        ? Math.min(1, Math.max(0, change.ratioPosition * (fullTicks[index] ?? 0) / (ticks[index] ?? 1)))
        : change.ratioPosition,
      bpm: change.value,
    })),
  }))
  const clock = scoreClock(bars, initial, order?.filter((index) => index >= base && index < last).map((index) => index - base))
  const moments = clock.moments.map((moment) => ({
    ...moment,
    bpm: marksPerBeat(moment.meter) === 3 ? (moment.bpm * 2) / 3 : moment.bpm,
  }))
  // A pickup fills less than its written measure: keep the beat its meter
  // gives it and count only the beats it really reaches (a one-quarter
  // anacrusis in 4/4 is one beat, not four squeezed into that quarter).
  const realBeats = slice.map((bar, index) => {
    const full = fullBeats[index] ?? 4
    const actual = ticks[index] ?? 0
    const measure = fullTicks[index] ?? 0
    if (!(actual > 0) || !(measure > 0)) return full
    const covered = Math.min(1, actual / measure) * full
    return Math.max(1, Math.min(full, Math.ceil(covered - 1e-6)))
  })
  const beatSeconds = clock.seconds.map((seconds, index) => {
    const plays = clock.plays[index] ?? 1
    const perPlay = plays > 0 ? seconds / plays : 0
    const actual = ticks[index] ?? 0
    const measure = fullTicks[index] ?? 0
    const scale = actual > 0 && measure > 0 ? measure / actual : 1
    return (perPlay * scale) / Math.max(1, fullBeats[index] ?? 4)
  })
  return {
    text,
    barCount,
    seconds: clock.seconds,
    beats: realBeats,
    beatSeconds,
    beatMarks: clock.beatMarks,
    plays: clock.plays,
    moments,
    start,
  }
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
  /** Zero-based click beat in the bar's page time, counting every pass. */
  index: number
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
 * the page while its beats cycle once per play. `beatMarks[i]` carries the
 * real start of every beat of every pass, computed from the score's ticks and
 * tempo steps; `beatSeconds[i]` is the fallback for hand-written timings, and
 * keeps a pickup honest: the bar is shorter, its beat is not.
 *
 * The beat is measured from the bar's true start in the score clock, never
 * from the first time the page happened to paint that bar: dragging into the
 * middle of a bar has to read the beat that is sounding there.
 */
export function scoreRailAt(
  seconds: readonly number[],
  beats: readonly number[],
  plays: readonly number[],
  t: number,
  beatSeconds: readonly number[] = [],
  beatMarks: readonly (readonly ScoreBeatMark[])[] = [],
): ScoreRail {
  const bar = barAt(seconds, t)
  const firstBeats = Math.max(1, Math.round(beats[0] ?? 4))
  if (bar < 0) return { bar, beat: 0, beats: firstBeats, index: 0 }
  const beatsInBar = Math.max(1, Math.round(beats[bar] ?? firstBeats))
  const passes = Math.max(1, Math.round(plays[bar] ?? 1))
  const duration = seconds[bar] ?? 0
  if (!(duration > 0)) return { bar, beat: 0, beats: beatsInBar, index: 0 }
  const local = t - barStart(seconds, bar)
  const marks = beatMarks[bar] ?? []
  if (marks.length) {
    let found = 0
    for (let i = 0; i < marks.length; i++) {
      if (marks[i]!.at <= local + 1e-6) found = i
      else break
    }
    const mark = marks[found]!
    return { bar, beat: mark.beat, beats: beatsInBar, index: found }
  }
  const beatDur = beatSeconds[bar] && beatSeconds[bar]! > 0
    ? beatSeconds[bar]!
    : duration / (beatsInBar * passes)
  const cycles = beatsInBar * passes
  const index = Math.max(0, Math.min(cycles - 1, Math.floor(local / beatDur)))
  return { bar, beat: index % beatsInBar, beats: beatsInBar, index }
}
