import { describe, expect, it } from 'vitest'
import { chartHasBody } from '../../src/core/parse'

describe('chartHasBody exempts only metadata directives', () => {
  it('header-only chart has no body', () => {
    expect(chartHasBody('{title:Rascunho}\n{artist:Quem canta}\n')).toBe(false)
    expect(chartHasBody('{title:Rascunho}\n\n{artist:Quem canta}\n\n')).toBe(false)
    expect(chartHasBody('')).toBe(false)
    expect(chartHasBody('   \n  \n')).toBe(false)
  })

  it('converter and shared-file headers are header, not body', () => {
    expect(chartHasBody('{title:T}\n{album:Disco}\n')).toBe(false)
    expect(chartHasBody('{title:T}\n{year:1998}\n')).toBe(false)
    expect(chartHasBody('{title:T}\n{copyright:Quem tem}\n')).toBe(false)
    expect(chartHasBody('{title:T}\n{x_chart_label:Original}\n')).toBe(false)
    expect(chartHasBody('{title:T}\n{words:Quem escreveu}\n{music:Quem musicou}\n')).toBe(false)
    expect(chartHasBody('{title:T}\n{Album:Disco}\n')).toBe(false)
  })

  it('every parser metadata key alone is header', () => {
    const keys = [
      'title',
      'subtitle',
      'artist',
      'key',
      'transpose',
      'tempo',
      'time',
      'duration',
      'capo',
      'x_titan_source',
      'x_titan_youtube',
      'x_chart_default',
      'x_titan_audio_sung',
      'x_titan_audio_playback',
      'x_titan_audio_art',
      'x_titan_audio_art_w',
      'x_titan_audio_art_h',
      'x_titan_strum',
      'x_titan_strum_set',
    ]
    for (const key of keys) expect(chartHasBody(`{${key}:x}\n`), key).toBe(false)
  })

  it('a comment/section alone is body and asks before replacing', () => {
    expect(chartHasBody('{title:T}\n{c:Intro}\n')).toBe(true)
    expect(chartHasBody('{comment:Escolha um arquivo para criar a cifra}\n')).toBe(true)
    expect(chartHasBody('{title:T}\n{start_of_chorus}\n')).toBe(true)
    expect(chartHasBody('{title:T}\n{start_of_verse:Verso}\n')).toBe(true)
  })

  it('a saved solo alone is body and asks before replacing', () => {
    expect(chartHasBody('{title:T}\n{x_titan_score: src="stored/solo.gp" track=1 start=1}\n')).toBe(true)
  })

  it('lyrics with chords are body', () => {
    expect(chartHasBody('{title:T}\n[C]hello\n')).toBe(true)
  })
})
