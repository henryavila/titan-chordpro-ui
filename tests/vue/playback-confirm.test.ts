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
 * Card B starts while card A is still `starting`. Claiming the session
 * before pausing A keeps A from seeing a pause it owns and sticking on
 * "Carregando som…" with ▶ disabled forever.
 */
describe('playbackConfirm: a card paused by another card leaves starting', () => {
  it('synth bar: the worker answers later, after the session already moved', () => {
    resetScorePlaybackSession()
    const playingA = ref(false)
    const confirmA = createPlaybackConfirm(playingA)
    // The default synthesizer posts pause() to its worker
    // (AlphaSynthWebWorkerApi), so the paused state arrives after
    // takeSounding(B) already claimed the session.
    let deferredPause: (() => void) | null = null
    const selfA = {
      pause: () => {
        deferredPause = () => {
          const owned = releaseSounding(selfA)
          confirmA.notePaused(owned)
        }
      },
    }
    takeSounding(selfA)
    confirmA.requestPlay()
    expect(confirmA.starting.value).toBe(true)

    // B takes the session; A is asked to pause but answers later.
    const selfB = { pause: () => {} }
    takeSounding(selfB)
    expect(deferredPause).not.toBeNull()
    deferredPause!()

    // A must be back to ▶ idle, not stuck on "Carregando som…".
    expect(confirmA.starting.value).toBe(false)
    expect(playingA.value).toBe(false)
  })

  it('Gravação bar: the backing track answers inside the pause call', () => {
    resetScorePlaybackSession()
    const playingRec = ref(false)
    const confirmRec = createPlaybackConfirm(playingRec)
    const selfRec = {
      pause: () => {
        // The local BackingTrackPlayer flips the state synchronously, so
        // the onState handler runs inside prev.pause() — after the session
        // already moved to the new card, it sees a foreign pause.
        const owned = releaseSounding(selfRec)
        confirmRec.notePaused(owned)
      },
    }
    takeSounding(selfRec)
    confirmRec.setRecording(true)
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

  it('a seek drops partial progress so a seek plus one echo cannot stack', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.requestPlay()
    confirm.notePlaying()

    confirm.notePosition(120, 480)
    expect(confirm.starting.value).toBe(true)
    // A tap repositions without sounding: the earlier advance is dropped.
    confirm.notePosition(9000, 16321, true)
    confirm.notePosition(9050, 16330)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    confirm.notePosition(9100, 16340)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
  })
})

/**
 * ALPHATAB-CL1-F01: in Gravação the synth clock echoes that follow a seek
 * (isSeek:true then non-seek repeats at the seek target) must never confirm.
 * Only the backing-track media element's own time advancing counts.
 */
describe('playbackConfirm: Gravação confirms only from media time', () => {
  it('two taps during warm-up stay busy while the media time is frozen', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.setRecording(true)
    confirm.requestPlay()
    confirm.notePlaying()
    expect(confirm.starting.value).toBe(true)

    // First tap: seek + three echoes at the seek target, media frozen.
    confirm.notePosition(9000, 16321, true)
    confirm.noteAudioTime(9000, true)
    confirm.notePosition(9000, 16321, false)
    confirm.noteAudioTime(9000, false)
    confirm.notePosition(9000, 16321, false)
    confirm.noteAudioTime(9000, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)

    // Second tap to a later position: same echo shape, media jumped but
    // frozen again. Without the media-only rule the 9500 > 9000 synth jump
    // would confirm "playing" with no sound.
    confirm.notePosition(9500, 17000, true)
    confirm.noteAudioTime(9500, true)
    confirm.notePosition(9500, 17000, false)
    confirm.noteAudioTime(9500, false)
    confirm.notePosition(9500, 17000, false)
    confirm.noteAudioTime(9500, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
  })

  it('synth echoes alone never confirm in Gravação, even when advancing', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.setRecording(true)
    confirm.requestPlay()
    confirm.notePlaying()

    // Advancing synth time with a frozen media clock: not real audio.
    confirm.notePosition(9000, 16321, false)
    confirm.noteAudioTime(0, false)
    confirm.notePosition(9050, 16330, false)
    confirm.noteAudioTime(0, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
  })

  it('twice-advancing media time confirms, even with synth echoes between', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.setRecording(true)
    confirm.requestPlay()
    confirm.notePlaying()

    confirm.notePosition(9000, 16321, false)
    confirm.noteAudioTime(9000, false)
    expect(confirm.starting.value).toBe(true)
    confirm.notePosition(9020, 16330, false)
    confirm.noteAudioTime(9050, false)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
  })

  it('a media seek drops partial progress', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.setRecording(true)
    confirm.requestPlay()
    confirm.notePlaying()

    confirm.noteAudioTime(9000, false)
    expect(confirm.starting.value).toBe(true)
    confirm.noteAudioTime(9500, true)
    confirm.noteAudioTime(9550, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    confirm.noteAudioTime(9600, false)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
  })
})

/**
 * ALPHATAB-CL3: pausing late, tapping an earlier note and pressing ▶ while
 * the preview still sounds must confirm once audio advances from there. The
 * preview one-shot reports no position change, so `lastMs` is still the late
 * paused point when `requestPlay()` captures it — the stop()-rewind seeks
 * inside play() re-anchor the baseline to where playback really starts.
 */
describe('playbackConfirm: tap earlier then play confirms from there', () => {
  it('seeks after the request re-anchor the baseline and the cursor floor', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    // Paused at a later point: the last event before the request is late.
    confirm.notePosition(20000, 5000, false)
    confirm.requestPlay()
    confirm.notePlaying()
    // play() rewinds through stop() before jumping to the armed tap.
    confirm.notePosition(0, 0, true)
    confirm.notePosition(2000, 500, true)
    // Real advance from the tapped position confirms, twice past it.
    confirm.notePosition(2050, 510, false)
    expect(confirm.starting.value).toBe(true)
    confirm.notePosition(2100, 520, false)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
    // The cursor floor moved with the seeks: the tapped tick is not a stale
    // echo behind the request.
    expect(confirm.acceptBeat(500)).toBe(true)
  })
})

/**
 * ALPHATAB-CL4-F01/F02: Gravação must never seed the media baseline with the
 * score clock. The paused late → tap an earlier note → ▶ sequence re-anchors
 * the confirmation on the backing-track `<audio>` time, and a seek whose
 * media read is temporarily unavailable leaves that baseline unset until the
 * first real media reading instead of copying score milliseconds into it.
 */
describe('playbackConfirm: Gravação tap earlier then play follows the media clock', () => {
  it('confirms only once the backing track advances from the new start', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.setRecording(true)
    // Paused late on the file's own clock: score and media agree here.
    confirm.notePosition(20000, 5000, false)
    confirm.noteAudioTime(20000, false)
    confirm.requestPlay()
    confirm.notePlaying()
    // play() rewinds through stop() before jumping to the armed earlier tap.
    confirm.notePosition(0, 0, true)
    confirm.noteAudioTime(2000, true)
    confirm.notePosition(2000, 500, true)
    confirm.noteAudioTime(2000, true)
    // Frozen media clock at the tapped start: nothing is sounding yet, even
    // though the request baseline was the late paused 20000 ms.
    confirm.noteAudioTime(2000, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    // First real advance from 2000: still held (a lone tick can precede a
    // stall).
    confirm.noteAudioTime(2050, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    // Second advance past 2050 is audible progress.
    confirm.noteAudioTime(2100, false)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
    // The cursor floor moved with the seeks: the tapped tick is not a stale
    // echo behind the request.
    expect(confirm.acceptBeat(500)).toBe(true)
  })

  it('a seek without a media read never anchors from score time', () => {
    resetScorePlaybackSession()
    const playing = ref(false)
    const confirm = createPlaybackConfirm(playing)
    confirm.setRecording(true)
    // The score clock and the media clock are not the same clock: paused
    // here, the score says 5000 ms while the file's <audio> says 35000 ms.
    confirm.notePosition(5000, 5000, false)
    confirm.noteAudioTime(35000, false)
    confirm.requestPlay()
    confirm.notePlaying()
    // The earlier tap seeks while the media element cannot be read
    // (teardown-ish), so only the score clock was written: 1000 ms.
    confirm.notePosition(1000, 500, true)
    // The media element answers again at the seek target (31000 ms is the
    // same instant as score 1000 ms). That reading is where playback starts,
    // not an advance past it — the score milliseconds must never have become
    // the media baseline, or this reading would count as real progress.
    confirm.noteAudioTime(31000, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    confirm.noteAudioTime(31050, false)
    expect(confirm.starting.value).toBe(true)
    expect(playing.value).toBe(false)
    confirm.noteAudioTime(31100, false)
    expect(confirm.starting.value).toBe(false)
    expect(playing.value).toBe(true)
  })
})
