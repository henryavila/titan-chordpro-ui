import { describe, expect, it } from 'vitest'
import { chartHasBody } from '../../src/core/parse'

describe('chartHasBody exempts only metadata directives', () => {
  it('header-only chart has no body', () => {
    expect(chartHasBody('{title:Rascunho}\n{artist:Quem canta}\n')).toBe(false)
    expect(chartHasBody('{title:Rascunho}\n\n{artist:Quem canta}\n\n')).toBe(false)
    expect(chartHasBody('')).toBe(false)
    expect(chartHasBody('   \n  \n')).toBe(false)
  })

  it('a comment/section alone is body and asks before replacing', () => {
    expect(chartHasBody('{title:T}\n{c:Intro}\n')).toBe(true)
    expect(chartHasBody('{comment:Escolha um arquivo para criar a cifra}\n')).toBe(true)
  })

  it('a saved solo alone is body and asks before replacing', () => {
    expect(chartHasBody('{title:T}\n{x_titan_score: src="stored/solo.gp" track=1 start=1}\n')).toBe(true)
  })

  it('lyrics with chords are body', () => {
    expect(chartHasBody('{title:T}\n[C]hello\n')).toBe(true)
  })
})
