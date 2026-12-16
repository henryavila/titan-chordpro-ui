import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { ScorePlayer, ScorePlayerEngine, ScorePlayerSource, ScorePlayerOptions } from '../chart/score-player'
import { barOfBeatKey, firstBeatKeyOfTrack, type ScoreBeatKey } from '../chart/score-beat-map'
import { createPlaybackConfirm } from './playbackConfirm'
import { useScoreTrackMix } from './useScoreTrackMix'
import { clearPlaybackSnapshot } from './score-playback-debug'

/**
 * Session-wide: sound cannot start on this device (no bundler plugin, or the
 * worker/worklet failed its first start). Ouvir hides on every card from then on.
 * Decided on the first ▶ tap only — importing this module requests nothing.
 */
export const scorePlaybackUnsupported = ref(false)

/** The card currently sounding, so a second ▶ pauses the first. */
let sounding: { pause: () => void } | null = null

/** This card takes the session, pausing whoever sounded before. */
export function takeSounding(self: { pause: () => void }): void {
  // Claim the session before pausing the previous card: the Gravação
  // backing track answers pause() synchronously (its local player flips the
  // state inside the call), so pausing first would still see the old owner
  // and keep a `starting` confirmation stuck on "Carregando som…". The
  // synthesizer posts to its worker and answers later, after the session
  // already moved — claiming first keeps both paths from sticking.
  const prev = sounding
  sounding = self
  if (prev && prev !== self) prev.pause()
}

/**
 * Drops the session when this card owned it.
 * Returns whether it owned the session (for the pause confirmation).
 */
export function releaseSounding(self: { pause: () => void }): boolean {
  const owned = sounding === self
  if (owned) sounding = null
  return owned
}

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

/**
 * ALPHATAB-L4 fix 6: shared Ouvir state (bar flags, Faixas mix, cursor) lives
 * here so `useScorePlayback.ts` stays under its line ceiling. The engine
 * creation, controls and taps stay in the facade; this unit owns no player.
 */
export function createScorePlaybackCore(
  source: ScorePlaybackSource,
  opts: { wholeSong?: boolean | (() => boolean) },
  getPlayer: () => ScorePlayer | null,
) {
  /** Reactive: the Partitura reading flips `lockScore` on a mounted card. */
  const isWholeSong = (): boolean =>
    typeof opts?.wholeSong === 'function' ? opts.wholeSong() : opts?.wholeSong === true
  const barOpen = ref(false)
  const loading = ref(false)
  const playing = ref(false)
  /** Busy-until-audible confirmation: ❚❚ waits for real playback. */
  const confirm = createPlaybackConfirm(playing)
  const failed = ref(false)
  const speed = ref(1)
  const loop = ref(false)
  const countIn = ref(false)
  /** Synth by default, the file's own recording when offered. */
  const soundSource = ref<ScorePlayerSource>('synth')
  /** Live alphaTab engine (null without a player); rendered as data-listen-engine. */
  const soundEngine = ref<ScorePlayerEngine | null>(null)
  const mix = useScoreTrackMix(source, { isWholeSong, getPlayer })
  const { muted, soloed } = mix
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
  const barElBox: { current: HTMLElement | null } = { current: null }
  function setBarEl(el: HTMLElement | null): void {
    barElBox.current = el
  }

  /** The cursor sits on the first beat of the excerpt (before the first ▶). */
  function cursorToFirst(): void {
    const score = source.getScore()
    const key = score ? firstBeatKeyOfTrack(score, source.getTrack(), source.getStart() - 1) : null
    cursorKey.value = key
    cursorBar.value = key ? barOfBeatKey(key) : 0
  }

  /** Opens the bar on the excerpt start (the engine still loads on ▶/tap). */
  function openBar(): void {
    if (barOpen.value) return
    barOpen.value = true
    failed.value = false
    cursorToFirst()
  }

  /** Resets the bar after the player is dropped (close): sound and mix clear. */
  function resetBar(): void {
    loading.value = false
    failed.value = false
    speed.value = 1
    loop.value = false
    countIn.value = false
    mix.resetMix()
    soundSource.value = 'synth'
    confirm.setRecording(false)
    barOpen.value = false
  }

  return {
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
  }
}

export type ScorePlaybackCore = ReturnType<typeof createScorePlaybackCore>

/**
 * Bar lifecycle that outlived the ceiling: the transpose watch, the hidden-tab
 * pause and the mount/unmount teardown. The engine callbacks stay in the
 * facade; this unit only wires them to the document and the source.
 */
export function bindScorePlaybackLifecycle(
  core: Pick<ScorePlaybackCore, 'confirm'>,
  source: ScorePlaybackSource,
  cbs: {
    isDestroyed: () => boolean
    canReloadOnTranspose: () => boolean
    reloadForTranspose: () => void
    pause: () => void
    teardown: () => void
  },
): void {
  // A new key needs a new player (stopped): the next ▶ plays transposed.
  watch(
    () => source.getTranspose(),
    (next, prev) => {
      if (next === prev || cbs.isDestroyed() || !cbs.canReloadOnTranspose()) return
      cbs.reloadForTranspose()
    },
  )

  function onVisibility(): void {
    if (typeof document === 'undefined' || !document.hidden) return
    cbs.pause()
    // A hidden tab pauses the engine: a pending confirmation would stall
    // forever, so drop it — the bar truthfully shows paused.
    core.confirm.cancel()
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
    cbs.teardown()
  })
}
