import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { createPlaybackConfirm } from '../../src/vue/use/playbackConfirm'
import {
  resetScorePlaybackSession,
  releaseSounding,
  takeSounding,
} from '../../src/vue/use/score-playback-state'

/**
 * ALPHATAB-CL1 cleanup: a paused card must leave `starting`.
 * Card B starts while card A is still `starting`; B pauses A before
 * `sounding` switches to B (the engine notifies synchronously), so A sees
 * a pause it owns and keeps "Carregando som…" with ▶ disabled forever.
 */
describe('playbackConfirm: a card paused by another card leaves starting', () => {
  it('card A in starting drops to idle when card B takes the session', () => {
    resetScorePlaybackSession()
    const playingA = ref(false)
    const confirmA = createPlaybackConfirm(playingA)
    // A sounds and requests play: busy until audible.
    const selfA = {
      pause: () => {
        // The engine answers pause() synchronously: the onState handler runs
        // before takeSounding(B) switches the session, so A still owns it.
        const owned = releaseSounding(selfA)
        confirmA.notePaused(owned)
      },
    }
    takeSounding(selfA)
    confirmA.requestPlay()
    expect(confirmA.starting.value).toBe(true)

    // B takes the session: A is paused first, synchronously.
    const selfB = { pause: () => {} }
    takeSounding(selfB)

    // A must be back to ▶ idle, not stuck on "Carregando som…".
    expect(confirmA.starting.value).toBe(false)
    expect(playingA.value).toBe(false)
  })

  it('the same holds for a Gravação bar in starting (same takeSounding path)', () => {
    resetScorePlaybackSession()
    const playingRec = ref(false)
    const confirmRec = createPlaybackConfirm(playingRec)
    const selfRec = {
      pause: () => {
        const owned = releaseSounding(selfRec)
        confirmRec.notePaused(owned)
      },
    }
    takeSounding(selfRec)
    confirmRec.requestPlay()
    // The recording confirmation also waits on media time, but the pause is
    // the same session handover: it must not stick on busy until ✕.
    takeSounding({ pause: () => {} })
    expect(confirmRec.starting.value).toBe(false)
    expect(playingRec.value).toBe(false)
  })

  it('the own stop()-rewind echo inside play() still keeps the confirmation', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    const self = { pause: () => {} }
    takeSounding(self)
    confirm.requestPlay()
    // The card's own play() rewinds through stop(): a paused echo it still
    // owns must not cancel the pending confirmation.
    confirm.notePaused(true)
    expect(confirm.starting.value).toBe(true)
  })
})

/**
 * ALPHATAB-CL1 cleanup: seek events must not confirm playback.
 * alphaTab fires positionChanged with isSeek for note taps during warm-up;
 * those jumps counted as advance and confirmed "playing" with no sound.
 */
describe('playbackConfirm: seek events never advance the confirmation', () => {
  it('two seeking jumps with playing state stay busy; real advances confirm', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.requestPlay()

    confirm.notePlaying()
    expect(confirm.starting.value).toBe(true)

    // Taps during warm-up seek the playhead: not audible progress.
    confirm.notePosition(120, 172801, true)
    expect(confirm.starting.value).toBe(true)
    confirm.notePosition(150, 172805, true)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)

    // Genuine advancing time still confirms, twice past the baseline.
    confirm.notePosition(180, 172810)
    expect(confirm.starting.value).toBe(true)
    confirm.notePosition(210, 172815)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
  })

  it('a seek never counts as the first advance', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.requestPlay()
    confirm.notePlaying()

    confirm.notePosition(120, 172801, true)
    // One real event after only seeks is still the first advance: busy.
    confirm.notePosition(150, 172805)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    confirm.notePosition(180, 172810)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
  })
})
