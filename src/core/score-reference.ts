export type TabRhythm = 'extended' | 'base' | 'none'
export function isTabRhythm(value: unknown): value is TabRhythm {
  return value === 'extended' || value === 'base' || value === 'none'
}

/** External notation stays in its original format; ChordPro stores the excerpt. */
export type ScoreReference = { src: string; track: number; start: number; end?: number; rhythm?: TabRhythm; name?: string }

export type InlineScoreFormat = 'titan' | 'alphatex'

export type AlphaTexScore = { body: string; name?: string; rhythm?: TabRhythm }

export type ScoreSource =
  | { kind: 'file'; reference: ScoreReference }
  | { kind: 'alphatex'; reference: ScoreReference; body: string }

export function isScoreReference(text: string): boolean {
  return /^\s*\{x_titan_score\s*:/i.test(text)
}

export function inlineScoreFormat(text: string): InlineScoreFormat | null {
  const header = String(text ?? '').split(/\r?\n/)[0] ?? ''
  const match = header.match(/^\s*\{x_titan_start_of_score\b\s*:?([^}]*)\}\s*$/i)
  if (!match) return null
  const attrs = match[1] ?? ''
  if (/\bsrc\s*=/i.test(attrs)) return null
  const fmt = attrs.match(/\bformat\s*=\s*(?:"([^"]*)"|([^\s}]+))/i)
  if (!fmt) return 'titan'
  const value = (fmt[1] ?? fmt[2] ?? '').trim().toLowerCase()
  if (value === 'alphatex') return 'alphatex'
  if (value === 'titan' || value === '') return 'titan'
  return null
}

/** Only Titan notation stored in the document belongs in Titan's note editor. */
export function isInlineScore(text: string): boolean {
  return inlineScoreFormat(text) === 'titan'
}

export function isAlphaTexScore(text: string): boolean {
  return inlineScoreFormat(text) === 'alphatex'
}

export function readAlphaTexScore(text: string): AlphaTexScore | null {
  if (!isAlphaTexScore(text)) return null
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const header = lines[0] ?? ''
  let name: string | undefined
  const nameMatch = header.match(/\bname\s*=\s*("(?:[^"\\]|\\.)*")/)
  if (nameMatch) {
    try {
      const value: unknown = JSON.parse(nameMatch[1]!)
      if (typeof value === 'string' && value.trim() && !/[\r\n{}]/.test(value)) {
        name = value.trim()
      }
    } catch { /* fallback to default 'Solo' */ }
  }
  const rhythmRaw = header.match(/\brhythm\s*=\s*([^\s}]+)/i)?.[1]?.toLowerCase()
  const rhythm = isTabRhythm(rhythmRaw) ? rhythmRaw : undefined
  const rest = lines.slice(1)
  if (rest.length && /^\s*\{\s*x_titan_end_of_score\s*\}\s*$/i.test(rest[rest.length - 1]!)) rest.pop()
  return {
    body: rest.join('\n'),
    ...(name === undefined ? {} : { name }),
    ...(rhythm === undefined ? {} : { rhythm }),
  }
}

export function resolveScoreSource(text: string): ScoreSource {
  if (isAlphaTexScore(text)) {
    const alpha = readAlphaTexScore(text)
    if (!alpha) throw new Error('Notação alphaTex inválida.')
    return {
      kind: 'alphatex',
      reference: {
        src: '',
        track: 1,
        start: 1,
        ...(alpha.name === undefined ? {} : { name: alpha.name }),
        ...(alpha.rhythm === undefined ? {} : { rhythm: alpha.rhythm }),
      },
      body: alpha.body,
    }
  }
  const reference = readScoreReference(text)
  if (!reference) throw new Error('Referência do solo inválida.')
  return { kind: 'file', reference }
}

export function readScoreReference(text: string): ScoreReference | null {
  if (!isScoreReference(text)) return null
  const head = text.trim()
  if (!/^\{x_titan_score\s*:[^\r\n]*\}$/i.test(head)) throw new Error('Use uma única diretiva {x_titan_score: ...} para o solo.')
  const match = head.match(/\bsrc\s*=\s*("(?:[^"\\]|\\.)*")/)
  if (!match) throw new Error('Informe o arquivo do solo entre aspas.')
  const src: unknown = JSON.parse(match[1]!)
  if (typeof src !== 'string' || !src.trim() || /[\r\n{}]/.test(src))
    throw new Error('Referência do solo inválida.')
  let rest = head.replace(match[0], '')
  const nameMatch = rest.match(/\bname\s*=\s*("(?:[^"\\]|\\.)*")/)
  let name: string | undefined
  if (/\bname\s*=/.test(rest)) {
    if (!nameMatch) throw new Error('Informe o nome do trecho entre aspas.')
    const value: unknown = JSON.parse(nameMatch[1]!)
    if (typeof value !== 'string' || !value.trim() || /[\r\n{}]/.test(value)) throw new Error('Nome do trecho inválido.')
    name = value.trim()
    rest = rest.replace(nameMatch[0], '')
  }
  const number = (key: string, fallback?: number): number | undefined => {
    const m = rest.match(new RegExp(`\\b${key}\\s*=\\s*([^\\s}]+)`))
    if (!m) return fallback
    const n = Number(m[1])
    if (!Number.isSafeInteger(n) || n < 1) throw new Error('Use números inteiros a partir de 1.')
    return n
  }
  const track = number('track', 1)!
  const start = number('start', 1)!
  const end = number('end')
  if (end !== undefined && end < start) throw new Error('O último compasso deve vir depois do primeiro.')
  const rhythm = rest.match(/\brhythm\s*=\s*([^\s}]+)/)?.[1]
  if (rhythm !== undefined && !isTabRhythm(rhythm)) throw new Error('Ritmo da TAB inválido: use extended, base ou none.')
  return { ...(name === undefined ? {} : { name }), ...(rhythm === undefined ? {} : { rhythm: rhythm as TabRhythm }), src: src.trim(), track, start, ...(end === undefined ? {} : { end }) }
}

/**
 * The external score the Partitura reading can stand on.
 * It starts at bar 1. An omitted end is the whole file. An explicit end
 * covers the file only once `barCount` is known and the end reaches it.
 * Before that, the longest explicit end is the candidate.
 */
export function songScoreBlock<T extends { kind: string }>(
  blocks: readonly T[],
  barCount?: number,
): T | null {
  const open: T[] = []
  const closed: { block: T; end: number }[] = []
  for (const block of blocks) {
    const text = 'text' in block && typeof block.text === 'string' ? block.text : ''
    if (block.kind !== 'score' || !isScoreReference(text)) continue
    let ref: ScoreReference | null = null
    try { ref = readScoreReference(text) } catch { continue }
    if (!ref || ref.start !== 1) continue
    if (ref.end === undefined) open.push(block)
    else closed.push({ block, end: ref.end })
  }
  if (open[0]) return open[0]
  if (barCount === undefined) {
    closed.sort((a, b) => b.end - a.end)
    return closed[0]?.block ?? null
  }
  return closed.find((item) => item.end >= barCount)?.block ?? null
}

export function writeScoreReference(ref: ScoreReference): string {
  const text = `{x_titan_score: src=${JSON.stringify(ref.src)} track=${ref.track} start=${ref.start}${ref.end === undefined ? '' : ` end=${ref.end}`}${ref.rhythm === undefined ? '' : ` rhythm=${ref.rhythm}`}${ref.name === undefined ? '' : ` name=${JSON.stringify(ref.name)}`}}`
  readScoreReference(text)
  return text
}

/** Keep notation at reading size; the engraver wraps bars instead of shrinking a page. */
export function scoreAutoScale(width: number): number {
  return Math.round(Math.min(1.5, Math.max(1.1, width / 600)) * 100) / 100
}

/** Readable fallback for exports that do not run a browser engraver. */
export function scoreReferenceCaption(text: string): string {
  const alpha = readAlphaTexScore(text)
  if (alpha) {
    return `${alpha.name ?? 'Solo'}: notação alphaTex (abra na cifra para ver a partitura)`
  }
  try {
    const ref = readScoreReference(text)
    if (!ref) return text
    return `${ref.name ?? 'Solo'}: ${ref.src} · faixa ${ref.track} · compassos ${ref.start}–${ref.end ?? 'fim'} (tom do arquivo; abra na cifra para ver a partitura)`
  } catch { return 'Solo: referência inválida — abra a cifra para corrigir o trecho.' }
}
