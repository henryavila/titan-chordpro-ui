import { ref, type Ref } from 'vue'

export type PlaybackConfirm = {
  /**
   * ▶ requested, waiting for real playback: the engine reports `playing`
   * before the worklet produces samples (worker still warming up, SoundFont
   * still decoding), so the bar stays busy until the playing state AND
   * advancing position time both arrive. A musician sees busy, not ❚❚
   * with silence and a frozen cursor.
   */
  readonly starting: Ref<boolean>
  /** Forget every pending confirmation (new excerpt, close, teardown). */
  reset(): void
  /**
   * ▶ requested: hold the bar busy until the engine reports `playing` AND
   * position time advances twice past the pre-play baseline. One lone tick
   * can precede a worklet stall, so a single event is not real playback.
   */
  requestPlay(): void
  /**
   * ▶ while busy (before real playback confirmed): cancel back to paused.
   * The button is disabled while busy, so this is only reachable
   * programmatically or after an auto-pause stalled the confirmation.
   */
  cancel(): void
  /** The engine reported `playing`: confirm if advancing time arrived too. */
  notePlaying(): void
  /**
   * The engine reported `paused`. A paused echo from the stop()-rewind
   * inside play() must not cancel the pending confirmation (we still own
   * the session); any other pause — another card sounding, hidden tab,
   * track end — drops it, so a stalled confirmation cannot stick.
   */
  notePaused(ownSession: boolean): void
  /**
   * A position event arrived: advance the confirmation when time moves.
   * Seeks (alphaTab `positionChanged` with `isSeek`, from note taps during
   * warm-up) only refresh the clock — they never count as audible advance.
   */
  notePosition(ms: number, tick: number, isSeek?: boolean): void
  /**
   * Whether a beat at this tick may move the cursor. Beats behind the play
   * request are stale scheduler echoes (the armed ▶ briefly rewinds through
   * stop() before jumping to the tapped tick), so they are ignored until
   * forward progress lifts the floor — then repeats flow again. A repeat
   * landing behind the request tick before any forward beat is held the
   * same way until the playhead re-passes it: rare and self-correcting.
   * Pass null when the tick is unknown (accepted, floor kept).
   */
  acceptBeat(tick: number | null): boolean
  /** A deliberate repositioning (tap) is authoritative: lift the floor. */
  liftFloor(): void
}

/**
 * Busy-until-audible confirmation for one Ouvir bar. The owner keeps the
 * session/bookkeeping (sounding card, cursor, toolbar element); this unit
 * only decides when `playing` may flip on. Constructed per bar open — it
 * holds no engine references, so dropping the player just resets it.
 */
export function createPlaybackConfirm(playing: Ref<boolean>): PlaybackConfirm {
  const starting = ref(false)
  let rawPlaying = false
  let lastMs: number | null = null
  let confirmBaseMs: number | null = null
  let firstAdvanceMs: number | null = null
  let lastTick: number | null = null
  let floorTick: number | null = null

  function confirmIfReady(): void {
    if (
      starting.value &&
      rawPlaying &&
      firstAdvanceMs !== null &&
      lastMs !== null &&
      lastMs > firstAdvanceMs
    ) {
      starting.value = false
      playing.value = true
    }
  }

  return {
    starting,
    reset(): void {
      starting.value = false
      rawPlaying = false
      lastMs = null
      lastTick = null
      confirmBaseMs = null
      firstAdvanceMs = null
      floorTick = null
    },
    requestPlay(): void {
      confirmBaseMs = lastMs
      firstAdvanceMs = null
      floorTick = lastTick
      starting.value = true
      playing.value = false
    },
    cancel(): void {
      starting.value = false
      rawPlaying = false
    },
    notePlaying(): void {
      rawPlaying = true
      confirmIfReady()
    },
    notePaused(ownSession: boolean): void {
      rawPlaying = false
      playing.value = false
      if (!ownSession) starting.value = false
    },
    notePosition(ms: number, tick: number, isSeek = false): void {
      lastMs = ms
      lastTick = tick
      // A seek repositions the playhead (a tap preview arms it) without
      // sounding: it refreshes the clock above but never advances the
      // confirmation, or taps during warm-up would confirm "playing" silent.
      if (isSeek) return
      if (!starting.value) return
      const base = confirmBaseMs
      if (!(base === null ? ms > 0 : ms > base)) return
      // Time advanced past the pre-play baseline: hold for one more
      // advancing event (a lone tick can precede a worklet stall), then
      // confirm once the playing state has arrived too.
      if (firstAdvanceMs === null) firstAdvanceMs = ms
      else if (ms > firstAdvanceMs) confirmIfReady()
    },
    acceptBeat(tick: number | null): boolean {
      if (floorTick === null) return true
      // Behind the play request: a stale scheduler echo.
      if (tick !== null && tick < floorTick) return false
      floorTick = null
      return true
    },
    liftFloor(): void {
      floorTick = null
    },
  }
}
