import type { importer as AlphaImporter, model } from '@coderline/alphatab'

type AlphaTexDiag = AlphaImporter.alphaTex.AlphaTexDiagnostic

function formatAlphaTexError(
  error: unknown,
  texImporter: AlphaImporter.AlphaTexImporter,
): string {
  const fromError =
    error && typeof error === 'object' && 'iterateDiagnostics' in error && typeof error.iterateDiagnostics === 'function'
      ? [...(error.iterateDiagnostics() as Iterable<AlphaTexDiag>)]
      : []
  const diagnostics: AlphaTexDiag[] = [
    ...fromError,
    ...texImporter.lexerDiagnostics,
    ...texImporter.parserDiagnostics,
    ...texImporter.semanticDiagnostics,
  ]
  // AlphaTexDiagnosticsSeverity.Error === 2 in alphaTab 1.8.4 (the enum is under importer.alphaTex).
  const chosen = diagnostics.find((d) => Number(d.severity) === 2) ?? diagnostics[0]
  const fallback = error instanceof Error && error.message ? error.message : 'erro de sintaxe'
  const message = chosen?.message?.trim() || fallback
  const line = chosen?.start?.line
  const col = chosen?.start?.col
  if (typeof line === 'number' && line >= 1 && typeof col === 'number' && col >= 1) {
    return `Não foi possível ler a notação alphaTex: ${message} (linha ${line}, coluna ${col})`
  }
  if (typeof line === 'number' && line >= 1) {
    return `Não foi possível ler a notação alphaTex: ${message} (linha ${line})`
  }
  return `Não foi possível ler a notação alphaTex: ${message}`
}

export async function loadAlphaTex(text: string): Promise<model.Score> {
  if (!text.trim()) {
    throw new Error('Não foi possível ler a notação alphaTex: trecho vazio.')
  }
  const { importer, Settings } = await import('@coderline/alphatab')
  const texImporter = new importer.AlphaTexImporter()
  texImporter.initFromString(text, new Settings())
  try {
    return texImporter.readScore()
  } catch (error) {
    throw new Error(formatAlphaTexError(error, texImporter))
  }
}

export async function loadNotation(bytes: Uint8Array): Promise<model.Score> {
  const { importer, Settings } = await import('@coderline/alphatab')
  return importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
}

export async function playOrder(score: model.Score): Promise<number[]> {
  const alpha = await import('@coderline/alphatab')
  // Generate on a private copy: the rendered score must keep every link and
  // byte the importer read, while the generator expands repeats, alternate
  // endings and directions into playback order.
  const copy = alpha.model.JsonConverter.jsObjectToScore(
    alpha.model.JsonConverter.scoreToJsObject(score),
  )
  const file = new alpha.midi.MidiFile()
  const generator = new alpha.midi.MidiFileGenerator(
    copy,
    null,
    new alpha.midi.AlphaSynthMidiFileHandler(file),
  )
  generator.generate()
  return generator.tickLookup.masterBars.map((lookup) => lookup.masterBar.index)
}

export function excerptTrack(score: model.Score, track: number, start: number, end?: number): model.Track {
  const selected = score.tracks[track - 1]
  if (!selected) throw new Error('A faixa escolhida não existe neste arquivo.')
  if (start > score.masterBars.length || (end !== undefined && end > score.masterBars.length))
    throw new Error(`O arquivo tem ${score.masterBars.length} compassos. Ajuste o trecho.`)
  return selected
}

export function hasTab(track: model.Track): boolean {
  return track.staves.some(staff => staff.isStringed && !staff.isPercussion &&
    staff.bars.some(bar => bar.voices.some(voice => voice.beats.some(beat =>
      beat.notes.some(note => note.isStringed)))))
}

/**
 * Whether the loaded score carries its own recording with sync points: a
 * Guitar Pro 8 file with embedded audio (`score.backingTrack.rawAudioFile`)
 * plus the sync-point automations the player uses to follow it
 * (`score.exportFlatSyncPoints()`). Real fields only — never the file name.
 * Host audio tracks (Cantado, Playback…) have no sync points and stay out.
 */
export function scoreHasRecording(score: model.Score): boolean {
  if (!score.backingTrack?.rawAudioFile?.length) return false
  try {
    return score.exportFlatSyncPoints().length > 0
  } catch {
    return false
  }
}

/** Remove incoming connections whose origin has no renderer in this excerpt.
 * Only call on a private rendering copy. Connections within the excerpt, note
 * pitches, durations and the original imported document remain intact.
 */
export function isolateExcerpt(score: model.Score, start: number, end = score.masterBars.length): model.Score {
  const outside = (beat: model.Beat) => beat.voice.bar.index < start - 1 || beat.voice.bar.index >= end
  for (const track of score.tracks) for (const staff of track.staves) for (const bar of staff.bars)
    for (const voice of bar.voices) for (const beat of voice.beats) {
      if (outside(beat)) {
        beat.isLegatoOrigin = false
        continue
      }
      if (beat.effectSlurOrigin && outside(beat.effectSlurOrigin)) {
        beat.effectSlurOrigin.effectSlurDestination = null
        beat.effectSlurOrigin.isEffectSlurOrigin = false
        beat.effectSlurOrigin = null
      }
      for (const note of beat.notes) {
        if (note.tieOrigin && outside(note.tieOrigin.beat)) {
          note.tieOrigin.tieDestination = null
          note.tieOrigin = null
          note.isTieDestination = false
        }
        if (note.slurOrigin && outside(note.slurOrigin.beat)) {
          note.slurOrigin.slurDestination = null
          note.slurOrigin = null
          note.isSlurDestination = false
        }
        if (note.hammerPullOrigin && outside(note.hammerPullOrigin.beat)) {
          note.hammerPullOrigin.hammerPullDestination = null
          note.hammerPullOrigin.isHammerPullOrigin = false
          note.hammerPullOrigin = null
        }
        if (note.slideOrigin && outside(note.slideOrigin.beat)) {
          note.slideOrigin.slideTarget = null
          note.slideOrigin = null
        }
      }
    }
  return score
}
