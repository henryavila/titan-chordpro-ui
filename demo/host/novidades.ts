import baseCho from '../../fixtures/sda/001-tudo-que-ha-de-bom-em-mim.cho?raw'
import chordsUrl from '../../fixtures/notation/chords.gp?url'
import fullSongUrl from '../../fixtures/notation/full-song.gp?url'
import notesUrl from '../../fixtures/notation/notes.gp?url'
import repeatUrl from '../../fixtures/notation/repeat-alternate-endings.gp?url'
import syncpointsUrl from '../../fixtures/notation/syncpoints.gp?url'

/**
 * Novidades do alphaTab: one card per new Guitar Pro / MusicXML feature.
 * Most charts are a real fixture chart plus one `{x_titan_score:}` directive
 * pointing at a bundled notation fixture. The next feature adds one entry
 * to {@link NOVIDADE_SCORES} and one branch to {@link novidadeChart}.
 * `criar-cifra` is the exception: an empty chart, so the musician starts
 * from the empty screen and builds the chart from a file.
 */
export type NovidadeId = 'ritornelo' | 'trecho' | 'transpor' | 'compasso' | 'exibicao' | 'exibicao-layouts' | 'criar-cifra' | 'alphatex' | 'ouvir' | 'gravacao' | 'ouvir-partitura'

/** Stable score refs used inside the novidade charts, served from bundled fixtures. */
export const NOVIDADE_SCORES: Record<string, string> = {
  'novidade/repeat-alternate-endings.gp': repeatUrl,
  'novidade/full-song.gp': fullSongUrl,
  'novidade/ouvir-solo.gp': fullSongUrl,
  'novidade/ouvir-partitura.gp': fullSongUrl,
  'novidade/notes.gp': notesUrl,
  'novidade/chords.gp': chordsUrl,
  'novidade/syncpoints.gp': syncpointsUrl,
}

export function resolveNovidadeScore(src: string): string | undefined {
  return NOVIDADE_SCORES[src]
}

function withScore(directive: string): string {
  return `${baseCho.trimEnd()}\n\n${directive}\n`
}

/** Standalone chart for a `?novidade=` query, or null for unknown ids. */
export function novidadeChart(novidade: string | null): string | null {
  if (novidade === 'ritornelo') {
    return withScore(
      '{x_titan_score: src="novidade/repeat-alternate-endings.gp" track=1 start=1 name="Partitura da música"}',
    )
  }
  if (novidade === 'trecho') {
    // Distortion guitar (track 5 has TAB); bars 46–53 are the 8-bar chorus.
    return withScore(
      '{x_titan_score: src="novidade/full-song.gp" track=5 start=46 end=53 name="Solo do refrão"}',
    )
  }
  if (novidade === 'transpor') {
    // Guitar solo with TAB (track 1); transpose the chart to see the staff
    // move while the frets stay and the card warns about the original key.
    return withScore(
      '{x_titan_score: src="novidade/notes.gp" track=1 start=1 name="Solo para transpor"}',
    )
  }
  if (novidade === 'compasso') {
    // Whole-song staff on the distortion guitar: rolling highlights the bar
    // being played and the file's section names (Chorus) sit above the staff.
    return withScore(
      '{x_titan_score: src="novidade/full-song.gp" track=5 start=1 name="Partitura da música"}',
    )
  }
  if (novidade === 'exibicao') {
    // Ways to see a solo: a solo from chords.gp. Open the three dots,
    // Exibição, and try each switch.
    return withScore(
      '{x_titan_score: src="novidade/chords.gp" track=1 start=1 name="Solo para ver"}',
    )
  }
  if (novidade === 'exibicao-layouts') {
    // Layouts of a solo: an 8-bar excerpt of full-song.gp. Open the three
    // dots, Exibição, and try Mais faixas, Uma linha só and Quebra do arquivo.
    return withScore(
      '{x_titan_score: src="novidade/full-song.gp" track=5 start=46 end=53 name="Solo do refrão"}',
    )
  }
  if (novidade === 'criar-cifra') {
    // An empty chart: the demo opens the empty screen, like `?criar=1`.
    return ''
  }
  if (novidade === 'alphatex') {
    return withScore([
      '{x_titan_start_of_score: format=alphatex name="Solo em alphaTex"}',
      '\\tempo 92',
      ':8 5.3 7.3 { b (0 4) } 7.3 5.3 :4 7.3 5.3 | 5.2 { sl } 7.2 :4 5.2 :2 3.2',
      '{x_titan_end_of_score}',
    ].join('\n'))
  }
  if (novidade === 'ouvir') {
    // A 4-bar chorus excerpt on the distortion guitar (track 5): short enough
    // to audition, long enough to feel speed, loop and count-in — and to
    // download as WAV from Baixar áudio do trecho.
    return withScore(
      '{x_titan_score: src="novidade/ouvir-solo.gp" track=5 start=46 end=49 name="Ouvir o solo"}',
    )
  }
  if (novidade === 'gravacao') {
    // A Steel Guitar excerpt whose file carries its own recording with sync
    // points: in Ouvir the bar offers Gravação next to Sintetizador, and the
    // cursor follows the recording through the sync points.
    return withScore(
      '{x_titan_score: src="novidade/syncpoints.gp" track=1 start=1 end=4 name="Partitura seguindo a gravação"}',
    )
  }
  if (novidade === 'ouvir-partitura') {
    // The whole song on the distortion guitar (track 5): open the Partitura
    // reading, then ⋯ → Ouvir to hear the band with Faixas (solo/mute) while
    // the page follows the cursor.
    return withScore(
      '{x_titan_score: src="novidade/ouvir-partitura.gp" track=5 start=1 name="Partitura da música"}',
    )
  }
  return null
}
