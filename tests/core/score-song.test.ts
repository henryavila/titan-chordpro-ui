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

  it('crowded 4/4 bar keeps exactly the bar clock and only input chords', () => {
    // Five chords for four marks: no donor left for the last zero-length
    // segment, so the old steal-always code stretched the clock to five.
    const names = ['G', 'C', 'D', 'Em', 'Am']
    const positions = [0, 0.1, 0.2, 0.3, 0.4]
    const out = importedSongToChordPro(
      song({
        bars: [bar({ chords: positions.map((at, i) => ({ at, name: names[i] as string })) })],
      }),
    )
    const line = out.split('\n').find((l) => l.trim() && isPlayedLine(l))
    expect(line).toBeDefined()
    expect(lineBeats(line ?? '')).toBe(beatsPerBar('4/4') * marksPerBeat('4/4'))
    const printed = ((line ?? '').match(/\[([^\]]+)\]/g) ?? []).map((s) => s.slice(1, -1))
    expect(printed.length).toBeGreaterThan(0)
    expect(printed.length).toBeLessThanOrEqual(4)
    for (const name of printed) {
      expect(names).toContain(name)
    }
  })

  it('kept chord carries across lines after a crowded bar drops its last chord', () => {
    // Bar 1 crowds five chords into four marks with the last one at 3.9:
    // it rounds to zero with no donor, so it is dropped and the carry is
    // the fourth chord (C3), not the dropped fifth (C4). Five bars make two
    // lines; the second line re-names the carried chord (MARCAS-X quirk 1).
    const first = bar({
      chords: [
        { at: 0, name: 'G' },
        { at: 1, name: 'C1' },
        { at: 2, name: 'C2' },
        { at: 3, name: 'C3' },
        { at: 3.9, name: 'C4' },
      ],
    })
    const out = importedSongToChordPro(song({ bars: [first, bar(), bar(), bar(), bar()] }))
    const lines = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
    expect(lines).toHaveLength(2)
    // First line holds four bars, the second the remaining one.
    expect(lineBeats(lines[0]!)).toBe(4 * beatsPerBar('4/4') * marksPerBeat('4/4'))
    expect(lineBeats(lines[1]!)).toBe(beatsPerBar('4/4') * marksPerBeat('4/4'))
    // Second line re-names the kept chord.
    expect(lines[1]).toMatch(/^\[C3\]x\/\/\//)
    expect(lines[1]).not.toContain('[C4]')
  })

  it('crowded 2/4 bar drops the chord without its own mark', () => {
    const names = ['G', 'C', 'D']
    const positions = [0, 0.5, 1]
    const out = importedSongToChordPro(
      song({
        bars: [bar({ meter: '2/4', chords: positions.map((at, i) => ({ at, name: names[i] as string })) })],
      }),
    )
    const line = out.split('\n').find((l) => l.trim() && isPlayedLine(l))
    expect(line).toBeDefined()
    expect(lineBeats(line ?? '')).toBe(beatsPerBar('2/4') * marksPerBeat('2/4'))
    for (const printed of (line ?? '').match(/\[([^\]]+)\]/g) ?? []) {
      const name = printed.slice(1, -1)
      expect(names).toContain(name)
    }
  })

  it.each(['2/4', '3/4', '4/4', '6/8', '12/8'] as const)(
    'crowded positions never stretch the clock in %s',
    (meter) => {
      const bpb = beatsPerBar(meter)
      const expected = bpb * marksPerBeat(meter)
      const sets: number[][] = [
        [0],
        [0, 1],
        [0, 0.5, 1],
        [0, 0.1, 0.2, 0.3],
        [0, 0.33, 0.66],
        [0, 1.5],
        [0, 0.5, 1, 1.5],
      ]
      for (const positions of sets) {
        const inside = positions.filter((at) => at < bpb - 1e-6)
        if (!inside.length) continue
        const chords = inside.map((at, i) => ({ at, name: `C${i}` }))
        const out = importedSongToChordPro(song({ bars: [bar({ meter, chords })] }))
        const lines = out.split('\n').filter((l) => l.trim() && isPlayedLine(l))
        expect(lines.length).toBeGreaterThan(0)
        for (const line of lines) {
          // One bar per line here, so the sum of bar beats is the bar itself.
          expect(lineBeats(line)).toBe(expected)
          for (const printed of line.match(/\[([^\]]+)\]/g) ?? []) {
            expect(chords.map((c) => c.name)).toContain(printed.slice(1, -1))
          }
        }
      }
    },
  )
})
