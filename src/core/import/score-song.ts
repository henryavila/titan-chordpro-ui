import { beatsPerBar, marksPerBeat } from '../timeline'

/**
 * A Guitar Pro / MusicXML file read as a draft chart. The shape is neutral:
 * no alphaTab, no Vue — the file side lives in `src/vue/edit/score-to-song`,
 * which fills this in from the alphaTab public model.
 */
export type ImportedChord = {
  /** Position in click beats from the bar start. */
  at: number
  name: string
}

export type ImportedSyllable = {
  /** Position in click beats from the bar start. */
  at: number
  text: string
}

export type ImportedBar = {
  /** Meter as written, e.g. `"4/4"`. */
  meter: string
  /** Section marker when the master bar opens one. */
  marker?: string
  chords: ImportedChord[]
  syllables: ImportedSyllable[]
}

export type ImportedSong = {
  title?: string
  artist?: string
  album?: string
  words?: string
  music?: string
  /** Initial BPM. */
  tempo: number
  /** Capo fret, 0 = none. */
  capo: number
  bars: ImportedBar[]
}

const EPS = 1e-6

/** A syllable that is only a hyphen run is a Guitar Pro hold marker, not a word. */
const HYPHEN_ONLY = /^[-‐‑‒–—―]+$/

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function validChords(bar: ImportedBar): Array<{ at: number; name: string }> {
  return bar.chords
    .filter((c) => c && textOf(c.name) && Number.isFinite(c.at) && c.at >= 0)
    .map((c) => ({ at: Math.max(0, c.at), name: textOf(c.name) }))
    .sort((a, b) => a.at - b.at)
}

function sungSyllables(bar: ImportedBar): Array<{ at: number; text: string }> {
  return bar.syllables
    .filter(
      (s) =>
        s && Number.isFinite(s.at) && (s.at as number) >= 0 && textOf(s.text) && !HYPHEN_ONLY.test(textOf(s.text)),
    )
    .map((s) => ({ at: Math.max(0, s.at), text: textOf(s.text) }))
    .sort((a, b) => a.at - b.at)
}

function lastChordName(bar: ImportedBar): string | null {
  const chords = validChords(bar)
  return chords.length ? (chords[chords.length - 1]?.name ?? null) : null
}

type PlayedOut = {
  /** Null when the bar carries no clock at all (no chord, nothing to continue). */
  text: string | null
  current: string | null
}

/**
 * One bar with no syllables, written with the exact marks of MARCAS-X. Every
 * chord segment is the chord then its marks; the segment at the bar start
 * opens with `x`, later ones use `/` only. A bar with no chord at its start
 * continues the previous chord as bare marks. Segments that miss a whole mark
 * round to the nearest one, never to zero for a chord that exists.
 */
function playedBarText(bar: ImportedBar, meter: string, current: string | null): PlayedOut {
  const bpb = beatsPerBar(meter)
  const mpb = marksPerBeat(meter)
  const chords = validChords(bar).filter((c) => c.at < bpb - EPS)
  const seen: Array<{ at: number; name: string }> = []
  for (const c of chords) {
    if (!seen.length || Math.abs(c.at - (seen[seen.length - 1]?.at ?? 0)) > EPS) seen.push(c)
  }
  // A leading gap with no chord to continue merges into the first chord: the
  // draft names it at the bar start instead of opening with bare marks that
  // would undercount the line (MARCAS-X quirk 1).
  const atZero = seen.find((c) => c.at <= EPS) ?? null
  const rest = seen.filter((c) => c.at > EPS)
  let leading: { name: string } | null = atZero
  let inner = rest
  if (!atZero && !current && rest.length) {
    leading = rest[0] ?? null
    inner = rest.slice(1)
  }
  const startChord = leading?.name ?? null
  if (!startChord && !inner.length && !current) return { text: null, current }
  // The clock wins over the chord: the bar always carries exactly
  // `bpb * mpb` marks. A chord that rounds to zero steals one mark from the
  // longest segment; when no segment can donate, the crowded chord is left
  // out of the bar (the previous chord keeps the mark), never given an
  // extra mark that would stretch the auto-scroll clock.
  let workInner = [...inner]
  let edges: number[] = [0, bpb]
  let snapped: number[] = [0, 0]
  let chordFor: Array<string | null> = [startChord]
  let segMarks: number[] = [0]
  for (;;) {
    edges = [0, ...workInner.map((c) => c.at), bpb]
    // Cumulative rounding keeps the bar exact: each edge snaps to the nearest
    // mark and a segment is the difference, so independent `Math.round(len)`
    // calls can no longer add a phantom mark on half beats.
    snapped = edges.map((e) => Math.round(e * mpb))
    for (let i = 1; i < snapped.length; i++) {
      const prev = snapped[i - 1] ?? 0
      const cur = snapped[i] ?? 0
      if (cur < prev) snapped[i] = prev
    }
    chordFor = edges.slice(0, -1).map((_, i) => (i === 0 ? startChord : (workInner[i - 1]?.name ?? startChord)))
    segMarks = snapped.slice(1).map((s, i) => (s ?? 0) - (snapped[i] ?? 0))
    // A chord that exists never rounds to zero: steal the mark from the
    // longest segment so the bar total stays exact.
    let removed = false
    for (let i = 0; i < segMarks.length; i++) {
      if (chordFor[i] && (segMarks[i] ?? 0) <= 0 && edges[i + 1] !== undefined && (edges[i + 1] ?? 0) - (edges[i] ?? 0) > EPS) {
        let donor = -1
        for (let j = 0; j < segMarks.length; j++) {
          if (j !== i && (segMarks[j] ?? 0) > 1 && (donor === -1 || (segMarks[j] ?? 0) > (segMarks[donor] ?? 0))) donor = j
        }
        if (donor !== -1) {
          segMarks[donor] = (segMarks[donor] ?? 0) - 1
          segMarks[i] = 1
        } else if (i === 0) {
          // The crowded chord is the first inner edge; the start chord keeps it.
          if (!workInner.length) break
          workInner.splice(0, 1)
          removed = true
          break
        } else {
          // Drop the chord that opens this zero-length segment; the previous
          // chord keeps the mark.
          workInner.splice(i - 1, 1)
          removed = true
          break
        }
      }
    }
    if (!removed) break
  }
  const parts: string[] = []
  for (let i = 0; i < edges.length - 1; i++) {
    const start = edges[i] ?? 0
    const end = edges[i + 1] ?? bpb
    const len = end - start
    if (len <= EPS) continue
    const chord = chordFor[i] ?? null
    const marks = segMarks[i] ?? 0
    if (marks <= 0) continue
    if (chord) {
      parts.push(i === 0 ? `[${chord}]x${'/'.repeat(marks - 1)}` : `[${chord}]${'/'.repeat(marks)}`)
    } else {
      parts.push(i === 0 ? `x${'/'.repeat(marks - 1)}` : '/'.repeat(marks))
    }
  }
  if (!parts.length) return { text: null, current }
  const keptLast = workInner.length ? (workInner[workInner.length - 1]?.name ?? startChord) : startChord
  return { text: parts.join(' '), current: keptLast ?? current }
}

/**
 * One bar with syllables: syllables joined into words (a trailing `-` joins
 * the next without space, standalone hyphens are dropped), each chord right
 * before the syllable at or after its position, a chord past the last
 * syllable at the end of the bar text. Never any `x///`.
 */
function sungBarText(bar: ImportedBar, syllables: Array<{ at: number; text: string }>): string {
  const prefixes: string[][] = syllables.map(() => [])
  const trailing: string[] = []
  for (const c of validChords(bar)) {
    const i = syllables.findIndex((s) => s.at + EPS >= c.at)
    if (i === -1) trailing.push(c.name)
    else prefixes[i]?.push(c.name)
  }
  let out = ''
  syllables.forEach((s, i) => {
    let word = s.text
    const joins = word.endsWith('-')
    if (joins) word = word.slice(0, -1)
    const token = `${(prefixes[i] ?? []).map((n) => `[${n}]`).join('')}${word}`
    if (i === 0) out = token
    else out += `${syllables[i - 1]?.text.endsWith('-') ? '' : ' '}${token}`
  })
  if (trailing.length) out += ` ${trailing.map((n) => `[${n}]`).join(' ')}`
  return out
}

/**
 * A Guitar Pro / MusicXML song as a draft ChordPro chart: metadata, one
 * section per file marker, played bars as exact `x///` clock, sung bars as
 * lyric with chords. Line breaks are layout only, never timing.
 */
export function importedSongToChordPro(song: ImportedSong): string {
  const head: string[] = []
  if (textOf(song.title)) head.push(`{title:${textOf(song.title)}}`)
  if (textOf(song.artist)) head.push(`{artist:${textOf(song.artist)}}`)
  if (textOf(song.album)) head.push(`{album:${textOf(song.album)}}`)
  if (Number.isFinite(song.tempo) && (song.tempo as number) > 0) head.push(`{tempo:${Math.round(song.tempo)}}`)
  const firstMeter = textOf(song.bars[0]?.meter) || '4/4'
  head.push(`{time:${firstMeter}}`)
  if (Number.isFinite(song.capo) && (song.capo as number) > 0) head.push(`{capo:${Math.round(song.capo)}}`)

  const sections: Array<{ heading: string | null; bars: ImportedBar[] }> = [{ heading: null, bars: [] }]
  for (const b of song.bars) {
    const marker = textOf(b.marker)
    if (marker) sections.push({ heading: marker, bars: [] })
    sections[sections.length - 1]?.bars.push(b)
  }

  const out = [...head]
  let carried: string | null = null
  for (const sec of sections) {
    const r = sectionLines(sec.bars, carried)
    carried = r.end
    const lines = r.lines
    if (!sec.heading && !lines.length) continue
    // A marker always opens after a blank line.
    out.push('')
    if (sec.heading) out.push(`{c:${sec.heading}}`)
    out.push(...lines)
  }
  return out.join('\n')
}

function sectionLines(bars: ImportedBar[], start: string | null): { lines: string[]; end: string | null } {
  if (!bars.length) return { lines: [], end: start }
  const sectionMeter = textOf(bars[0]?.meter) || '4/4'
  const perLine = beatsPerBar(sectionMeter) > 4 ? 2 : 4
  const lines: string[] = []
  let acc: string[] = []
  let accKind: 'played' | 'sung' | null = null
  let current: string | null = start
  // A trailing `-` on the last syllable joins the next bar's first syllable
  // without space, including across the barline.
  let joinNext = false
  const flush = () => {
    if (acc.length) lines.push(acc.join(' '))
    acc = []
    accKind = null
    joinNext = false
  }
  for (const b of bars) {
    const meter = textOf(b.meter) || '4/4'
    const syllables = sungSyllables(b)
    const kind = syllables.length ? 'sung' : 'played'
    if (accKind && accKind !== kind) flush()
    if (acc.length >= perLine && !(kind === 'sung' && accKind === 'sung' && joinNext)) flush()
    if (kind === 'sung') {
      const text = sungBarText(b, syllables)
      const endsWithHyphen = (syllables[syllables.length - 1]?.text ?? '').endsWith('-')
      if (joinNext && acc.length && accKind === 'sung') acc[acc.length - 1] += text
      else acc.push(text)
      const last = lastChordName(b)
      if (last) current = last
      accKind = 'sung'
      joinNext = endsWithHyphen
    } else {
      const before = current
      const played = playedBarText(b, meter, current)
      current = played.current
      if (played.text == null) continue
      let t = played.text
      // A bare `x///` opening a line undercounts by one (MARCAS-X quirk 1):
      // name the carried chord again so the clock stays exact.
      if (!acc.length && /^[x/]/.test(t) && before) t = `[${before}]${t}`
      acc.push(t)
      accKind = 'played'
      joinNext = false
    }
  }
  flush()
  return { lines, end: current }
}
