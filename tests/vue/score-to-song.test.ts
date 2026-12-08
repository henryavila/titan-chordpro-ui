import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importer, Settings } from '@coderline/alphatab'
import { isPlayedLine } from '../../src/core'
import { importedSongToChordPro } from '../../src/core/import/score-song'
import { pickLyricsTrack, scoreToImportedSong } from '../../src/vue/edit/score-to-song'
import type { ScoreLike } from '../../src/vue/edit/score-to-song'

function load(name: string) {
  const bytes = new Uint8Array(readFileSync(`fixtures/notation/${name}`))
  return importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
}

function draftOf(name: string, track?: number): string {
  const score = load(name)
  const index = track ?? pickLyricsTrack(score)
  return importedSongToChordPro(scoreToImportedSong(score, index))
}

describe('score-to-song', () => {
  it('picks the track with beat lyrics', () => {
    const score = load('beat-lyrics.gp')
    expect(pickLyricsTrack(score)).toBe(0)
    const out = draftOf('beat-lyrics.gp')
    for (const word of ['This', 'is', 'a', 'test file', 'for', 'lyrics']) {
      expect(out, word).toContain(word)
    }
    const sung = out.split('\n').find((l) => l.includes('This'))
    expect(isPlayedLine(sung ?? '')).toBe(false)
  })

  it('picks the track with chord names when there are no lyrics', () => {
    const score = load('chords.gp')
    expect(pickLyricsTrack(score)).toBe(0)
    const out = draftOf('chords.gp')
    for (const chord of ['[C]', '[Cm]', '[D]', '[Dm]']) {
      expect(out, chord).toContain(chord)
    }
  })

  it('reads rhythm.gp chord names in 6/8', () => {
    const out = draftOf('rhythm.gp')
    for (const chord of ['[Cm]', '[Csus2]', '[Gm]']) {
      expect(out, chord).toContain(chord)
    }
    expect(out).toContain('{time:6/8}')
  })

  it('reads full-song.gp sections and tempo', () => {
    const out = draftOf('full-song.gp')
    expect(out).toContain('{c:Chorus}')
    expect(out).toContain('{c:Final Chorus}')
    expect(out).toContain('{tempo:95}')
    expect(out).toContain('{title:The crow, the owl and the dove}')
  })

  it('carries the staff capo into the draft', () => {
    const score = load('chords.gp')
    score.tracks[0]!.staves[0]!.capo = 2
    const out = importedSongToChordPro(scoreToImportedSong(score, 0))
    expect(out).toContain('{capo:2}')
  })

  it('prefers a track with lyrics over one with only chords', () => {
    const score: ScoreLike = {
      title: 'Fake',
      tempo: 100,
      masterBars: [{ timeSignatureNumerator: 4, timeSignatureDenominator: 4, section: null }],
      tracks: [
        {
          staves: [
            {
              capo: 0,
              bars: [{ voices: [{ beats: [{ playbackStart: 0, chord: { name: 'G' }, chordId: null, lyrics: null }] }] }],
              chords: null,
            },
          ],
        },
        {
          staves: [
            {
              capo: 0,
              bars: [{ voices: [{ beats: [{ playbackStart: 0, chordId: null, lyrics: ['hey'] }] }] }],
              chords: null,
            },
          ],
        },
      ],
    }
    expect(pickLyricsTrack(score)).toBe(1)
    expect(pickLyricsTrack({ ...score, tracks: [score.tracks![0]!] })).toBe(0)
  })

  it('falls back to track 0 with neither lyrics nor chords', () => {
    const score = load('full-song.gp')
    expect(pickLyricsTrack(score)).toBe(0)
  })
})
