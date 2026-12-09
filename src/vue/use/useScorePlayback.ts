import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ScorePlayer, ScorePlayerOptions } from '../chart/score-player'
import { beatStartTick } from '../chart/score-player'
import { barOfBeatKey, beatKeyOf, firstBeatKeyOfTrack, type ScoreBeatKey } from '../chart/score-beat-map'
import { createPlaybackConfirm } from './playbackConfirm'

/**
 * Session-wide: sound cannot start on this device (no bundler plugin, or the
 * worker/worklet failed its first start). Ouvir hides on every card from then on.
 * Decided on the first ▶ tap only — importing this module requests nothing.
 */
export const scorePlaybackUnsupported = ref(false)

/** The card currently sounding, so a second ▶ pauses the first. */
let sounding: { pause: () => void } | null = null

/** @internal Test-only: drop the session flags between mounts. */
export function resetScorePlaybackSession(): void {
  scorePlaybackUnsupported.value = false
  sounding = null
}

export type ScorePlaybackSource = {
  getScore: () => ScorePlayerOptions['score'] | null
  getTrack: () => number
  getStart: () => number
  getEnd: () => number | undefined
  getTranspose: () => number
}

/**
 * One solo card's Ouvir bar. Nothing loads when the bar opens: the first ▶
 * tap probes the worker/worklet/SoundFont, then plays the excerpt. Closing
 * the bar (or unmounting) stops and destroys the player.
 */
export function useScorePlayback(source: ScorePlaybackSource) {
  const barOpen = ref(false)
  const loading = ref(false)
  const playing = ref(false)
  /** Busy-until-audible confirmation: ❚❚ waits for real playback. */
  const confirm = createPlaybackConfirm(playing)
  const failed = ref(false)
  const speed = ref(1)
  const loop = ref(false)
  const countIn = ref(false)
  /**
   * Beat under the cursor, as a musical position (master:voice:beat) shared
   * with the drawn systems. Null while the bar is closed: nothing changes
   * by default, the cursor only exists with the bar open.
   */
  const cursorKey = ref<ScoreBeatKey | null>(null)
  /** 1-based master bar of the cursor (the bar's live text; per bar, not per beat). */
  const cursorBar = ref(0)
  const state = computed(() =>
    failed.value
      ? 'failed'
      : loading.value || confirm.starting.value
        ? 'loading'
        : playing.value
          ? 'playing'
          : 'paused',
  )
  /** The rendered toolbar; position ticks land on it as an attribute (no re-render). */
  let barEl: HTMLElement | null = null
  function setBarEl(el: HTMLElement | null): void {
    barEl = el
  }

  let player: ScorePlayer | null = null
  let ticket = 0
  let destroyed = false
  /** ▶ tapped while the excerpt is still loading: play as soon as it lands. */
  let pendingAutoplay = false
  /** Engine is being created: concurrent ▶/taps join instead of starting another. */
  let ensureInFlight: Promise<void> | null = null
  /** Tap that landed while the engine was loading: applied once the player is ready. */
  let pendingTap: ScoreBeatKey | null = null
  const self = { pause: () => player?.pause() }

  /** The cursor sits on the first beat of the excerpt (before the first ▶). */
  function cursorToFirst(): void {
    const score = source.getScore()
    const key = score ? firstBeatKeyOfTrack(score, source.getTrack(), source.getStart() - 1) : null
    cursorKey.value = key
    cursorBar.value = key ? barOfBeatKey(key) : 0
  }

  function dropPlayer(): void {
    ticket++
    pendingAutoplay = false
    pendingTap = null
    // A new generation (transpose, reload, close) must not join the stale
    // creation: clear the slot so the next ensure() starts fresh; the stale
    // task sees the ticket bump and drops its own player.
    ensureInFlight = null
    loading.value = false
    confirm.reset()
    cursorKey.value = null
    cursorBar.value = 0
    if (player) {
      try {
        player.stop()
      } catch {
        // Ignore teardown errors after a blocked start.
      }
      player.destroy()
      player = null
    }
    if (sounding === self) sounding = null
    playing.value = false
  }

  function fail(): void {
    dropPlayer()
    loading.value = false
    failed.value = true
    scorePlaybackUnsupported.value = true
  }

  /**
   * ▶ requested: hold the bar busy until the engine reports `playing` AND
   * position time advances twice past the pre-play baseline. One lone tick
   * can precede a worklet stall, so a single event is not real playback.
   */
  async function ensure(autoplay: boolean): Promise<void> {
    if (player || failed.value || destroyed || !barOpen.value) return
    if (ensureInFlight) {
      if (autoplay) pendingAutoplay = true
      return ensureInFlight
    }
    const task = runEnsure(autoplay)
    ensureInFlight = task
    try {
      await task
    } finally {
      if (ensureInFlight === task) ensureInFlight = null
    }
  }

  async function runEnsure(initialAutoplay: boolean): Promise<void> {
    const my = ticket
    const score = source.getScore()
    if (!score) {
      // The excerpt is still loading (or failed): stay out; whoever owns the
      // score notifies through excerptReady/excerptReloading.
      loading.value = false
      return
    }
    loading.value = true
    try {
      // The engine (worker, worklet, SoundFont) loads here, on the first ▶ —
      // importing this composable requests nothing.
      const { createScorePlayer, scorePlayerAvailable } = await import('../chart/score-player')
      const ok = await scorePlayerAvailable()
      if (my !== ticket || destroyed || !barOpen.value) return
      if (!ok) {
        fail()
        return
      }
      const next = createScorePlayer({
        score,
        track: source.getTrack(),
        start: source.getStart(),
        end: source.getEnd(),
        transpose: source.getTranspose(),
      })
      if (my !== ticket || destroyed || !barOpen.value) {
        next.destroy()
        return
      }
      player = next
      player.onState((nextState) => {
        if (destroyed) return
        if (nextState === 'playing') {
          confirm.notePlaying()
          if (sounding && sounding !== self) sounding.pause()
          sounding = self
        } else {
          const owned = sounding === self
          if (owned) sounding = null
          confirm.notePaused(owned)
        }
      })
      player.onPosition(({ ms, tick }) => {
        barEl?.setAttribute('data-listen-tick', String(tick))
        confirm.notePosition(ms, tick)
      })
      player.onBeat((beat) => {
        if (destroyed) return
        // Hold the armed position while busy; behind the play request beats
        // are stale scheduler echoes from the stop()-rewind inside play().
        if (confirm.starting.value) return
        const cache = player?.tickCache
        if (!confirm.acceptBeat(cache ? beatStartTick(cache, beat) : null)) return
        // Repeats arrive in play order, so the cursor jumps back with them.
        cursorKey.value = beatKeyOf(beat)
        const bar = barOfBeatKey(cursorKey.value)
        if (bar !== cursorBar.value) cursorBar.value = bar
      })
      player.setSpeed(speed.value)
      player.setLoop(loop.value)
      player.setCountIn(countIn.value)
      await player.ready
      if (my !== ticket || destroyed || !barOpen.value) {
        // A newer generation (close, transpose, unmount) owns the player slot
        // now — drop only this attempt without touching its replacement.
        if (player === next) dropPlayer()
        else {
          try {
            next.stop()
          } catch {
            // Ignore teardown errors after a blocked start.
          }
          next.destroy()
        }
        return
      }
      loading.value = false
      // A tap that landed while the engine was loading wins over the excerpt
      // start; otherwise playback (re)starts at the excerpt start and the
      // beat events take over from the first beat on.
      const queuedTap = pendingTap
      pendingTap = null
      if (queuedTap && player) {
        try {
          if (player.previewBeat(queuedTap)) {
            cursorKey.value = queuedTap
            const bar = barOfBeatKey(queuedTap)
            if (bar !== cursorBar.value) cursorBar.value = bar
          } else {
            cursorToFirst()
          }
        } catch {
          cursorToFirst()
        }
      } else {
        cursorToFirst()
      }
      const shouldPlay = initialAutoplay || pendingAutoplay
      pendingAutoplay = false
      if (shouldPlay && player) {
        if (sounding && sounding !== self) sounding.pause()
        sounding = self
        confirm.requestPlay()
        player.play()
      }
    } catch {
      if (my !== ticket || destroyed) return
      fail()
    }
  }

  function open(): void {
    if (barOpen.value || destroyed) return
    barOpen.value = true
    failed.value = false
    cursorToFirst()
  }

  /**
   * The card started reloading the excerpt (e.g. the reference changed).
   * The old player belongs to the old excerpt: drop it, and if the bar was
   * already sounding (or ▶ was tapped while loading) hold ▶ busy until the
   * fresh score lands, then play it.
   */
  function excerptReloading(): void {
    if (!barOpen.value || destroyed) {
      pendingAutoplay = false
      pendingTap = null
      ensureInFlight = null
      return
    }
    const wasActive = player !== null || pendingAutoplay || playing.value || loading.value
    dropPlayer()
    if (wasActive && !failed.value) {
      loading.value = true
      pendingAutoplay = true
    }
  }

  /** The card finished loading a fresh excerpt: play it if ▶ is waiting. */
  function excerptReady(): void {
    if (destroyed || !barOpen.value || failed.value) return
    // The excerpt changed under the open bar: the cursor restarts at its
    // first beat even when ▶ was never tapped.
    cursorToFirst()
    if (!pendingAutoplay) return
    pendingAutoplay = false
    void ensure(true)
  }

  async function togglePlay(): Promise<void> {
    if (failed.value || destroyed || !barOpen.value) return
    if (loading.value || ensureInFlight) {
      // ▶ tapped while the engine (or the excerpt) is still loading: hold ▶
      // busy and play once it lands instead of starting a second player.
      pendingAutoplay = true
      return
    }
    if (confirm.starting.value) {
      // ▶ while busy (before real playback confirmed): cancel back to
      // paused. The button is disabled while busy, so this is only reachable
      // programmatically or after an auto-pause stalled the confirmation.
      player?.pause()
      confirm.cancel()
      return
    }
    if (playing.value) {
      player?.pause()
      return
    }
    if (!player) {
      if (!source.getScore()) {
        // The excerpt is still loading: hold ▶ busy until the card delivers
        // the score, then play it (see excerptReady).
        loading.value = true
        pendingAutoplay = true
        return
      }
      await ensure(true)
      return
    }
    if (sounding && sounding !== self) sounding.pause()
    sounding = self
    confirm.requestPlay()
    player.play()
  }

  function setSpeed(ratio: number): void {
    speed.value = ratio
    player?.setSpeed(ratio)
  }

  function setLoop(on: boolean): void {
    loop.value = on
    player?.setLoop(on)
  }

  function setCountIn(on: boolean): void {
    countIn.value = on
    player?.setCountIn(on)
  }

  /**
   * Tapping a drawn beat: while paused it plays only that beat's notes and
   * arms the next ▶ from there; while playing it seeks there and keeps
   * playing. The first tap also loads the engine (like ▶, but stays paused).
   */
  async function tapBeat(key: ScoreBeatKey): Promise<void> {
    if (destroyed || !barOpen.value || failed.value) return
    if (loading.value || ensureInFlight) {
      // A tap while the engine is still loading never starts a second player:
      // queue it (last wins) and let the in-flight creation apply it once ready.
      if (!source.getScore()) return
      pendingTap = key
      if (ensureInFlight) {
        try {
          await ensureInFlight
        } catch {
          // ensure() reports failures through fail(); nothing to preview.
        }
        return
      }
      await ensure(false)
      return
    }
    if (!player) {
      if (!source.getScore()) return
      pendingTap = key
      await ensure(false)
      return
    }
    const ok =
      playing.value || confirm.starting.value ? player.seekBeat(key) : player.previewBeat(key)
    if (ok) {
      // A deliberate repositioning is authoritative: later echoes from
      // before the tap must not hold the cursor back.
      confirm.liftFloor()
      cursorKey.value = key
      const bar = barOfBeatKey(key)
      if (bar !== cursorBar.value) cursorBar.value = bar
    }
  }

  function close(): void {
    dropPlayer()
    loading.value = false
    failed.value = false
    speed.value = 1
    loop.value = false
    countIn.value = false
    barOpen.value = false
  }

  // A new key needs a new player (stopped): the next ▶ plays transposed.
  watch(
    () => source.getTranspose(),
    (next, prev) => {
      if (next === prev || destroyed || !barOpen.value || failed.value || !player) return
      dropPlayer()
      void ensure(false)
    },
  )

  function onVisibility(): void {
    if (typeof document === 'undefined' || !document.hidden) return
    player?.pause()
    // A hidden tab pauses the engine: a pending confirmation would stall
    // forever, so drop it — the bar truthfully shows paused.
    confirm.cancel()
  }

  onMounted(() => {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility)
    }
  })
  onUnmounted(() => {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility)
    }
    destroyed = true
    dropPlayer()
  })

  return {
    barOpen,
    loading,
    starting: confirm.starting,
    playing,
    failed,
    speed,
    loop,
    countIn,
    state,
    cursorKey,
    cursorBar,
    setBarEl,
    open,
    excerptReloading,
    excerptReady,
    togglePlay,
    tapBeat,
    setSpeed,
    setLoop,
    setCountIn,
    close,
  }
}

export type ScorePlayback = ReturnType<typeof useScorePlayback>
