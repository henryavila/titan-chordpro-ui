import { marksPerBeat } from '@henryavila/titan-chordpro-ui'
import type { ImportedBar, ImportedSong } from '@henryavila/titan-chordpro-ui'

/**
 * The sliver of the alphaTab public model this conversion reads. Structural
 * on purpose: this file must not import `@coderline/alphatab` (the
 * architecture harness only allows that engine in `src/vue/chart/`), so the
 * real score is passed in and checked by shape.
 */
export type ScoreBeatLike = {
  readonly playbackStart?: number
  readonly chord?: { readonly name?: string } | null
  readonly chordId?: string | null
  readonly lyrics?: readonly string[] | null
}

export type ScoreVoiceLike = {
  readonly beats?: readonly ScoreBeatLike[] | null
}

export type ScoreBarLike = {
  readonly voices?: readonly ScoreVoiceLike[] | null
}

export type ScoreStaffLike = {
  readonly capo?: number
  readonly bars?: readonly ScoreBarLike[] | null
  readonly chords?: {
    get(id: string): { readonly name?: string } | null | undefined
  } | null
}

export type ScoreTrackLike = {
  readonly staves?: readonly ScoreStaffLike[] | null
}

export type ScoreMasterBarLike = {
  readonly timeSignatureNumerator?: number
  readonly timeSignatureDenominator?: number
  readonly section?: { readonly text?: string } | null
}

export type ScoreLike = {
  readonly title?: string
  readonly artist?: string
  readonly album?: string
  readonly words?: string
  readonly music?: string
  readonly tempo?: number
  readonly masterBars?: readonly ScoreMasterBarLike[] | null
  readonly tracks?: readonly ScoreTrackLike[] | null
}

/** MIDI ticks per quarter note, the unit alphaTab counts playback in. */
const QUARTER_TICKS = 960

function textOf(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function meterOf(master: ScoreMasterBarLike | undefined): string {
  const n = master?.timeSignatureNumerator
  const d = master?.timeSignatureDenominator
  return Number.isInteger(n) && Number.isInteger(d) && (n as number) > 0 && (d as number) > 0
    ? `${n}/${d}`
    : '4/4'
}

/** Click beats from the bar start for a playback offset in ticks. */
function beatsAt(playbackStart: number, meter: string): number {
  const den = Number(meter.split('/')[1]) || 4
  const ticksPerMark = (QUARTER_TICKS * 4) / den
  const ticksPerClick = ticksPerMark * marksPerBeat(meter)
  return Math.round((playbackStart / ticksPerClick) * 1000) / 1000
}

function chordNameOf(beat: ScoreBeatLike | undefined, staff: ScoreStaffLike | undefined): string | null {
  const direct = textOf(beat?.chord?.name)
  if (direct) return direct
  const id = beat?.chordId
  if (typeof id === 'string' && id && staff?.chords) {
    const found = staff.chords.get(id)
    const name = textOf(found?.name)
    if (name) return name
  }
  return null
}

function firstLyric(beat: ScoreBeatLike | undefined): string | null {
  const lines = beat?.lyrics
  if (!lines) return null
  for (const line of lines) {
    const text = textOf(line)
    if (text) return text
  }
  return null
}

/**
 * One track of a Guitar Pro / MusicXML score as neutral song data for
 * `importedSongToChordPro`. `trackIndex` is zero-based. Chord names come
 * from the file's chord on the beat (never computed from notes); syllables
 * from `beat.lyrics`; meter and section markers from the master bars.
 */
export function scoreToImportedSong(score: ScoreLike, trackIndex: number): ImportedSong {
  const track = score?.tracks?.[trackIndex]
  if (!track) throw new Error('A faixa escolhida não existe neste arquivo.')
  const staff = track.staves?.[0]
  const capo = staff?.capo && staff.capo > 0 ? Math.round(staff.capo) : 0
  const masterBars = score.masterBars ?? []
  const bars: ImportedBar[] = masterBars.map((master, i) => {
    const meter = meterOf(master)
    const marker = textOf(master?.section?.text) || undefined
    const bar = staff?.bars?.[i]
    const beats = (bar?.voices ?? [])
      .flatMap((voice, vi) => (voice?.beats ?? []).map((beat) => ({ beat, vi })))
      .sort((a, b) => (a.beat.playbackStart ?? 0) - (b.beat.playbackStart ?? 0) || a.vi - b.vi)
    const chords: ImportedBar['chords'] = []
    const syllables: ImportedBar['syllables'] = []
    for (const { beat } of beats) {
      const name = chordNameOf(beat, staff)
      if (name) {
        const at = beatsAt(beat.playbackStart ?? 0, meter)
        if (!chords.some((c) => Math.abs(c.at - at) < 1e-6 && c.name === name)) chords.push({ at, name })
      }
      const lyric = firstLyric(beat)
      if (lyric) {
        const at = beatsAt(beat.playbackStart ?? 0, meter)
        if (!syllables.some((s) => Math.abs(s.at - at) < 1e-6 && s.text === lyric)) {
          syllables.push({ at, text: lyric })
        }
      }
    }
    return { meter, ...(marker ? { marker } : {}), chords, syllables }
  })
  const tempo = score.tempo
  return {
    ...(textOf(score.title) ? { title: textOf(score.title) } : {}),
    ...(textOf(score.artist) ? { artist: textOf(score.artist) } : {}),
    ...(textOf(score.album) ? { album: textOf(score.album) } : {}),
    ...(textOf(score.words) ? { words: textOf(score.words) } : {}),
    ...(textOf(score.music) ? { music: textOf(score.music) } : {}),
    tempo: typeof tempo === 'number' && Number.isFinite(tempo) && tempo > 0 ? Math.round(tempo) : 0,
    capo,
    bars,
  }
}

function trackHasLyrics(track: ScoreTrackLike | undefined): boolean {
  return (track?.staves ?? []).some((staff) =>
    (staff?.bars ?? []).some((bar) =>
      (bar?.voices ?? []).some((voice) => (voice?.beats ?? []).some((beat) => firstLyric(beat) != null)),
    ),
  )
}

function trackHasChords(track: ScoreTrackLike | undefined): boolean {
  return (track?.staves ?? []).some((staff) =>
    (staff?.bars ?? []).some((bar) =>
      (bar?.voices ?? []).some((voice) => (voice?.beats ?? []).some((beat) => chordNameOf(beat, staff) != null)),
    ),
  )
}

/**
 * Which track to draft from: the first with beat lyrics, else the first with
 * chord names, else track 0. Zero-based, like `scoreToImportedSong` expects.
 */
export function pickLyricsTrack(score: ScoreLike): number {
  const tracks = score?.tracks ?? []
  for (let i = 0; i < tracks.length; i++) {
    if (trackHasLyrics(tracks[i])) return i
  }
  for (let i = 0; i < tracks.length; i++) {
    if (trackHasChords(tracks[i])) return i
  }
  return 0
}
