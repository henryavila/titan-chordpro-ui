import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
import { midi, model } from '@coderline/alphatab'
import { loadNotation } from '../../src/vue/chart/notation-loader'
import { beatStartTick, computePlaybackRange } from '../../src/vue/chart/score-player'
import {
  barOfBeatKey,
  beatKeyOf,
  beatKeysOfTrack,
  findScoreBeat,
  firstBeatKeyOfTrack,
} from '../../src/vue/chart/score-beat-map'
import {
  resetScorePlaybackSession,
  useScorePlayback,
} from '../../src/vue/use/useScorePlayback'

const { scorePlayerAvailable, createScorePlayer } = vi.hoisted(() => ({
  scorePlayerAvailable: vi.fn(async () => true),
  createScorePlayer: vi.fn(),
}))

vi.mock('../../src/vue/chart/score-player', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/vue/chart/score-player')>()
  return { ...real, scorePlayerAvailable, createScorePlayer }
})

async function loadFixture(name: string): Promise<model.Score> {
  return loadNotation(new Uint8Array(readFileSync(`fixtures/notation/${name}`)))
}

function tickCacheOf(score: model.Score): midi.MidiTickLookup {
  const file = new midi.MidiFile()
  const generator = new midi.MidiFileGenerator(
    score,
    null,
    new midi.AlphaSynthMidiFileHandler(file),
  )
  generator.generate()
  return generator.tickLookup
}

/** Every highlighted beat of the play order, with its pass tick. */
function playOrderBeats(
  tickCache: midi.MidiTickLookup,
): Array<{ beat: model.Beat; tick: number }> {
  const out: Array<{ beat: model.Beat; tick: number }> = []
  for (const master of tickCache.masterBars) {
    let slice = master.firstBeat
    while (slice) {
      for (const item of slice.highlightedBeats) {
        out.push({ beat: item.beat, tick: master.start + slice.start })
      }
      slice = slice.nextBeat
    }
  }
  return out
}

describe('score beat map', () => {
  it('maps player beats to visible beats across a repeat (cursor jumps back with it)', async () => {
    const score = await loadFixture('repeat-alternate-endings.gp')
    const cache = tickCacheOf(score)
    const played = playOrderBeats(cache).filter(({ beat }) =>
      beat.voice.bar.staff.track === score.tracks[0],
    )
    expect(played.length).toBeGreaterThan(0)
    // Every played beat of the excerpt track resolves to the same visible score.
    for (const { beat } of played) {
      const key = beatKeyOf(beat)
      const visible = findScoreBeat(score, 1, key)
      expect(visible).not.toBeNull()
      expect(beatKeyOf(visible!)).toBe(key)
    }
    // A repeated file bar sounds twice at different ticks under one key.
    const byKey = new Map<string, number[]>()
    for (const { beat, tick } of played) {
      const key = beatKeyOf(beat)
      byKey.set(key, [...(byKey.get(key) ?? []), tick])
    }
    const repeated = [...byKey.entries()].find(([, ticks]) => new Set(ticks).size > 1)
    expect(repeated).toBeDefined()
    // Two voices in one bar never share a key (multi-voice stays distinct).
    const firstPass = [...byKey.keys()].filter((key) => key.startsWith('0:'))
    expect(firstPass).toContain('0:0:0:0')
    expect(firstPass).toContain('0:0:1:0')
  })

  it('keeps multi-staff beats distinct (piano hands never share a key)', async () => {
    const score = await loadFixture('piano.musicxml')
    const trackNo = score.tracks.findIndex((t) => t.staves.length > 1) + 1
    expect(trackNo).toBeGreaterThan(0)
    const keys = beatKeysOfTrack(score, trackNo)
    expect(keys.length).toBeGreaterThan(0)
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) {
      const beat = findScoreBeat(score, trackNo, key)
      expect(beat).not.toBeNull()
      expect(beatKeyOf(beat!)).toBe(key)
    }
  })

  it('keeps multi-voice and multi-beat bars distinct and round-tripping', async () => {
    const score = await loadFixture('full-song.gp')
    const keys = beatKeysOfTrack(score, 5)
    expect(keys.length).toBeGreaterThan(1)
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) {
      const beat = findScoreBeat(score, 5, key)
      expect(beat).not.toBeNull()
      expect(beatKeyOf(beat!)).toBe(key)
    }
    const perBar = new Map<number, number>()
    for (const key of keys) {
      const bar = Number(key.split(':')[0])
      perBar.set(bar, (perBar.get(bar) ?? 0) + 1)
    }
    expect(Math.max(...perBar.values())).toBeGreaterThan(1)
    // Keys carry the voice index: two voices in one bar never share a key.
    const voices = new Set(
      score.tracks[4]!.staves.flatMap((staff) =>
        staff.bars.flatMap((bar) =>
          bar.voices.filter((voice) => voice.beats.length > 0).map((voice) => voice.index),
        ),
      ),
    )
    expect(voices.size).toBeGreaterThanOrEqual(1)
    expect(barOfBeatKey(firstBeatKeyOfTrack(score, 5)!)).toBe(1)
  })

  it('resolves the tap start tick inside the excerpt range', async () => {
    const score = await loadFixture('full-song.gp')
    const cache = tickCacheOf(score)
    const ticks = cache.masterBars.map((b) => ({
      index: b.masterBar.index,
      start: b.start,
      end: b.end,
    }))
    const range = computePlaybackRange(ticks, 46, 49)!
    const mid = findScoreBeat(score, 5, beatKeysOfTrack(score, 5).find((k) => barOfBeatKey(k) === 47)!)!
    const tick = beatStartTick(cache, mid)!
    expect(tick).toBeGreaterThanOrEqual(range.startTick)
    expect(tick).toBeLessThan(range.endTick)
    // A repeat resolves to its first pass, like the armed ▶ position.
    const repeated = await loadFixture('repeat-alternate-endings.gp')
    const repeatedCache = tickCacheOf(repeated)
    const played = playOrderBeats(repeatedCache).filter(({ beat }) =>
      beatKeyOf(beat).startsWith('0:'),
    )
    const first = played[0]!
    expect(beatStartTick(repeatedCache, first.beat)).toBe(first.tick)
  })
})

describe('ouvir tap and cursor', () => {
  beforeEach(() => {
    resetScorePlaybackSession()
    vi.clearAllMocks()
    scorePlayerAvailable.mockResolvedValue(true)
  })

  function fakePlayer() {
    const listeners = {
      state: new Set<(s: 'playing' | 'paused') => void>(),
      position: new Set<(p: { ms: number; tick: number }) => void>(),
      beat: new Set<(b: model.Beat) => void>(),
    }
    let tickPosition = 0
    const playStarts: number[] = []
    const player = {
      ready: Promise.resolve(),
      tickCache: null,
      playbackRange: null,
      playbackSpeed: 1,
      isLooping: false,
      get tickPosition(): number {
        return tickPosition
      },
      set tickPosition(v: number) {
        tickPosition = v
      },
      get playStarts(): number[] {
        return playStarts
      },
      // Dumb double: play() only records the tickPosition the code under
      // test left on the player before calling it. It never moves the
      // playhead itself, so a restart-at-zero bug records 0 and fails.
      play: vi.fn(() => {
        playStarts.push(tickPosition)
        return true
      }),
      pause: vi.fn(),
      stop: vi.fn(),
      setSpeed: vi.fn(),
      setLoop: vi.fn(),
      setCountIn: vi.fn(),
      // Dumb: record the call, return true, never touch tickPosition. The
      // tapped-tick proof lives in score-player-resume.test.ts (real
      // score-player + dumb alphaTab); here we prove delegation (which
      // useScorePlayback line ran) and resume (externally set Tp).
      previewBeat: vi.fn((_key: string) => true),
      seekBeat: vi.fn((_key: string) => true),
      onState: vi.fn((cb: (s: 'playing' | 'paused') => void) => {
        listeners.state.add(cb)
        return () => {
          listeners.state.delete(cb)
        }
      }),
      onPosition: vi.fn((cb: (p: { ms: number; tick: number }) => void) => {
        listeners.position.add(cb)
        return () => {
          listeners.position.delete(cb)
        }
      }),
      onBeat: vi.fn((cb: (b: model.Beat) => void) => {
        listeners.beat.add(cb)
        return () => {
          listeners.beat.delete(cb)
        }
      }),
      destroy: vi.fn(),
      listeners,
    }
    return player
  }

  function mountPlayback(score: model.Score | null) {
    let api: ReturnType<typeof useScorePlayback> | null = null
    const wrapper = mount(
      defineComponent({
        setup() {
          api = useScorePlayback({
            getScore: () => score,
            getTrack: () => 5,
            getStart: () => 46,
            getEnd: () => 49,
            getTranspose: () => 0,
          })
          return () => null
        },
      }),
    )
    return { wrapper, api: api! }
  }

  it('hides the cursor while the bar is closed', async () => {
    const score = await loadFixture('full-song.gp')
    const { wrapper, api } = mountPlayback(score)
    try {
      expect(api.cursorKey.value).toBeNull()
      expect(api.cursorBar.value).toBe(0)
      api.open()
      expect(api.cursorKey.value).toBe(firstBeatKeyOfTrack(score, 5, 45))
      expect(api.cursorBar.value).toBe(46)
      api.close()
      expect(api.cursorKey.value).toBeNull()
      expect(api.cursorBar.value).toBe(0)
    } finally {
      wrapper.unmount()
    }
  })

  it('tapping a beat previews it paused and seeks while playing', async () => {
    const score = await loadFixture('full-song.gp')
    const player = fakePlayer()
    createScorePlayer.mockReturnValue(player)
    const { wrapper, api } = mountPlayback(score)
    const keys = beatKeysOfTrack(score, 5)
    try {
      api.open()
      await api.tapBeat(keys[2]!)
      expect(createScorePlayer).toHaveBeenCalledTimes(1)
      expect(player.previewBeat).toHaveBeenCalledTimes(1)
      expect(player.previewBeat).toHaveBeenCalledWith(keys[2])
      expect(api.cursorKey.value).toBe(keys[2])
      // Paused tap delegates to previewBeat, never seekBeat. The tapped
      // tick proof (▶ records Tb) lives in score-player-resume.test.ts
      // with the real score-player + a dumb alphaTab double.
      expect(player.seekBeat).not.toHaveBeenCalled()
      expect(player.playStarts).toHaveLength(0)

      // ▶ only calls play(): with this dumb double the recorded start is
      // whatever tickPosition the test left (excerpt start 0 here). No
      // rewind, no extra preview/seek.
      await api.togglePlay()
      expect(player.play).toHaveBeenCalledTimes(1)
      expect(player.playStarts).toEqual([0])
      expect(player.previewBeat).toHaveBeenCalledTimes(1)
      expect(player.seekBeat).not.toHaveBeenCalled()
      expect(api.cursorKey.value).toBe(keys[2])

      // ▶ → engine reaches Tp → pause → ▶ resumes at Tp, not at 0.
      // Tp is set externally (as the real engine would advance tickPosition
      // and emit it on the position event the bar listens to); the dumb
      // play() merely records it. A restart-at-zero bug would record 0.
      for (const cb of player.listeners.state) cb('playing')
      const pausedTick = 123456
      player.tickPosition = pausedTick
      for (const cb of player.listeners.position) cb({ ms: 1000, tick: pausedTick })
      await api.togglePlay()
      expect(player.pause).toHaveBeenCalledTimes(1)
      for (const cb of player.listeners.state) cb('paused')
      await api.togglePlay()
      expect(player.play).toHaveBeenCalledTimes(2)
      expect(player.playStarts[1]).toBe(pausedTick)
      expect(player.playStarts[1]).not.toBe(0)
      expect(player.previewBeat).toHaveBeenCalledTimes(1)
      expect(player.seekBeat).not.toHaveBeenCalled()

      for (const cb of player.listeners.state) cb('playing')
      const later = keys[5]!
      await api.tapBeat(later)
      await api.tapBeat(later)
      expect(player.seekBeat).toHaveBeenCalledWith(later)
      expect(player.previewBeat).toHaveBeenCalledTimes(1)
      expect(api.cursorKey.value).toBe(later)
      expect(api.cursorBar.value).toBe(barOfBeatKey(later))
    } finally {
      wrapper.unmount()
    }
  })

  it('F01: a tap while the engine is still loading never starts a second player', async () => {
    const score = await loadFixture('full-song.gp')
    let resolveAvailable!: (ok: boolean) => void
    scorePlayerAvailable.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (resolveAvailable = resolve)),
    )
    const firstPlayer = fakePlayer()
    const secondPlayer = fakePlayer()
    createScorePlayer.mockReturnValueOnce(firstPlayer).mockReturnValueOnce(secondPlayer)
    const { wrapper, api } = mountPlayback(score)
    try {
      api.open()
      const first = api.togglePlay()
      const { flushPromises } = await import('@vue/test-utils')
      await flushPromises()
      const tapKey = beatKeysOfTrack(score, 5)[3]!
      const tap = api.tapBeat(tapKey)
      await flushPromises()
      // One engine probe in flight: the tap must not start a second one.
      expect(scorePlayerAvailable).toHaveBeenCalledTimes(1)
      resolveAvailable(true)
      await first
      await tap
      await Promise.resolve()
      await Promise.resolve()
      expect(createScorePlayer).toHaveBeenCalledTimes(1)
    } finally {
      wrapper.unmount()
    }
  })
})
