import { beatStartTick, type ScorePlayer, type ScorePlayerEngine, type ScorePlayerSource } from '../chart/score-player'
import { barOfBeatKey, beatKeyOf, type ScoreBeatKey } from '../chart/score-beat-map'
import { installPlaybackSnapshot, publishPlaybackDebug, clearPlaybackSnapshot, type ScorePlaybackDebug } from './score-playback-debug'
import {
  bindScorePlaybackLifecycle,
  createScorePlaybackCore,
  releaseSounding,
  resetScorePlaybackSession,
  scorePlaybackUnsupported,
  takeSounding,
  type ScorePlaybackSource,
} from './score-playback-state'

export { resetScorePlaybackSession, scorePlaybackUnsupported }
export type { ScorePlaybackSource } from './score-playback-state'

/**
 * One solo card's Ouvir bar. Nothing loads when the bar opens: the first ▶
 * tap probes the worker/worklet/SoundFont, then plays the excerpt. Closing
 * the bar (or unmounting) stops and destroys the player.
 *
 * The whole-song Partitura reading reuses the same bar: `wholeSong` plays
 * every track (the reading track is the one the cursor follows) and adds the
 * Faixas mix below.
 *
 * ALPHATAB-L4 fix 6: bar flags, the Faixas mix and the cursor live in
 * `score-playback-state.ts` (`createScorePlaybackCore`); this facade keeps
 * the engine creation, controls and taps.
 */
export function useScorePlayback(source: ScorePlaybackSource, opts?: { wholeSong?: boolean | (() => boolean) }) {
  let player: ScorePlayer | null = null
  const core = createScorePlaybackCore(source, opts ?? {}, () => player)
  const {
    isWholeSong,
    barOpen,
    loading,
    playing,
    confirm,
    failed,
    speed,
    loop,
    countIn,
    soundSource,
    soundEngine,
    mix,
    muted,
    soloed,
    cursorKey,
    cursorBar,
    state,
    barElBox,
    setBarEl,
    cursorToFirst,
    openBar,
    resetBar,
  } = core

  let ticket = 0
  let destroyed = false
  /** ▶ tapped while the excerpt is still loading: play as soon as it lands. */
  let pendingAutoplay = false
  /** Engine is being created: concurrent ▶/taps join instead of starting another. */
  let ensureInFlight: Promise<void> | null = null
  /** Tap that landed while the engine was loading: applied once the player is ready. */
  let pendingTap: ScoreBeatKey | null = null
  /** ❚❚ cancels any armed resume, so a creation/reload in flight lands paused. */
  let pauseEpoch = 0
  const self = { pause: () => player?.pause() }

  function stopAndDestroy(): void {
    if (!player) return
    try {
      player.stop()
    } catch {
      // Ignore teardown errors after a blocked start.
    }
    player.destroy()
    player = null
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
    soundEngine.value = null
    confirm.reset()
    cursorKey.value = null
    cursorBar.value = 0
    stopAndDestroy()
    releaseSounding(self)
    playing.value = false
    publishPlaybackDebug(null, soundSource.value, null, state.value)
    clearPlaybackSnapshot()
  }
  /** Switch Sintetizador/Gravação: stops playback but keeps the cursor. */
  function setSoundSource(next: ScorePlayerSource): void {
    if (destroyed || soundSource.value === next) return
    if (next === 'recording' && !source.getHasRecording?.()) return
    ticket++
    pendingAutoplay = false
    pendingTap = null
    ensureInFlight = null
    loading.value = false
    soundEngine.value = null
    confirm.reset()
    stopAndDestroy()
    releaseSounding(self)
    playing.value = false
    soundSource.value = next
    publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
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
    const pauseAtStart = pauseEpoch // ❚❚ in flight cancels the resume below.
    const score = source.getScore()
    if (!score) {
      // The excerpt is still loading (or failed): stay out; whoever owns the
      // score notifies through excerptReady/excerptReloading.
      loading.value = false
      return
    }
    if (soundSource.value === 'recording' && !source.getHasRecording?.()) soundSource.value = 'synth'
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
        isolateTrack: !isWholeSong(),
        source: soundSource.value,
      })
      if (my !== ticket || destroyed || !barOpen.value) {
        next.destroy()
        return
      }
      player = next
      installPlaybackSnapshot((): ScorePlaybackDebug | null => {
        if (destroyed || !player) return null
        try {
          const snap = player.debug
          return {
            source: soundSource.value, engine: soundEngine.value, state: state.value,
            timePosition: snap.timePosition, tickPosition: snap.tickPosition,
            playbackSpeed: snap.playbackSpeed, isLooping: snap.isLooping,
            rangeStart: snap.rangeStart, rangeEnd: snap.rangeEnd,
            audioTime: snap.audioTime, audioRate: snap.audioRate,
          }
        } catch {
          return null
        }
      })
      publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
      player.onState((nextState) => {
        if (destroyed) return
        if (nextState === 'playing') {
          confirm.notePlaying()
          takeSounding(self)
        } else {
          const owned = releaseSounding(self)
          confirm.notePaused(owned)
        }
        publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
      })
      player.onPosition((pos) => {
        barElBox.current?.setAttribute('data-listen-tick', String(pos.tick))
        // Gravação confirms on backing-track media time, not the synth clock.
        let confirmMs = pos.ms
        if (soundSource.value === 'recording') {
          try {
            const audioMs = player?.debug?.audioTime
            if (audioMs !== null && audioMs !== undefined && audioMs > 0) confirmMs = audioMs
          } catch {
            // Fall back to the engine position when the audio element is gone.
          }
        }
        confirm.notePosition(confirmMs, pos.tick, pos.isSeek)
        publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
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
      if (isWholeSong()) {
        for (const [index, mute] of Object.entries(muted.value)) {
          if (mute) player.setTrackMute(Number(index), true)
        }
        for (const [index, solo] of Object.entries(soloed.value)) {
          if (solo) player.setTrackSolo(Number(index), true)
        }
      }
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
      try {
        soundEngine.value = (next as { engineMode?: ScorePlayerEngine | null }).engineMode ?? null
      } catch {
        soundEngine.value = null
      }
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
      if (pauseEpoch !== pauseAtStart) return // ❚❚ won while loading: stay paused.
      if (shouldPlay && player) {
        takeSounding(self)
        confirm.requestPlay()
        player.play()
      }
      publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
    } catch {
      if (my !== ticket || destroyed) return
      fail()
    }
  }

  function open(): void {
    if (destroyed) return
    openBar()
  }

  /** Reloading drops the old player; an active bar holds ▶ busy till the fresh score lands. */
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

  /** Fresh excerpt landed: play it if ▶ is waiting, else release a pause-cancelled busy ▶. */
  function excerptReady(): void {
    if (destroyed || !barOpen.value || failed.value) return
    cursorToFirst()
    if (!pendingAutoplay) {
      if (!ensureInFlight) loading.value = false
      return
    }
    pendingAutoplay = false
    void ensure(true)
  }

  /** ▶ intent: sound; while loading, hold ▶ busy and play once it lands. */
  async function play(): Promise<void> {
    if (failed.value || destroyed || !barOpen.value) return
    if (loading.value || ensureInFlight) {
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
    if (playing.value) return
    if (!player) {
      if (!source.getScore()) {
        loading.value = true
        pendingAutoplay = true
        return
      }
      await ensure(true)
      return
    }
    takeSounding(self)
    confirm.requestPlay()
    player.play()
  }

  /** ❚❚ intent: pause now and cancel any pending resume; the cursor arm is kept. */
  function pause(): void {
    pauseEpoch++
    pendingAutoplay = false
    // A ❚❚ while busy must drop the busy too, or the bar stalls on
    // Carregando som… after the engine lands paused.
    confirm.cancel()
    if (failed.value || destroyed || !barOpen.value) return
    if (!player && !ensureInFlight && !loading.value) return
    if (!player) {
      if (!ensureInFlight) loading.value = false
      return
    }
    player.pause()
  }

  async function togglePlay(): Promise<void> {
    if (playing.value) pause()
    else await play()
  }

  function setSpeed(ratio: number): void {
    speed.value = ratio
    player?.setSpeed(ratio)
    publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
  }

  function setLoop(on: boolean): void {
    loop.value = on
    player?.setLoop(on)
    publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
  }

  function setCountIn(on: boolean): void {
    countIn.value = on
    player?.setCountIn(on)
  }

  const { setTrackMute, setTrackSolo, soloReadingTrack, muteReadingTrack } = mix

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
    resetBar()
  }

  bindScorePlaybackLifecycle(core, source, {
    isDestroyed: () => destroyed,
    canReloadOnTranspose: () => barOpen.value && !failed.value && player !== null,
    reloadForTranspose: () => {
      dropPlayer()
      void ensure(false)
    },
    pause,
    teardown: () => {
      destroyed = true
      dropPlayer()
    },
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
    soundSource,
    soundEngine,
    state,
    cursorKey,
    cursorBar,
    muted,
    soloed,
    setBarEl,
    open,
    excerptReloading,
    excerptReady,
    togglePlay,
    play,
    pause,
    tapBeat,
    setSpeed,
    setLoop,
    setCountIn,
    setTrackMute,
    setTrackSolo,
    soloReadingTrack,
    muteReadingTrack,
    setSoundSource,
    close,
  }
}

export type ScorePlayback = ReturnType<typeof useScorePlayback>
