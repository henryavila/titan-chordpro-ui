import type { model } from '@coderline/alphatab'
import type { ScoreReference } from '@henryavila/titan-chordpro-ui'
import { isolateExcerpt, loadNotation } from './notation-loader'

/** Clear forward links whose destination falls outside the excerpt, before slicing. */
function clearOutgoingLinks(score: model.Score, start: number, end: number): void {
  const inside = (barIndex: number) => barIndex >= start - 1 && barIndex < end
  for (const track of score.tracks) for (const staff of track.staves) for (const bar of staff.bars)
    for (const voice of bar.voices) for (const beat of voice.beats) {
      if (!inside(beat.voice.bar.index)) continue
      if (beat.isLegatoOrigin && beat.nextBeat && !inside(beat.nextBeat.voice.bar.index)) beat.isLegatoOrigin = false
      if (beat.effectSlurDestination && !inside(beat.effectSlurDestination.voice.bar.index)) {
        beat.effectSlurDestination.effectSlurOrigin = null
        beat.effectSlurDestination = null
      }
      for (const note of beat.notes) {
        if (note.tieDestination && !inside(note.tieDestination.beat.voice.bar.index)) {
          note.tieDestination.tieOrigin = null
          note.tieDestination.isTieDestination = false
          note.tieDestination = null
        }
        if (note.slurDestination && !inside(note.slurDestination.beat.voice.bar.index)) {
          note.slurDestination.slurOrigin = null
          note.slurDestination.isSlurDestination = false
          note.slurDestination = null
        }
        if (note.hammerPullDestination && !inside(note.hammerPullDestination.beat.voice.bar.index)) {
          note.hammerPullDestination.hammerPullOrigin = null
          note.hammerPullDestination = null
        }
        if (note.slideTarget && !inside(note.slideTarget.beat.voice.bar.index)) {
          note.slideTarget.slideOrigin = null
          note.slideTarget = null
        }
        if (note.effectSlurOrigin && !inside(note.effectSlurOrigin.beat.voice.bar.index)) {
          note.effectSlurOrigin.effectSlurDestination = null
          note.effectSlurOrigin = null
        }
        if (note.effectSlurDestination && !inside(note.effectSlurDestination.beat.voice.bar.index)) {
          note.effectSlurDestination.effectSlurOrigin = null
          note.effectSlurDestination = null
        }
      }
    }
}

/** Drop repeat closes and alternate endings whose matching start falls outside the range. */
function clipRepeats(masterBars: model.MasterBar[]): void {
  let open = 0
  for (const bar of masterBars) {
    // A bar that closes a repeat still belongs to that repeat, so check the
    // alternate endings before closing it.
    const repeatsOpen = open > 0 || bar.isRepeatStart
    if (bar.alternateEndings !== 0 && !repeatsOpen) bar.alternateEndings = 0
    if (bar.isRepeatStart) open++
    else if (bar.isRepeatEnd) {
      if (open > 0) open--
      else bar.repeatCount = 0
    }
  }
}

/**
 * A private copy of the score with only the reference track and the bar
 * range `start..end` (end omitted = to the end). The imported score, the
 * original bytes and the chart text are never modified.
 */
export async function excerptScore(bytes: Uint8Array, reference: ScoreReference): Promise<model.Score> {
  const alpha = await import('@coderline/alphatab')
  const loaded = await loadNotation(bytes)
  const score = alpha.model.JsonConverter.jsObjectToScore(alpha.model.JsonConverter.scoreToJsObject(loaded))
  const total = score.masterBars.length
  const end = reference.end ?? total
  const selected = score.tracks[reference.track - 1]
  if (!selected) throw new Error('A faixa escolhida não existe neste arquivo.')
  if (reference.start < 1 || reference.start > total || end < reference.start || end > total)
    throw new Error(`O arquivo tem ${total} compassos. Ajuste o trecho.`)
  // Incoming links first (shared helper), then forward links, then slice.
  isolateExcerpt(score, reference.start, end)
  clearOutgoingLinks(score, reference.start, end)
  // score.tempo only reflects the first bar, so an excerpt starting after a
  // tempo change would fall back to 120. Carry the effective tempo forward.
  let carriedTempo: model.Automation | null = null
  for (let i = 0; i < reference.start - 1 && i < score.masterBars.length; i++) {
    for (const automation of score.masterBars[i]!.tempoAutomations) carriedTempo = automation
  }
  score.tracks = [selected]
  selected.index = 0
  selected.score = score
  for (const staff of selected.staves) {
    staff.bars = staff.bars.slice(reference.start - 1, end)
    staff.bars.forEach((bar, index) => {
      bar.index = index
      bar.staff = staff
      bar.previousBar = index > 0 ? staff.bars[index - 1]! : null
      bar.nextBar = index < staff.bars.length - 1 ? staff.bars[index + 1]! : null
    })
    for (const bar of staff.bars) for (const voice of bar.voices) {
      if (!voice.beats.length) continue
      voice.beats[0]!.previousBeat = null
      voice.beats[voice.beats.length - 1]!.nextBeat = null
    }
  }
  const masterBars = score.masterBars.slice(reference.start - 1, end)
  score.masterBars = masterBars
  masterBars.forEach((bar, index) => {
    bar.index = index
    bar.score = score
    bar.previousMasterBar = index > 0 ? masterBars[index - 1]! : null
    bar.nextMasterBar = index < masterBars.length - 1 ? masterBars[index + 1]! : null
  })
  masterBars[0]!.start = 0
  const firstBar = masterBars[0]!
  if (carriedTempo && !firstBar.tempoAutomations.some(automation => automation.ratioPosition === 0)) {
    const automation = new alpha.model.Automation()
    automation.type = alpha.model.AutomationType.Tempo
    automation.isLinear = carriedTempo.isLinear
    automation.value = carriedTempo.value
    automation.ratioPosition = 0
    automation.text = carriedTempo.text
    automation.isVisible = carriedTempo.isVisible
    firstBar.tempoAutomations.unshift(automation)
  }
  clipRepeats(masterBars)
  score.rebuildRepeatGroups()
  score.finish(new alpha.Settings())
  return score
}

/** Only the excerpt, as a Guitar Pro file. */
export async function excerptGp(bytes: Uint8Array, reference: ScoreReference): Promise<Uint8Array> {
  const alpha = await import('@coderline/alphatab')
  const score = await excerptScore(bytes, reference)
  return new alpha.exporter.Gp7Exporter().export(score, new alpha.Settings())
}

/** Only the excerpt, as a MIDI file. */
export async function excerptMidi(bytes: Uint8Array, reference: ScoreReference): Promise<Uint8Array> {
  const alpha = await import('@coderline/alphatab')
  const score = await excerptScore(bytes, reference)
  const file = new alpha.midi.MidiFile()
  const handler = new alpha.midi.AlphaSynthMidiFileHandler(file, true)
  new alpha.midi.MidiFileGenerator(score, new alpha.Settings(), handler).generate()
  return file.toBinary()
}
