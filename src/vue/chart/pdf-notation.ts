import { resolveScoreSource, type TabRhythm } from '@henryavila/titan-chordpro-ui'
import type { PdfNotationImage } from '@henryavila/titan-chordpro-ui/pdf'
import { drawNotation, PAPER_PALETTE } from './notation-renderer'
import { loadAlphaTex, loadNotation } from './notation-loader'

/** A separate paper engraving: never capture a zoomed, clipped or dark screen. */
export async function renderPdfNotation(
  text: string,
  mode: 'tab' | 'score',
  resolveScore?: (src: string) => string,
  rhythm?: TabRhythm,
  transpose = 0,
  flats = false,
): Promise<PdfNotationImage[]> {
  const source = resolveScoreSource(text)
  let score
  if (source.kind === 'alphatex') {
    score = await loadAlphaTex(source.body)
  } else {
    const reference = source.reference
    const url = new URL(resolveScore?.(reference.src) ?? reference.src, document.baseURI)
    if (!['http:', 'https:', 'blob:'].includes(url.protocol)) throw new Error('Endereço do solo inválido.')
    const abort = new AbortController()
    const fetchTimer = setTimeout(() => abort.abort(), 20000)
    let bytes: Uint8Array
    try {
      const response = await fetch(url.href, { signal: abort.signal })
      if (!response.ok) throw new Error('Não foi possível abrir o arquivo do solo para o PDF.')
      bytes = new Uint8Array(await response.arrayBuffer())
    } finally { clearTimeout(fetchTimer) }
    score = await loadNotation(bytes)
  }
  const systems = await drawNotation(score, source.reference, {
    mode, rhythm, width: 2012, scale: 3, palette: PAPER_PALETTE, engine: 'html5', transpose, flats,
  })
  return systems.map(system => ({
    data: (system.content as HTMLCanvasElement).toDataURL('image/png'),
    width: system.width, height: system.height,
  }))
}
