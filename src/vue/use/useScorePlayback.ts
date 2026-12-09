import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ScorePlayer, ScorePlayerEngine, ScorePlayerOptions, ScorePlayerSource } from '../chart/score-player'
import { beatStartTick } from '../chart/score-player'
import { barOfBeatKey, beatKeyOf, firstBeatKeyOfTrack, type ScoreBeatKey } from '../chart/score-beat-map'
import { clearPlaybackSnapshot, installPlaybackSnapshot, publishPlaybackDebug, type ScorePlaybackDebug } from './score-playback-debug'
import { createPlaybackConfirm } from './playbackConfirm'

/** Session-wide: sound cannot start here, so Ouvir hides on every card from the first ▶. */
export const scorePlaybackUnsupported = ref(false)
/** The card currently sounding, so a second ▶ pauses the first. */
let sounding: { pause: () => void } | null = null
/** @internal Test-only: drop the session flags between mounts. */
export function resetScorePlaybackSession(): void {
  scorePlaybackUnsupported.value = false
  sounding = null
  clearPlaybackSnapshot()
}
export type ScorePlaybackSource = {
  getScore: () => ScorePlayerOptions['score'] | null
  getTrack: () => number
  getStart: () => number
  getEnd: () => number | undefined
  getTranspose: () => number
  /** Whether the loaded score carries its own recording with sync points. */
  getHasRecording?: () => boolean
}
/** One solo card's Ouvir bar. Nothing loads on open: the first ▶ probes the engine, then plays. */
export function useScorePlayback(source: ScorePlaybackSource) {
  const barOpen = ref(false)
  const loading = ref(false)
  const playing = ref(false)
  /** Busy-until-audible: ❚❚ waits for real playback (playing + advancing time). */
  const confirm = createPlaybackConfirm(playing)
  const failed = ref(false)
  const speed = ref(1)
  const loop = ref(false)
  const countIn = ref(false)
  /** Synth by default, the file's own recording when offered. */
  const soundSource = ref<ScorePlayerSource>('synth')
  /** Live alphaTab engine (null without a player); rendered as data-listen-engine. */
  const soundEngine = ref<ScorePlayerEngine | null>(null)
  /** Beat under the cursor (null while the bar is closed). */
  const cursorKey = ref<ScoreBeatKey | null>(null)
  /** 1-based master bar of the cursor (live text; per bar, not per beat). */
  const cursorBar = ref(0)
  const state = computed(() =>
    failed.value ? 'failed' : loading.value || confirm.starting.value ? 'loading' : playing.value ? 'playing' : 'paused',
  )
  /** Rendered toolbar; position ticks land on it as an attribute (no re-render). */
  let barEl: HTMLElement | null = null
  function setBarEl(el: HTMLElement | null): void {
    barEl = el
  }
  let player: ScorePlayer | null = null
  let ticket = 0
  let destroyed = false
  let pendingAutoplay = false
  let ensureInFlight: Promise<void> | null = null
  let pendingTap: ScoreBeatKey | null = null
  const self = { pause: () => player?.pause() }
  function cursorToFirst(): void {
    const score = source.getScore()
    const key = score ? firstBeatKeyOfTrack(score, source.getTrack(), source.getStart() - 1) : null
    cursorKey.value = key
    cursorBar.value = key ? barOfBeatKey(key) : 0
  }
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
    // New generation must not join the stale creation (ticket bump drops it).
    ensureInFlight = null
    loading.value = false
    soundEngine.value = null
    confirm.reset()
    cursorKey.value = null
    cursorBar.value = 0
    stopAndDestroy()
    if (sounding === self) sounding = null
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
    if (sounding === self) sounding = null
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
  /** ▶ requested: busy until `playing` AND position time advances twice past baseline. */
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
      loading.value = false
      return
    }
    if (soundSource.value === 'recording' && !source.getHasRecording?.()) soundSource.value = 'synth'
    loading.value = true
    try {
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
          if (sounding && sounding !== self) sounding.pause()
          sounding = self
        } else {
          const owned = sounding === self
          if (owned) sounding = null
          confirm.notePaused(owned)
        }
        publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
      })
      player.onPosition(({ ms, tick }) => {
        barEl?.setAttribute('data-listen-tick', String(tick))
        // Gravação confirms on backing-track media time, not the synth clock.
        let confirmMs = ms
        if (soundSource.value === 'recording') {
          try {
            const audioMs = player?.debug?.audioTime
            if (audioMs !== null && audioMs !== undefined && audioMs > 0) confirmMs = audioMs
          } catch {
            // Fall back to the engine position when the audio element is gone.
          }
        }
        confirm.notePosition(confirmMs, tick)
        publishPlaybackDebug(player, soundSource.value, soundEngine.value, state.value)
      })
      player.onBeat((beat) => {
        if (destroyed) return
        // While busy, beats are stale echoes from the stop()-rewind inside play().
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
      // A tap during load wins over the excerpt start; otherwise start there.
      const queuedTap = pendingTap
      pendingTap = null
      if (queuedTap && player) {
        try {
          if (player.previewBeat(queuedTap)) {
            cursorKey.value = queuedTap
            const bar = barOfBeatKey(queuedTap)
            if (bar !== cursorBar.value) cursorBar.value = bar
          } else cursorToFirst()
        } catch {
          cursorToFirst()
        }
      } else cursorToFirst()
      const shouldPlay = initialAutoplay || pendingAutoplay
      pendingAutoplay = false
      if (shouldPlay && player) {
        if (sounding && sounding !== self) sounding.pause()
        sounding = self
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
    if (barOpen.value || destroyed) return
    barOpen.value = true
    failed.value = false
    cursorToFirst()
  }
  /** Reloading: drop the old player; hold ▶ busy when it was sounding. */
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
  /** Fresh excerpt landed: play it when ▶ is waiting; cursor restarts anyway. */
  function excerptReady(): void {
    if (destroyed || !barOpen.value || failed.value) return
    cursorToFirst()
    if (!pendingAutoplay) return
    pendingAutoplay = false
    void ensure(true)
  }
  async function togglePlay(): Promise<void> {
    if (failed.value || destroyed || !barOpen.value) return
    if (loading.value || ensureInFlight) {
      pendingAutoplay = true
      return
    }
    if (confirm.starting.value) {
      // ▶ while busy: cancel back to paused (button is disabled while busy).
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
  /** Tap a beat: preview paused, seek while playing; first tap loads the engine. */
  async function tapBeat(key: ScoreBeatKey): Promise<void> {
    if (destroyed || !barOpen.value || failed.value) return
    if (loading.value || ensureInFlight) {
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
    const ok = playing.value || confirm.starting.value ? player.seekBeat(key) : player.previewBeat(key)
    if (ok) {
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
    soundSource.value = 'synth'
    barOpen.value = false
  }
  // New key needs a new player (stopped): the next ▶ plays transposed.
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
    // Hidden tab pauses the engine: drop a pending confirmation.
    confirm.cancel()
  }
  onMounted(() => {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  })
  onUnmounted(() => {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    destroyed = true
    dropPlayer()
  })
  return {
    barOpen, loading, starting: confirm.starting, playing, failed, speed, loop, countIn,
    soundSource, soundEngine, state, cursorKey, cursorBar, setBarEl, open,
    excerptReloading, excerptReady, togglePlay, tapBeat, setSpeed, setLoop, setCountIn,
    setSoundSource, close,
  }
}
export type ScorePlayback = ReturnType<typeof useScorePlayback>
