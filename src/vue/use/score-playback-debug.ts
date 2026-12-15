import type {
  ScorePlayer,
  ScorePlayerEngine,
  ScorePlayerSource,
} from '../chart/score-player'

/**
 * Harness-only view of the live Ouvir player, so browser tests can prove the
 * excerpt range, speed and loop from the live `AlphaTabApi` (time/tick) and
 * the backing-track `<audio>` element (media time/rate) instead of asserting
 * that buttons are enabled. Published on every player/state/position change;
 * null while there is no player. Read-only for tests: never written back.
 */
export type ScorePlaybackDebug = {
  source: ScorePlayerSource
  engine: ScorePlayerEngine | null
  state: string
  timePosition: number
  tickPosition: number
  playbackSpeed: number
  isLooping: boolean
  rangeStart: number | null
  rangeEnd: number | null
  audioTime: number | null
  audioRate: number | null
}

type SnapshotThunk = () => ScorePlaybackDebug | null

type DebugWindow = {
  __titanListenDebug?: ScorePlaybackDebug | null
  __titanListenSnapshot?: SnapshotThunk | null
}

function debugWindow(): DebugWindow | null {
  if (typeof window === 'undefined') return null
  return window as unknown as DebugWindow
}

export function publishPlaybackDebug(
  player: ScorePlayer | null,
  soundSource: ScorePlayerSource,
  soundEngine: ScorePlayerEngine | null,
  state: string,
): void {
  const w = debugWindow()
  if (!w) return
  if (!player) {
    w.__titanListenDebug = null
    return
  }
  try {
    const snap = player.debug
    w.__titanListenDebug = {
      source: soundSource,
      engine: soundEngine,
      state,
      timePosition: snap.timePosition,
      tickPosition: snap.tickPosition,
      playbackSpeed: snap.playbackSpeed,
      isLooping: snap.isLooping,
      rangeStart: snap.rangeStart,
      rangeEnd: snap.rangeEnd,
      audioTime: snap.audioTime,
      audioRate: snap.audioRate,
    }
  } catch {
    w.__titanListenDebug = null
  }
}

/** Exposes a live snapshot thunk; the test calls it for fresh values. */
export function installPlaybackSnapshot(thunk: SnapshotThunk): void {
  const w = debugWindow()
  if (w) w.__titanListenSnapshot = thunk
}

export function clearPlaybackSnapshot(): void {
  const w = debugWindow()
  if (!w) return
  w.__titanListenSnapshot = null
  w.__titanListenDebug = null
}
