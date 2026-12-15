import { describe, expect, it } from 'vitest'
import {
  inlineScoreFormat,
  isAlphaTexScore,
  isInlineScore,
  layoutChart,
  lintSource,
  parse,
  parseScore,
  readAlphaTexScore,
  renderHtml,
} from '../../src/core'
import { scoreReferenceCaption } from '../../src/core/score-reference'

const VALID_ALPHATEX = [
  '{x_titan_start_of_score: format=alphatex name="Riff"}',
  '\\tempo 92',
  ':8 5.3 7.3 { b (0 4) } 7.3 5.3 :4 7.3 5.3 | 5.2 { sl } 7.2 :4 5.2 :2 3.2',
  '{x_titan_end_of_score}',
].join('\n')

const UNNAMED_ALPHATEX = [
  '{x_titan_start_of_score: format=alphatex}',
  '0.6 2.6 4.6 5.6',
  '{x_titan_end_of_score}',
].join('\n')

const TITAN_INLINE = [
  '{x_titan_start_of_score: time=4/4 key=D tempo=92 tuning=EADGBE}',
  '| d4:q e4:q f#4:h |',
  '{x_titan_end_of_score}',
].join('\n')

describe('inline score format and alphaTex blocks', () => {
  it('recognizes format=alphatex while keeping existing inline blocks as titan', () => {
    expect(inlineScoreFormat(VALID_ALPHATEX)).toBe('alphatex')
    expect(inlineScoreFormat(UNNAMED_ALPHATEX)).toBe('alphatex')
    expect(inlineScoreFormat(TITAN_INLINE)).toBe('titan')
    expect(inlineScoreFormat('{x_titan_start_of_score}\n| c4:q |\n{x_titan_end_of_score}')).toBe('titan')
    expect(inlineScoreFormat('{x_titan_start_of_score: src="a.gp"}\n{x_titan_end_of_score}')).toBeNull()
    expect(inlineScoreFormat('{x_titan_score: src="a.gp"}')).toBeNull()

    expect(isAlphaTexScore(VALID_ALPHATEX)).toBe(true)
    expect(isInlineScore(VALID_ALPHATEX)).toBe(false)
    expect(isAlphaTexScore(TITAN_INLINE)).toBe(false)
    expect(isInlineScore(TITAN_INLINE)).toBe(true)
  })

  it('extracts name and preserves exact line numbering for alphaTex body', () => {
    const parsed = readAlphaTexScore(VALID_ALPHATEX)
    expect(parsed).toEqual({
      name: 'Riff',
      body: '\\tempo 92\n:8 5.3 7.3 { b (0 4) } 7.3 5.3 :4 7.3 5.3 | 5.2 { sl } 7.2 :4 5.2 :2 3.2',
    })

    const unnamed = readAlphaTexScore(UNNAMED_ALPHATEX)
    expect(unnamed).toEqual({ body: '0.6 2.6 4.6 5.6' })

    const withLeadingBlank = [
      '{x_titan_start_of_score: format=alphatex}',
      '',
      '0.99',
      '{x_titan_end_of_score}',
    ].join('\n')
    expect(readAlphaTexScore(withLeadingBlank)?.body).toBe('\n0.99')
  })

  it('does not parse alphaTex body as Titan inline notes while preserving old blocks', () => {
    const alpha = parseScore(VALID_ALPHATEX)
    expect(alpha.notes).toEqual([])
    expect(alpha.from).not.toBe('x_titan_start_of_score')

    const titan = parseScore(TITAN_INLINE)
    expect(titan.from).toBe('x_titan_start_of_score')
    expect(titan.notes).toHaveLength(3)
  })

  it('keeps parse and lint counting open/close pairs', () => {
    const source = `{title: Teste}\n\n[G]Linha\n\n${VALID_ALPHATEX}\n`
    const doc = parse(source)
    const blocks = layoutChart(doc)
    expect(blocks.find((b) => b.kind === 'score')).toMatchObject({
      kind: 'score',
      text: VALID_ALPHATEX,
    })
    expect(lintSource(source).ok).toBe(true)

    const unclosed = `{title: Teste}\n\n{x_titan_start_of_score: format=alphatex}\n0.6 2.6\n`
    expect(lintSource(unclosed).ok).toBe(false)
    expect(lintSource(unclosed).unmatched).toBe(1)
  })

  it('renders static HTML placeholder for alphaTex blocks like external solos', () => {
    const html = renderHtml(parse(`{title: Teste}\n\n${VALID_ALPHATEX}\n`))
    expect(html).toContain('<div class="titan-chordpro-score"><pre>')
    expect(html).toContain('Riff')
    expect(html).toContain('alphaTex')
    expect(scoreReferenceCaption(UNNAMED_ALPHATEX)).toContain('Solo')
    expect(scoreReferenceCaption(TITAN_INLINE)).toBe(TITAN_INLINE)
  })
})
