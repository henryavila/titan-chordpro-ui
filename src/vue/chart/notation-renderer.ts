/** Titan's excerpt compositor. The importer/engraver provides musical geometry;
 * Titan owns the systems, colors and layout, without mounting a document viewer. */
import type { model } from '@coderline/alphatab'
import type { ScoreReference, TabRhythm } from '@henryavila/titan-chordpro-ui'
import type { NoteNameFormat } from '../public'
import bravuraUrl from '@coderline/alphatab/font/Bravura.woff2?url'
import { excerptTrack, hasTab, isolateExcerpt } from './notation-loader'
import { beatKeyOf } from './score-beat-map'

export type NotationPalette = { ink: string; secondary: string; line: string; accent: string }
export type NoteName = { x: number; text: string; row: number }
export type ScoreBarGeometry = { index: number; x: number; w: number }
export type ScoreMarker = { x: number; text: string }
export type ScoreBeatGeometry = { key: string; bar: number; x: number }
export type NotationSystem = { content: string | HTMLCanvasElement; width: number; height: number; first: number; last: number; noteNames: NoteName[]; bars: ScoreBarGeometry[]; markers: ScoreMarker[]; beats: ScoreBeatGeometry[]; seconds?: number; plays?: number }
export const PAPER_PALETTE: NotationPalette = { ink: '#13161d', secondary: '#434957', line: '#737b88', accent: '#17713c' }
let font: Promise<void> | undefined
function loadFont(): Promise<void> {
  return font ??= new FontFace('TitanNotation', `url(${JSON.stringify(bravuraUrl)})`).load().then(face => {
    document.fonts.add(face)
  }).catch(error => { font = undefined; throw error })
}

export async function drawNotation(score: model.Score, reference: ScoreReference, options: {
  mode: 'tab' | 'score'; rhythm?: TabRhythm; width: number; scale: number; palette: NotationPalette; engine?: 'svg' | 'html5'; noteNames?: boolean; noteNameFormat?: NoteNameFormat
  /** Chart transposition in semitones. The staff follows; TAB ignores it. */
  transpose?: number
  /** Spelling of the transposed key at the tritone (6 sharps or 6 flats). */
  flats?: boolean
  /** Screen-only display switches. The PDF keeps the TAB/Partitura choice. */
  combined?: boolean
  songBook?: boolean
  slash?: boolean
  chordDiagrams?: boolean
  /** Extra 1-based track indexes drawn with the reference track, in file order. */
  extraTracks?: number[]
  /** One system scrolling sideways inside the card (screen only). */
  singleLine?: boolean
  /** Bars per line as saved in the file (screen only). */
  fileBreak?: boolean
}): Promise<NotationSystem[]> {
  await loadFont()
  const alpha = await import('@coderline/alphatab')
  // Rendering owns its model: repeated previews and other copies must retain
  // the complete imported music, including links crossing this excerpt's edge.
  score = isolateExcerpt(alpha.model.JsonConverter.jsObjectToScore(alpha.model.JsonConverter.scoreToJsObject(score)), reference.start, reference.end)
  // Keep every bar numbered.
  score.stylesheet.barNumberDisplay = alpha.model.BarNumberDisplay.AllBars
  const track = excerptTrack(score, reference.track, reference.start, reference.end)
  if (options.mode === 'tab' && !hasTab(track)) throw new Error('Um dos solos não contém posições nas cordas. Escolha Partitura ou Nenhum.')
  const extraIndexes = [...new Set(options.extraTracks ?? [])]
    .map(n => n - 1)
    .filter(i => Number.isInteger(i) && i >= 0 && i < score.tracks.length && i !== reference.track - 1)
  const drawnIndexes = [...new Set([reference.track - 1, ...extraIndexes])].sort((a, b) => a - b)
  const drawn = drawnIndexes.map(i => score.tracks[i]!)
  // TAB keeps the frets of the file: only the staff moves, never the TAB.
  // With "TAB e Partitura juntas" nothing moves: staff and TAB stay in the file's key.
  // Extra tracks drawn with TAB never move either; standard-notation-only
  // extras follow the same rule as the reference view.
  const settings = new alpha.Settings()
  const semis = options.combined === true ? 0 : options.mode === 'score' ? (options.transpose ?? 0) : 0
  if (semis !== 0) {
    const transposeIndexes = [reference.track - 1]
    for (const i of extraIndexes) if (!hasTab(score.tracks[i]!)) transposeIndexes.push(i)
    applyChartTransposition(settings, score, transposeIndexes, semis, options.flats === true)
  }
  for (const each of drawn) for (const staff of each.staves) {
    staff.showStandardNotation = options.mode === 'score' || options.combined === true
    staff.showTablature = (options.mode === 'tab' || options.combined === true) && staff.isStringed
    staff.showSlash = options.slash === true
    staff.showNumbered = false
  }
  const engine = options.engine ?? 'svg'
  settings.core.engine = engine
  settings.core.useWorkers = false
  settings.core.enableLazyLoading = false
  settings.core.includeNoteBounds = options.noteNames === true
  // Uma linha só is one sideways-scrolling system; Quebra do arquivo keeps the
  // file's bars per line. They exclude each other; the menu turns one off
  // when the other goes on.
  const excerptEnd = reference.end ?? score.masterBars.length
  if (options.fileBreak === true) {
    // UseModelLayout restarts at startBar and, with extra tracks, reads the
    // score-level layout. Slice the reference track's stored breaks from bar 1
    // so the excerpt keeps the file's position; with extras the same slice
    // goes to the score level, which is what multi-track rendering reads.
    const refTrack = score.tracks[reference.track - 1]
    if (refTrack) {
      const sliced = excerptSystemsLayout([...refTrack.systemsLayout], refTrack.defaultSystemsLayout, reference.start, excerptEnd)
      if (sliced.length > 0) {
        const last = sliced[sliced.length - 1]!
        if (drawnIndexes.length > 1) {
          score.systemsLayout = sliced
          score.defaultSystemsLayout = last
        } else {
          refTrack.systemsLayout = sliced
          refTrack.defaultSystemsLayout = last
        }
      }
    }
  }
  settings.display.layoutMode = options.singleLine === true ? alpha.LayoutMode.Horizontal
    : options.fileBreak === true ? alpha.LayoutMode.Parchment : alpha.LayoutMode.Page
  settings.display.systemsLayoutMode = options.fileBreak === true
    ? alpha.SystemsLayoutMode.UseModelLayout : alpha.SystemsLayoutMode.Automatic
  settings.display.scale = options.scale
  settings.display.startBar = reference.start
  settings.display.barCount = reference.end === undefined ? -1 : reference.end - reference.start + 1
  settings.display.padding = [8, 8, 8, 8]
  settings.display.staveProfile = alpha.StaveProfile.Default
  const rhythm = options.rhythm ?? reference.rhythm ?? 'extended'
  settings.notation.rhythmMode = rhythm === 'none' ? alpha.TabRhythmMode.Hidden : alpha.TabRhythmMode.ShowWithBars
  settings.notation.notationMode = options.songBook === true ? alpha.NotationMode.SongBook : alpha.NotationMode.GuitarPro
  if (options.songBook === true) {
    // Bends, let ring and whammy reshape while the model finishes. The
    // importer finished this copy in GuitarPro, so finish the private
    // rendering copy again. This mirrors AlphaTabApi's own SongBook path.
    settings.setSongBookModeSettings()
    score.finish(settings)
  }
  const resources = settings.display.resources
  // The low-level canvas uses the same font-family field as alphaTab's browser facade.
  Object.assign(resources, { smuflFontFamilyName: 'TitanNotation' })
  const color = (value: string) => alpha.model.Color.fromJson(value) ?? new alpha.model.Color(19, 22, 29)
  resources.mainGlyphColor = color(options.palette.ink)
  resources.secondaryGlyphColor = color(options.palette.secondary)
  resources.staffLineColor = color(options.palette.line)
  resources.barSeparatorColor = color(options.palette.line)
  resources.barNumberColor = color(options.palette.accent)
  resources.scoreInfoColor = color(options.palette.ink)
  // Remove document furniture, retain musical articulations and written timing.
  for (const element of [alpha.NotationElement.ScoreTitle, alpha.NotationElement.ScoreSubTitle,
    alpha.NotationElement.ScoreArtist, alpha.NotationElement.ScoreAlbum, alpha.NotationElement.ScoreWords,
    alpha.NotationElement.ScoreMusic, alpha.NotationElement.ScoreWordsAndMusic, alpha.NotationElement.ScoreCopyright,
    alpha.NotationElement.GuitarTuning, alpha.NotationElement.TrackNames, alpha.NotationElement.ChordDiagrams,
    alpha.NotationElement.EffectChordNames, alpha.NotationElement.EffectLyrics, alpha.NotationElement.EffectText,
    alpha.NotationElement.EffectMarker]) settings.notation.elements.set(element, false)
  if (options.chordDiagrams === true) settings.notation.elements.set(alpha.NotationElement.ChordDiagrams, true)
  // Chord shapes stored in the file draw above the staff, one per system, on
  // the chord-names band. Only files carrying diagrams open that band, so a
  // chord name without a shape never becomes a missing drawing.
  const fileDiagrams = options.chordDiagrams === true && drawn.some(each => each.staves.some(staff =>
    [...(staff.chords?.values() ?? [])].some(chord => chord.showDiagram)))
  score.stylesheet.globalDisplayChordDiagramsInScore = fileDiagrams
  if (fileDiagrams) settings.notation.elements.set(alpha.NotationElement.EffectChordNames, true)
  const renderer = new alpha.rendering.ScoreRenderer(settings)
  if ((options.mode === 'tab' || options.combined === true) && rhythm !== 'none') for (const each of drawn) useTabRhythm(renderer, each, rhythm, alpha.model.Duration.Half)
  renderer.width = Math.max(240, options.width)
  const systems: NotationSystem[] = []
  let failure: Error | undefined
  renderer.error.on(error => { failure = error })
  renderer.partialRenderFinished.on(part => {
    // Title/tuning/credits are independent document chunks, never excerpt music.
    if (part.firstMasterBarIndex < 0 || part.lastMasterBarIndex < reference.start - 1) return
    if (typeof part.renderResult !== 'string' && !(part.renderResult instanceof HTMLCanvasElement)) return
    const content = typeof part.renderResult === 'string'
      ? part.renderResult.replaceAll('class="at"', `class="at" style="font: ${resources.engravingSettings.musicFontSize}px TitanNotation"`)
      : part.renderResult
    systems.push({ content, width: part.width, height: part.height,
      first: part.firstMasterBarIndex + 1, last: part.lastMasterBarIndex + 1, noteNames: [], bars: [], markers: [], beats: [] })
  })
  try {
    renderer.renderScore(score, drawnIndexes)
    if (failure) throw failure
    if (!systems.length) throw new Error('O trecho não contém notas para desenhar.')
    for (const system of systems) {
      const geometry = barsInSystem(renderer, system, score, reference.start)
      system.bars = geometry.bars
      system.markers = geometry.markers
      system.beats = beatsInSystem(renderer, system, score, reference.track - 1, reference.start)
    }
    if (options.noteNames) for (const system of systems) system.noteNames = namesInSystem(renderer, system, score, reference.track - 1, reference.start, options.mode, options.noteNameFormat ?? 'letter', semis)
    return systems
  } finally { renderer.destroy() }
}

const SHARP_NAMES = ['Dó', 'Dó♯', 'Ré', 'Ré♯', 'Mi', 'Fá', 'Fá♯', 'Sol', 'Sol♯', 'Lá', 'Lá♯', 'Si']
const FLAT_NAMES = ['Dó', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Sol♭', 'Sol', 'Lá♭', 'Lá', 'Si♭', 'Si']
const SHARP_LETTERS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLAT_LETTERS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

/**
 * Move a key signature by semitones along the circle of fifths (a fifth is
 * +7 semitones). Enharmonics collapse to the spelling with fewer accidentals;
 * a tritone lands on 6 sharps unless `flats` asks for 6 flats.
 */
export function transposeKeySignature(key: number, semis: number, flats: boolean): number {
  if (semis === 0) return key
  const fifth = (((key + 7 * semis) % 12) + 12) % 12
  if (fifth < 6) return fifth
  if (fifth > 6) return fifth - 12
  return flats ? -6 : 6
}

/**
 * Slice a track's stored bars-per-system from bar 1 so an excerpt starting
 * mid-file keeps the file's system boundaries. `layout` is the track's
 * `systemsLayout`, `def` its `defaultSystemsLayout`, `start`/`end` the excerpt
 * in 1-based bars. Single-track rendering reads the track level and
 * multi-track rendering reads the score level; both receive this slice.
 */
export function excerptSystemsLayout(layout: number[], def: number, start: number, end: number): number[] {
  const fallback = Number.isFinite(def) && def > 0 ? Math.floor(def as number) : 3
  const sizes: number[] = []
  let bar = 1
  let i = 0
  while (bar <= end) {
    const raw = i < layout.length ? layout[i]! : fallback
    const size = Math.floor(raw)
    if (!Number.isFinite(size) || size <= 0) break
    const sysEnd = bar + size - 1
    if (sysEnd >= start) {
      const first = Math.max(bar, start)
      const last = Math.min(sysEnd, end)
      if (last >= first) sizes.push(last - first + 1)
    }
    bar += size
    i += 1
    if (bar > 10000) break
  }
  return sizes
}

/**
 * Transpose the rendered tracks of a private rendering copy by semitones.
 * The public per-track setting documents the shift, but ScoreRenderer never
 * runs applyPitchOffsets itself, so mirror its assignment (`transpositionPitch`)
 * on the copy: the staff (and `realValue`, hence the note names) moves while
 * the TAB fret numbers stay untouched. alphaTab does not move the key
 * signature with the pitch, so shift the transposed tracks along the
 * circle of fifths; the key signature type (major/minor) is preserved.
 * Tracks that stay (extras with TAB, and everything when combined) keep the
 * file's key signature.
 */
export function applyChartTransposition(
  settings: import('@coderline/alphatab').Settings,
  score: model.Score, trackIndexes: number[], semis: number, flats: boolean,
): void {
  const pitches = new Array(score.tracks.length).fill(0)
  for (const index of trackIndexes) pitches[index] = semis
  settings.notation.transpositionPitches = pitches
  for (const index of trackIndexes) {
    const track = score.tracks[index]
    if (track) for (const staff of track.staves) staff.transpositionPitch = -semis
  }
  for (const index of trackIndexes) {
    const track = score.tracks[index]
    if (!track) continue
    for (const staff of track.staves) for (const bar of staff.bars)
      bar.keySignature = transposeKeySignature(Number(bar.keySignature), semis, flats) as model.KeySignature
  }
}

function pitchName(value: number, flats: boolean, format: NoteNameFormat): string {
  const pitch = ((Math.round(value) % 12) + 12) % 12
  return (format === 'solfege' ? (flats ? FLAT_NAMES : SHARP_NAMES) : (flats ? FLAT_LETTERS : SHARP_LETTERS))[pitch]!
}

/** Master-bar cells of one drawn system, in the same coordinates as the note names. */
function barsInSystem(renderer: import('@coderline/alphatab').rendering.ScoreRenderer, system: NotationSystem, score: model.Score, start: number): { bars: ScoreBarGeometry[]; markers: ScoreMarker[] } {
  const empty = { bars: [] as ScoreBarGeometry[], markers: [] as ScoreMarker[] }
  const lookup = renderer.boundsLookup
  if (!lookup) return empty
  const staffSystem = lookup.staffSystems.find(bounds => bounds.bars.some(bar => bar.index === system.first - 1))
  if (!staffSystem) return empty
  const bars: ScoreBarGeometry[] = []
  const markers: ScoreMarker[] = []
  const low = Math.max(start - 1, system.first - 1)
  for (const master of staffSystem.bars) {
    if (master.index < low || master.index >= system.last) continue
    // Each partial SVG keeps the page origin: the system is painted with its
    // page offset intact, so a lookup x is already the overlay x. Subtracting
    // the system's own x shifts every bar left by the page padding.
    const x = Math.max(0, Math.min(master.realBounds.x, system.width))
    const w = Math.max(0, Math.min(master.realBounds.w, system.width - x))
    bars.push({ index: master.index + 1, x, w })
    const text = score.masterBars[master.index]?.section?.text?.trim()
    if (text) markers.push({ x, text })
  }
  return { bars, markers }
}

/**
 * One cursor/tap entry per beat of the reference track in a drawn system.
 * Overlay and drawing share the page origin (like the bar band), so the
 * beat's `onNotesX` is already the overlay x — no system-origin shift.
 */
function beatsInSystem(renderer: import('@coderline/alphatab').rendering.ScoreRenderer, system: NotationSystem, score: model.Score, trackIndex: number, start: number): ScoreBeatGeometry[] {
  const lookup = renderer.boundsLookup
  if (!lookup) return []
  const staffSystem = lookup.staffSystems.find(bounds => bounds.bars.some(bar => bar.index === system.first - 1))
  if (!staffSystem) return []
  const refTrack = score.tracks[trackIndex]
  const beats: ScoreBeatGeometry[] = []
  const low = Math.max(start - 1, system.first - 1)
  for (const master of staffSystem.bars) {
    if (master.index < low || master.index >= system.last) continue
    for (const bar of master.bars) {
      if (refTrack && bar.bar?.staff?.track !== refTrack) continue
      for (const beat of bar.beats) {
        if (!beat.beat) continue
        const x = Math.max(0, Math.min(beat.onNotesX, system.width))
        beats.push({ key: beatKeyOf(beat.beat), bar: master.index + 1, x })
      }
    }
  }
  beats.sort((a, b) => a.x - b.x)
  return beats
}

/** The lookup uses document coordinates; each partial render is one staff system. */
function namesInSystem(renderer: import('@coderline/alphatab').rendering.ScoreRenderer, system: NotationSystem, score: model.Score, referenceTrack: number, start: number, mode: 'tab' | 'score', format: NoteNameFormat, transpose: number): NoteName[] {
  const lookup = renderer.boundsLookup
  if (!lookup) return []
  const staffSystem = lookup.staffSystems.find(bounds => bounds.bars.some(bar => bar.index === system.first - 1))
  if (!staffSystem) return []
  const refTrack = score.tracks[referenceTrack]
  const labels: NoteName[] = []
  const seen = new Set<string>()
  for (const master of staffSystem.bars) {
    if (master.index < Math.max(start - 1, system.first - 1) || master.index >= system.last) continue
    // With extra tracks drawn, note names label only the reference track.
    for (const bar of master.bars) for (const beat of bar.beats) {
      if (refTrack && bar.bar?.staff?.track !== refTrack) continue
      const notes = beat.beat.notes.filter(note => !note.isPercussion && Number.isFinite(note.realValue))
      if (!notes.length) continue
      // The transposed key signature lives on the rendering copy; the pitch
      // shift arrives here because score note names read concert pitch.
      const flats = Number(bar.bar.keySignature) < 0
      const names = notes.map(note => pitchName(note.calculateRealValue(mode === 'tab', true) + (mode === 'score' ? transpose : 0), flats, format))
      const x = beat.onNotesX - staffSystem.realBounds.x
      const key = `${Math.round(x)}:${names.join('/')}`
      if (seen.has(key)) continue
      seen.add(key)
      labels.push({ x, text: names.join(' · '), row: 0 })
    }
  }
  labels.sort((a, b) => a.x - b.x)
  const ctx = document.createElement('canvas').getContext('2d')
  if (ctx) ctx.font = '600 11px sans-serif'
  const rowEnds: number[] = []
  for (const label of labels) {
    const halfWidth = (ctx?.measureText(label.text).width ?? label.text.length * 7) / 2
    label.x = Math.max(halfWidth, Math.min(system.width - halfWidth, label.x))
    const left = label.x - halfWidth
    let row = rowEnds.findIndex(end => left >= end + 4)
    if (row < 0) { row = rowEnds.length; rowEnds.push(0) }
    label.row = row
    rowEnds[row] = label.x + halfWidth
  }
  return labels
}

/** alphaTab 1.8 has neither a short-stem setting nor distinct half-note stems. Keep this internal geometry seam local
 * to this renderer (no prototype/global changes), before each system is painted.
 * Both SVG and PDF canvas use the same stem geometry. */
function useTabRhythm(renderer: import('@coderline/alphatab').rendering.ScoreRenderer, track: model.Track, rhythm: 'base' | 'extended', half: model.Duration) {
  type TabBar = {
    drawnLineCount: number
    lineSpacing: number
    getLineY(line: number): number
    smuflMetrics: { stemThickness: number }
    paintBeamingStem(beat: model.Beat, cy: number, x: number, top: number, bottom: number,
      canvas: { fillRect(x: number, y: number, width: number, height: number): void }): void
  }
  const patched = new WeakSet<TabBar>()
  renderer.partialLayoutFinished.on(part => {
    if (part.firstMasterBarIndex < 0) return
    const layout = (renderer as unknown as { layout?: { getRendererForBar(key: string, bar: model.Bar): TabBar | null } }).layout
    if (!layout?.getRendererForBar) throw new Error('Esta versão do renderizador não suporta o ritmo da TAB.')
    for (const staff of track.staves) for (const bar of staff.bars.slice(part.firstMasterBarIndex, part.lastMasterBarIndex + 1)) {
      const tab = layout.getRendererForBar('tab', bar)
      if (!tab || patched.has(tab)) continue
      patched.add(tab)
      const originalStem = tab.paintBeamingStem
      tab.paintBeamingStem = function (beat, cy, x, top, bottom, canvas) {
        // Titan's Guitar Pro profile: one short half-note stem, exactly 50%
        // of the quarter-note base stem. Extension never lengthens half notes.
        // See docs/NOTACAO-VISUAL.md; flags/beams/dots stay with the engraver.
        if (rhythm === 'extended' && beat.duration !== half) {
          originalStem.call(this, beat, cy, x, top, bottom, canvas)
          return
        }
        const end = Math.max(top, bottom)
        const baseStart = Math.max(Math.min(top, bottom), cy + this.getLineY(this.drawnLineCount - 1) + this.lineSpacing / 2)
        const baseHeight = Math.max(0, end - baseStart)
        const height = beat.duration === half ? baseHeight / 2 : baseHeight
        if (height > 0) canvas.fillRect(x, end - height, this.smuflMetrics.stemThickness, height)
      }
    }
  })
}
