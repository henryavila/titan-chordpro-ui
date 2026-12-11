/** What the reader is looking at, and whether its clock has paper/time to walk. */
export type ReadingRollGate = {
  /** Partitura reading: the playhead also drives the bar band and its repeats. */
  scoreReading: boolean
  /** The score clock has real seconds for this excerpt. */
  scoreClockReady: boolean
  /** A `{duration:}` is present (Cifra/Letra only). */
  hasDuration: boolean
  /** Pixels the column has left to scroll. */
  scrollRoom: number
}

/**
 * Rolar is live only when it has somewhere to go.
 *
 * The Partitura reading is the one exception: there, Rolar is also the
 * playhead that walks the bar band and its repeats, so it stays live on a
 * score that fits the screen — it moves the band and simply does not scroll.
 * Cifra/Letra still need paper and a declared duration.
 */
export function readingRollEnabled(gate: ReadingRollGate): boolean {
  if (gate.scoreReading) return gate.scoreClockReady
  return gate.hasDuration && gate.scrollRoom > 1
}

export function calcScrollSpeed(
  contentHeight: number,
  durationSeconds: number | null,
  bpm: number | null,
): number {
  if (contentHeight > 0 && durationSeconds && durationSeconds > 0) {
    return contentHeight / durationSeconds
  }
  if (bpm && bpm > 0) {
    return bpm * 0.25
  }
  return 30
}

export function adjustScrollSpeed(current: number, direction: 'up' | 'down'): number {
  const factor = direction === 'up' ? 1.15 : 1 / 1.15
  return Math.max(5, Math.round(current * factor * 10) / 10)
}

/**
 * Human fine-tuning of the auto-scroll clock: ±12% per press, 0.3×–3×.
 * The base pace comes from the musical timeline, not from this factor.
 */
export function adjustScrollMultiplier(mul: number, direction: 'up' | 'down'): number {
  const next = direction === 'up' ? mul * 1.12 : mul / 1.12
  return Math.max(0.3, Math.min(3, +next.toFixed(3)))
}
