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
   * Whether the confirmation waits on the file's own audio clock (`true`,
   * Gravação) or the synthesizer clock (`false`, default). Kept across
   * `reset()` — the sound choice outlives one warm-up — so set it whenever
   * the Fonte changes and before every `requestPlay()`.
   */
  setRecording(on: boolean): void
  /**
   * ▶ requested: hold the bar busy until the engine reports `playing` AND
   * position time advances twice past the baseline where playback really
   * starts. The baseline starts at the last event before the request (a plain
   * resume with no seek) and every seek while busy re-anchors it — the tap
   * preview sounds without emitting position events, so a tap on an earlier
   * note then ▶ must confirm once audio advances from there, not from the
   * stale paused point. One lone tick can precede a worklet stall, so a
   * single event is not real playback.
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
   * Seeks (alphaTab `positionChanged` with `isSeek`, from taps and from the
   * stop()-rewind inside play()) re-anchor the baseline and the cursor floor
   * to where playback really starts — they never count as audible advance,
   * and they drop any partial advance, so two taps cannot stack into a
   * confirmation. In Gravação mode this never advances: the file's own
   * audio clock (`noteAudioTime`) is the only witness, so the synth echoes
   * that follow a seek cannot confirm silent playback. The seek still only
   * moves the cursor floor there — the media baseline is left unset for the
   * next real media reading, never taken from this score clock.
   */
  notePosition(ms: number, tick: number, isSeek?: boolean): void
  /**
   * The Gravação media time advanced (the backing-track `<audio>` element
   * owned by this bar, in milliseconds). Only counts in Gravação mode, only
   * past the media baseline where playback really starts and only twice: one
   * lone tick can precede a stall. Seeks re-anchor that baseline and drop any
   * partial advance — a tap that repositions the playhead is not sounding.
   * After a seek whose media read was unavailable, the first real reading
   * anchors the baseline (it is the start, not an advance).
   */
  noteAudioTime(ms: number, isSeek?: boolean): void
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
  let recording = false
  let lastMs: number | null = null
  let confirmBaseMs: number | null = null
  let firstAdvanceMs: number | null = null
  let lastAudioMs: number | null = null
  let confirmBaseAudioMs: number | null = null
  let pendingAudioBaseline = false
  let firstAudioAdvanceMs: number | null = null
  let lastTick: number | null = null
  let floorTick: number | null = null

  function confirmIfReady(): void {
    if (!starting.value || !rawPlaying) return
    if (recording) {
      if (
        firstAudioAdvanceMs !== null &&
        lastAudioMs !== null &&
        lastAudioMs > firstAudioAdvanceMs
      ) {
        starting.value = false
        playing.value = true
      }
      return
    }
    if (firstAdvanceMs !== null && lastMs !== null && lastMs > firstAdvanceMs) {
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
      lastAudioMs = null
      confirmBaseAudioMs = null
      pendingAudioBaseline = false
      firstAudioAdvanceMs = null
      floorTick = null
    },
    setRecording(on: boolean): void {
      recording = Boolean(on)
    },
    requestPlay(): void {
      confirmBaseMs = lastMs
      firstAdvanceMs = null
      confirmBaseAudioMs = lastAudioMs
      pendingAudioBaseline = false
      firstAudioAdvanceMs = null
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
      if (recording) {
        // Gravação never confirms from the synth clock: the seek itself is
        // followed by non-seek echoes at the seek target (backing-track
        // timeUpdate re-emits with isSeek false), so any echo must not
        // advance either. A seek re-anchors the cursor floor to where
        // playback really starts, drops partial media progress so two taps
        // cannot stack into a silent confirmation, and leaves the media
        // baseline for the `<audio>` reading that follows — the score clock
        // here is not the media clock, so copying `ms` into it would compare
        // score milliseconds against backing-track milliseconds.
        if (isSeek) {
          if (starting.value) {
            confirmBaseAudioMs = null
            pendingAudioBaseline = true
            floorTick = tick
          }
          firstAudioAdvanceMs = null
        }
        return
      }
      // A seek repositions the playhead (a tap preview arms it, then play()
      // rewinds through stop() before jumping to the armed tick) without
      // sounding: it re-anchors the baseline and the cursor floor to where
      // playback really starts but never advances the confirmation, or taps
      // during warm-up would confirm "playing" silent. It also drops partial
      // progress so a seek plus one echo cannot stack.
      if (isSeek) {
        if (starting.value) {
          confirmBaseMs = ms
          floorTick = tick
        }
        firstAdvanceMs = null
        return
      }
      if (!starting.value) return
      const base = confirmBaseMs
      if (!(base === null ? ms > 0 : ms > base)) return
      // Time advanced past the start-from baseline: hold for one more
      // advancing event (a lone tick can precede a worklet stall), then
      // confirm once the playing state has arrived too.
      if (firstAdvanceMs === null) firstAdvanceMs = ms
      else if (ms > firstAdvanceMs) confirmIfReady()
    },
    noteAudioTime(ms: number, isSeek = false): void {
      if (!Number.isFinite(ms)) return
      lastAudioMs = ms
      if (!recording) return
      // A seek repositions the media without sounding: re-anchor the media
      // baseline to where playback really starts but never advance, and drop
      // partial progress so two taps to later positions cannot stack into a
      // silent confirmation.
      if (isSeek) {
        if (starting.value) {
          confirmBaseAudioMs = ms
          pendingAudioBaseline = false
        }
        firstAudioAdvanceMs = null
        return
      }
      if (!starting.value) return
      if (pendingAudioBaseline) {
        // First real media reading after a seek whose clock could not be
        // read: this is where playback starts, not an advance past it.
        pendingAudioBaseline = false
        confirmBaseAudioMs = ms
        firstAudioAdvanceMs = null
        return
      }
      const base = confirmBaseAudioMs
      if (!(base === null ? ms > 0 : ms > base)) return
      if (firstAudioAdvanceMs === null) firstAudioAdvanceMs = ms
      else if (ms > firstAudioAdvanceMs) confirmIfReady()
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

/**
 * Feeds one alphaTab position event into the busy-until-audible confirmation.
 * In Gravação mode only the backing-track media clock counts: the synth
 * clock re-emits non-seek echoes at the seek target after every tap, so those
 * echoes must never confirm — the tick still refreshes the cursor floor.
 * `getAudioMs` reads the owning bar's `<audio>` time (null while tearing
 * down, when the bar stays busy). Extracted so the Ouvir facade stays under
 * its line ceiling.
 */
export function advancePlaybackConfirm(
  confirm: PlaybackConfirm,
  recording: boolean,
  pos: { ms: number; tick: number; isSeek: boolean },
  getAudioMs: () => number | null | undefined,
): void {
  if (recording) {
    confirm.notePosition(pos.ms, pos.tick, pos.isSeek)
    try {
      const audioMs = getAudioMs()
      if (audioMs !== null && audioMs !== undefined) confirm.noteAudioTime(audioMs, pos.isSeek)
    } catch {
      // While tearing down the audio element is gone: stay busy.
    }
    return
  }
  confirm.notePosition(pos.ms, pos.tick, pos.isSeek)
}
