import { describe, expect, it } from 'vitest'
import { beatsPerBar, isPlayedLine, lineBeats, marksPerBeat, parse } from '../../src/core'
import { importedSongToChordPro } from '../../src/core/import/score-song'
import type { ImportedBar, ImportedSong } from '../../src/core/import/score-song'

function song(partial: Partial<ImportedSong> & { bars: ImportedBar[] }): ImportedSong {
  return { tempo: 100, capo: 0, ...partial }
}

function bar(partial: Partial<ImportedBar> = {}): ImportedBar {
  return { meter: '4/4', chords: [], syllables: [], ...partial }
}

/** Every played line must carry exactly its bars' clock beats. */
function expectExactClock(out: string, meter: string, barsPerLine: number) {
  const doc = parse(out)
  expect(doc.sections.length).toBeGreaterThan(0)
  const expected = barsPerLine * beatsPerBar(meter) * marksPerBeat(meter)
  const played = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
  expect(played.length).toBeGreaterThan(0)
  for (const line of played) expect(lineBeats(line)).toBe(expected)
}

describe('importedSongToChordPro', () => {
  it('writes one 4/4 played bar as [G]x///', () => {
    const out = importedSongToChordPro(
      song({ bars: [bar({ chords: [{ at: 0, name: 'G' }] })] }),
    )
    expect(out).toContain('[G]x///')
    expectExactClock(out, '4/4', 1)
  })

  it('writes chords on beats 1 and 3 as [Dsus]x/ [D]//', () => {
    const out = importedSongToChordPro(
      song({
        bars: [bar({ chords: [{ at: 0, name: 'Dsus' }, { at: 2, name: 'D' }] })],
      }),
    )
    expect(out).toContain('[Dsus]x/ [D]//')
    expectExactClock(out, '4/4', 1)
  })

  it('writes one 6/8 bar as six marks', () => {
    const out = importedSongToChordPro(
      song({ bars: [bar({ meter: '6/8', chords: [{ at: 0, name: 'E' }] })] }),
    )
    expect(out).toContain('[E]x/////')
    expectExactClock(out, '6/8', 1)
  })

  it('continues the previous chord through a bar with no chord', () => {
    const out = importedSongToChordPro(
      song({
        bars: [bar({ chords: [{ at: 0, name: 'G' }] }), bar()],
      }),
    )
    expect(out).toContain('[G]x/// x///')
    expectExactClock(out, '4/4', 2)
  })

  it('repeats the chord when a continuation crosses a line break', () => {
    const out = importedSongToChordPro(
      song({
        bars: [bar({ chords: [{ at: 0, name: 'G' }] }), bar(), bar(), bar(), bar()],
      }),
    )
    const lines = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toBe('[G]x/// x/// x/// x///')
    // A bare `x///` at the start of a line undercounts by one (MARCAS-X
    // quirk 1), so the chord is named again instead of leaking time.
    expect(lines[1]).toBe('[G]x///')
  })

  it('skips a chordless bar with no chord to continue', () => {
    const out = importedSongToChordPro(song({ bars: [bar()] }))
    expect(out.split('\n').filter((l) => l.trim() && isPlayedLine(l))).toHaveLength(0)
  })

  it('joins hyphenated syllables and puts a mid-word chord before its syllable', () => {
    const out = importedSongToChordPro(
      song({
        bars: [
          bar({
            chords: [{ at: 1, name: 'C' }],
            syllables: [
              { at: 0, text: 'Hel-' },
              { at: 1, text: 'lo' },
              { at: 2, text: 'world' },
            ],
          }),
        ],
      }),
    )
    const line = out.split('\n').find((l) => l.includes('Hel'))
    expect(line).toBe('Hel[C]lo world')
    expect(lineBeats(line ?? '')).toBe(0)
    expect(isPlayedLine(line ?? '')).toBe(false)
  })

  it('drops standalone hyphen markers and moves a late chord to the bar end', () => {
    const out = importedSongToChordPro(
      song({
        bars: [
          bar({
            chords: [{ at: 2, name: 'D' }],
            syllables: [{ at: 0, text: 'hey' }, { at: 1, text: '-' }, { at: 1.5, text: 'you' }],
          }),
        ],
      }),
    )
    const line = out.split('\n').find((l) => l.includes('hey'))
    expect(line).toBe('hey you [D]')
  })

  it('starts a section per marker with a blank line before it', () => {
    const out = importedSongToChordPro(
      song({
        title: 'Draft',
        tempo: 95,
        bars: [
          bar({ chords: [{ at: 0, name: 'G' }] }),
          bar({ marker: 'Chorus', chords: [{ at: 0, name: 'C' }] }),
        ],
      }),
    )
    expect(out).toContain('\n\n{c:Chorus}')
    expect(out.indexOf('{c:Chorus}')).toBeGreaterThan(out.indexOf('[G]x///'))
  })

  it('writes metadata in chart order and never duration or key', () => {
    const out = importedSongToChordPro(
      song({
        title: 'Song',
        artist: 'Band',
        album: 'Record',
        tempo: 95,
        capo: 2,
        bars: [bar({ chords: [{ at: 0, name: 'G' }] })],
      }),
    )
    const head = out.split('\n').slice(0, 6)
    expect(head).toEqual([
      '{title:Song}',
      '{artist:Band}',
      '{album:Record}',
      '{tempo:95}',
      '{time:4/4}',
      '{capo:2}',
    ])
    expect(out).not.toContain('{duration:')
    expect(out).not.toContain('{key:')
  })

  it('breaks a new line every 4 bars', () => {
    const bars = Array.from({ length: 5 }, () => bar({ chords: [{ at: 0, name: 'G' }] }))
    const out = importedSongToChordPro(song({ bars }))
    const lines = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
    expect(lines).toHaveLength(2)
    expect(lineBeats(lines[0] ?? '')).toBe(16)
    expect(lineBeats(lines[1] ?? '')).toBe(4)
  })

  it('breaks every 2 bars when the meter has more than 4 click beats', () => {
    const bars = Array.from({ length: 3 }, () => bar({ meter: '6/4', chords: [{ at: 0, name: 'G' }] }))
    const out = importedSongToChordPro(song({ bars }))
    const lines = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
    expect(lines).toHaveLength(2)
    expect(lineBeats(lines[0] ?? '')).toBe(12)
    expect(lineBeats(lines[1] ?? '')).toBe(6)
  })

  it('always breaks when switching between played and sung bars', () => {
    const out = importedSongToChordPro(
      song({
        bars: [
          bar({ chords: [{ at: 0, name: 'G' }] }),
          bar({ chords: [{ at: 0, name: 'C' }], syllables: [{ at: 0, text: 'hey' }] }),
          bar({ chords: [{ at: 0, name: 'D' }] }),
        ],
      }),
    )
    const lines = out.split('\n').filter((l) => l.trim() && !l.trim().startsWith('{'))
    expect(lines).toHaveLength(3)
    expect(isPlayedLine(lines[0] ?? '')).toBe(true)
    expect(isPlayedLine(lines[1] ?? '')).toBe(false)
    expect(isPlayedLine(lines[2] ?? '')).toBe(true)
  })

  it('rounds a chord on a half beat to an exact bar', () => {
    const out = importedSongToChordPro(
      song({
        bars: [bar({ chords: [{ at: 0, name: 'G' }, { at: 1.5, name: 'D' }] })],
      }),
    )
    const line = out.split('\n').find((l) => l.includes('[G]'))
    expect(line).toBe('[G]x/ [D]//')
    expect(lineBeats(line ?? '')).toBe(4)
  })

  it('carries the chord across a section boundary', () => {
    const out = importedSongToChordPro(
      song({
        bars: [bar({ chords: [{ at: 0, name: 'G' }] }), bar({ marker: 'Chorus' })],
      }),
    )
    const lines = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('x///')
    expect(lineBeats(lines[1] ?? '')).toBe(4)
  })

  it('joins a hyphenated word across a barline without space', () => {
    const out = importedSongToChordPro(
      song({
        bars: [
          bar({ syllables: [{ at: 0, text: 'Hel-' }] }),
          bar({ syllables: [{ at: 0, text: 'lo' }] }),
        ],
      }),
    )
    const line = out.split('\n').find((l) => l.includes('Hel'))
    expect(line).toBe('Hello')
  })
})
