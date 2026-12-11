/**
 * Musical time of a Guitar Pro / MusicXML excerpt, without the engraver.
 *
 * A bar's length is MIDI ticks (960 per quarter). Tempo changes inside the
 * bar are ratios of that length. The result is seconds the page can walk.
 * It does not read ChordPro marks or estimate a lyric row.
 */

export const SCORE_TICKS_PER_QUARTER = 960

export type ScoreTempoChange = { ratio: number; bpm: number }

export type ScoreBarClock = {
  /** MIDI ticks in the bar, pickup included when the file says so. */
  ticks: number
  /** Click beats in the bar (4/4 is 4, 6/8 is 2). */
  beats: number
  /** Written meter, such as `4/4`. */
  meter: string
  /**
   * MIDI ticks of one written click beat (a quarter in 4/4, a dotted quarter
   * in 6/8). Defaults to `ticks / beats`; a pickup whose real length is not a
   * whole number of beats needs the written unit passed in, or the count
   * would be squeezed into the short bar.
   */
  beatTicks?: number
  tempos?: readonly ScoreTempoChange[]
}

/** A point where the click's tempo or meter changes. `bpm` is the quarter-note tempo. */
export type ScoreMoment = { at: number; bpm: number; beats: number; meter: string }

/** Start of one click beat inside a bar, in seconds from the bar's page start. */
export type ScoreBeatMark = { at: number; beat: number }

function ticksToSec(ticks: number, bpm: number): number {
  return (Math.max(0, ticks) * 60) / (Math.max(1, bpm) * SCORE_TICKS_PER_QUARTER)
}

/** One bar walked in isolation: total seconds, tempo steps with play offsets, and the outgoing tempo. */
function walkBarClock(bar: ScoreBarClock, tempoIn: number): {
  sec: number
  steps: Array<{ offset: number; tick: number; bpm: number }>
  tempoOut: number
} {
  const duration = Math.max(0, bar.ticks)
  const changes = [...(bar.tempos ?? [])]
    .filter((change) => Number.isFinite(change.bpm) && change.bpm > 0)
    .sort((a, b) => a.ratio - b.ratio)
  let tempo = tempoIn
  let cursor = 0
  let sec = 0
  const steps: Array<{ offset: number; tick: number; bpm: number }> = []
  for (const change of changes) {
    if (change.ratio > 0) break
    tempo = Math.max(1, change.bpm)
  }
  steps.push({ offset: 0, tick: 0, bpm: tempo })
  for (const change of changes) {
    if (change.ratio <= 0) continue
    const tick = Math.min(duration, Math.max(0, change.ratio) * duration)
    const delta = tick - cursor
    if (delta > 0) {
      sec += ticksToSec(delta, tempo)
      cursor = tick
    }
    tempo = Math.max(1, change.bpm)
    steps.push({ offset: sec, tick, bpm: tempo })
  }
  const rest = duration - cursor
  if (rest > 0) sec += ticksToSec(rest, tempo)
  return { sec, steps, tempoOut: tempo }
}

/** Seconds from the bar's start to `tick`, following the bar's own tempo steps. */
function secAtTick(steps: readonly { offset: number; tick: number; bpm: number }[], tick: number): number {
  let step = steps[0]!
  for (const candidate of steps) {
    if (candidate.tick <= tick + 1e-9) step = candidate
    else break
  }
  return step.offset + ticksToSec(tick - step.tick, step.bpm)
}

/**
 * Click beats of one play of a bar, in seconds from that play's start.
 *
 * Boundaries come from the bar's ticks and tempo steps, never from an average:
 * a bar that changes tempo midway has short beats before the change and long
 * beats after it. A pickup that only reaches part of a beat still counts the
 * beats it starts, which is what lets the counter land on beat 1 again when a
 * repeated pickup starts over.
 */
function playBeatMarks(bar: ScoreBarClock, walked: ReturnType<typeof walkBarClock>): ScoreBeatMark[] {
  const beats = Math.max(1, Math.round(bar.beats))
  const beatTicks = bar.beatTicks && bar.beatTicks > 0 ? bar.beatTicks : bar.ticks / beats
  if (!(beatTicks > 0)) return [{ at: 0, beat: 0 }]
  const marks: ScoreBeatMark[] = []
  for (let beat = 0; beat < beats; beat++) {
    const tick = beat * beatTicks
    if (beat > 0 && tick >= bar.ticks - 1e-9) break
    marks.push({ at: secAtTick(walked.steps, Math.min(tick, bar.ticks)), beat })
  }
  return marks
}

/**
 * Seconds of each bar, and the moments the click follows.
 * `initialBpm` is the tempo in force before the first bar.
 *
 * `playOrder` is an optional list of bar indices in the order they are
 * played (repeats, alternate endings and directions expanded). Without it,
 * every bar counts once in file order. With it, the tempo carries in play
 * order, `seconds[i]` sums every play of bar `i` (0 when never played) and
 * `plays[i]` counts those plays. Moments stay in the linear page time: bars
 * laid out in file order, each taking its summed seconds.
 */
export function scoreClock(
  bars: readonly ScoreBarClock[],
  initialBpm: number,
  playOrder?: readonly number[],
): { seconds: number[]; moments: ScoreMoment[]; plays: number[]; beatMarks: ScoreBeatMark[][] } {
  let tempo = Math.max(1, initialBpm)
  let at = 0
  const seconds: number[] = []
  const moments: ScoreMoment[] = []
  const beatMarks = bars.map((): ScoreBeatMark[] => [])
  const push = (bpm: number, beats: number, meter: string) => {
    const last = moments[moments.length - 1]
    if (last && last.at === at && last.bpm === bpm && last.beats === beats && last.meter === meter) return
    if (last && last.bpm === bpm && last.beats === beats && last.meter === meter) return
    moments.push({ at, bpm, beats, meter })
  }

  if (playOrder === undefined) {
    for (let index = 0; index < bars.length; index++) {
      const bar = bars[index]!
      const walked = walkBarClock(bar, tempo)
      tempo = walked.tempoOut
      const barStart = at
      for (const step of walked.steps) {
        at = barStart + step.offset
        push(step.bpm, bar.beats, bar.meter)
      }
      at = barStart + walked.sec
      seconds.push(walked.sec)
      beatMarks[index] = playBeatMarks(bar, walked)
    }

    if (!moments.length) moments.push({ at: 0, bpm: tempo, beats: 4, meter: '4/4' })
    return { seconds, moments, plays: bars.map(() => 1), beatMarks }
  }

  // Play order: walk the plays for the tempo, lay the moments out in page time.
  type PlayEvent = { offset: number; bpm: number; beats: number; meter: string }
  type Play = { bar: number; duration: number; events: PlayEvent[]; marks: ScoreBeatMark[] }
  const playList: Play[] = []
  const totals = new Array<number>(bars.length).fill(0)
  const playCounts = new Array<number>(bars.length).fill(0)
  for (const index of playOrder) {
    if (!Number.isInteger(index) || index < 0 || index >= bars.length) continue
    const bar = bars[index]!
    const walked = walkBarClock(bar, tempo)
    tempo = walked.tempoOut
    const events: PlayEvent[] = walked.steps.map((step) => ({
      offset: step.offset,
      bpm: step.bpm,
      beats: bar.beats,
      meter: bar.meter,
    }))
    playList.push({ bar: index, duration: walked.sec, events, marks: playBeatMarks(bar, walked) })
    totals[index]! += walked.sec
    playCounts[index]! += 1
  }

  const barStart = new Array<number>(bars.length).fill(0)
  {
    let start = 0
    for (let i = 0; i < bars.length; i++) {
      barStart[i] = start
      start += totals[i]!
    }
  }
  const consumed = new Array<number>(bars.length).fill(0)
  const linear: Array<ScoreMoment & { seq: number }> = []
  {
    let seq = 0
    for (const play of playList) {
      const base = barStart[play.bar]! + consumed[play.bar]!
      for (const event of play.events) {
        linear.push({ at: base + event.offset, bpm: event.bpm, beats: event.beats, meter: event.meter, seq: seq++ })
      }
      // A repeat starts the counter over: the pass's own tempo gives its
      // beat boundaries, so pass 2 begins on beat 1 even when pass 1 was a
      // fractional pickup or ran at another tempo. The offset is inside the
      // bar's page time, not the song's.
      for (const mark of play.marks) {
        beatMarks[play.bar]!.push({ at: consumed[play.bar]! + mark.at, beat: mark.beat })
      }
      consumed[play.bar]! += play.duration
    }
  }
  linear.sort((a, b) => a.at - b.at || a.seq - b.seq)
  for (const { at: momentAt, bpm, beats, meter } of linear) {
    const last = moments[moments.length - 1]
    if (last && last.bpm === bpm && last.beats === beats && last.meter === meter) continue
    moments.push({ at: momentAt, bpm, beats, meter })
  }

  if (!moments.length) moments.push({ at: 0, bpm: tempo, beats: 4, meter: '4/4' })
  return { seconds: totals, moments, plays: playCounts, beatMarks }
}
