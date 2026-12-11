import { watch, type Ref } from 'vue'
import type { StrumPattern } from '@henryavila/titan-chordpro-ui'
import type { useMetronome } from './useMetronome'
import type { useStrumSound } from './useStrumSound'
import { effectiveChannels, strumAudibleDuringRun } from './rehearsal-audio'

/** Feed the Cifra/Letra batida scheduler; whole-song Partitura never plays strums. */
export function useMetronomeStrum(deps: {
  met: ReturnType<typeof useMetronome>
  strumSound: ReturnType<typeof useStrumSound>
  strumPattern: Ref<StrumPattern | null | undefined>
  scoreReading?: Ref<boolean>
}) {
  watch(
    () => deps.met.running.value,
    (on) => {
      // Starting the metronome is a user gesture — unlock AudioContext here so
      // the first strum is not stuck behind a pending resume(). Silent Rolar
      // must not arm the kit.
      if (on && !deps.scoreReading?.value && !deps.met.runSilent.value && deps.strumSound.enabled.value) void deps.strumSound.arm()
    },
  )
  watch(
    [
      () => deps.met.beatClock.value,
      () => deps.met.scoreDriven.value,
      () => deps.scoreReading?.value,
      () => deps.met.running.value,
      () => deps.met.bpm.value,
      () => deps.met.runSilent.value,
      () => deps.met.countIn.value,
      deps.strumPattern,
      () => deps.strumSound.enabled.value,
      () => deps.met.sound.value,
    ],
    () => {
      if (!deps.met.running.value) {
        if (!deps.strumSound.previewRunning.value) deps.strumSound.reset()
        return
      }
      if (deps.scoreReading?.value || deps.met.scoreDriven.value) {
        deps.strumSound.reset()
        return
      }
      const ch = effectiveChannels({
        sound: deps.met.sound.value,
        strumSound: deps.strumSound.enabled.value,
        rollSilent: deps.met.runSilent.value,
      })
      // Count-in bar is click/visual only — batida stays mute until the chart joins.
      if (
        !strumAudibleDuringRun({
          strumSound: ch.strum,
          rollSilent: false,
          countIn: deps.met.countIn.value,
        })
      ) {
        if (deps.met.countIn.value > 0) deps.strumSound.reset()
        return
      }
      // View playback follows the saved chart pattern (not the draft).
      // BPM feeds attack lookahead so the strum peak lands on the highlight.
      deps.strumSound.sync(deps.met.beatClock.value, deps.strumPattern.value, deps.met.bar.value, deps.met.bpm.value)
    },
  )
}
