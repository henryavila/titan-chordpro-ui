import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { exporter, importer, midi, model, Settings } from '@coderline/alphatab'
import type { ScoreReference } from '../../src/core'
import { excerptGp, excerptMidi, excerptScore } from '../../src/vue/chart/export-excerpt'

function bytesOf(name: string): Uint8Array {
  return new Uint8Array(readFileSync(`fixtures/notation/${name}`))
}

function load(bytes: Uint8Array): model.Score {
  return importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
}

/** Duration per beat and fret/string per note, staff by staff. */
function barSignature(track: model.Track, bar: number): unknown {
  return track.staves.map(staff => staff.bars[bar - 1]!.voices.map(voice =>
    voice.beats.map(beat => [beat.duration, beat.notes.map(note => [note.fret, note.string])]),
  ))
}

function generateMidi(score: model.Score): midi.MidiFile {
  const file = new midi.MidiFile()
  const generator = new midi.MidiFileGenerator(score, new Settings(), new midi.AlphaSynthMidiFileHandler(file, true))
  generator.generate()
  return file
}

describe('export-excerpt', () => {
  it('exports track 4 bars 17–24 as a re-importable .gp with the same notes', async () => {
    const bytes = bytesOf('full-song.gp')
    const reference: ScoreReference = { src: 'full-song.gp', track: 4, start: 17, end: 24 }
    const original = load(bytes).tracks[3]!
    const exported = await excerptGp(bytes, reference)
    const score = load(exported)
    expect(score.tracks).toHaveLength(1)
    expect(score.masterBars).toHaveLength(8)
    for (let bar = 1; bar <= 8; bar++) {
      expect(barSignature(score.tracks[0]!, bar)).toEqual(barSignature(original, bar + 16))
    }
  })

  it('a range that cuts a tie still re-imports', async () => {
    const bytes = bytesOf('full-song.gp')
    const original = load(bytes)
    const incoming = original.tracks[0]!.staves[0]!.bars[16]!.voices.flatMap(voice =>
      voice.beats.flatMap(beat => beat.notes.filter(note => note.tieOrigin)),
    )
    expect(incoming.length).toBeGreaterThan(0)
    const outgoing = original.tracks[0]!.staves.flatMap(staff =>
      staff.bars[23]!.voices.flatMap(voice =>
        voice.beats.flatMap(beat => beat.notes.filter(note => note.tieDestination)),
      ),
    )
    expect(outgoing.length).toBeGreaterThan(0)
    const exported = await excerptGp(bytes, { src: 'full-song.gp', track: 1, start: 17, end: 24 })
    const score = load(exported)
    expect(score.tracks).toHaveLength(1)
    expect(score.masterBars).toHaveLength(8)
    // Incoming links from before the excerpt are cut.
    const firstNotes = score.tracks[0]!.staves.flatMap(staff =>
      staff.bars[0]!.voices.flatMap(voice => voice.beats.flatMap(beat => beat.notes)),
    )
    expect(firstNotes.every(note => !note.tieOrigin && !note.isTieDestination)).toBe(true)
    // Outgoing links past the end are cut: the last bar holds no forward tie.
    const lastNotes = score.tracks[0]!.staves.flatMap(staff =>
      staff.bars[7]!.voices.flatMap(voice => voice.beats.flatMap(beat => beat.notes)),
    )
    expect(lastNotes.every(note => !note.tieDestination)).toBe(true)
  })

  it('a range that cuts the repeat re-imports and still generates MIDI', async () => {
    const bytes = bytesOf('repeat-alternate-endings.gp')
    const exported = await excerptGp(bytes, { src: 'repeat-alternate-endings.gp', track: 1, start: 2, end: 4 })
    const score = load(exported)
    expect(score.masterBars).toHaveLength(3)
    expect(score.masterBars.some(bar => bar.isRepeatEnd)).toBe(false)
    expect(score.masterBars.some(bar => bar.alternateEndings !== 0)).toBe(false)
    const file = generateMidi(score)
    const binary = file.toBinary()
    expect(binary.length).toBeGreaterThan(0)
    expect(String.fromCharCode(binary[0]!, binary[1]!, binary[2]!, binary[3]!)).toBe('MThd')
  })

  it('carries the tempo change from before the excerpt into the first bar', async () => {
    const bytes = bytesOf('full-song.gp')
    expect(load(bytes).tempo).toBe(95)
    const score = await excerptScore(bytes, { src: 'full-song.gp', track: 4, start: 17, end: 24 })
    expect(score.tempo).toBe(95)
    const late = await excerptScore(bytes, { src: 'full-song.gp', track: 4, start: 87, end: 88 })
    expect(late.tempo).toBe(90)
  })

  it('keeps the alternate ending on the closing bar when the repeat starts inside the excerpt', async () => {
    const bytes = bytesOf('repeat-alternate-endings.gp')
    const copy = model.JsonConverter.jsObjectToScore(
      model.JsonConverter.scoreToJsObject(load(bytes)),
    )
    copy.masterBars[3]!.alternateEndings = 4
    copy.finish(new Settings())
    const modified = new exporter.Gp7Exporter().export(copy, new Settings())
    expect(load(modified).masterBars[3]!.alternateEndings).toBe(4)
    const score = await excerptScore(modified, {
      src: 'repeat-alternate-endings.gp',
      track: 1,
      start: 1,
      end: 4,
    })
    expect(score.masterBars).toHaveLength(4)
    expect(score.masterBars[3]!.isRepeatEnd).toBe(true)
    expect(score.masterBars[3]!.alternateEndings).toBe(4)
  })

  it('exports the excerpt as MIDI starting with MThd', async () => {
    const bytes = bytesOf('full-song.gp')
    const binary = await excerptMidi(bytes, { src: 'full-song.gp', track: 4, start: 17, end: 24 })
    expect(binary.length).toBeGreaterThan(0)
    expect(String.fromCharCode(binary[0]!, binary[1]!, binary[2]!, binary[3]!)).toBe('MThd')
  })

  it('keeps the original bytes untouched', async () => {
    const bytes = bytesOf('full-song.gp')
    const before = bytes.slice()
    await excerptScore(bytes, { src: 'full-song.gp', track: 4, start: 17, end: 24 })
    expect(bytes).toEqual(before)
  })
})
