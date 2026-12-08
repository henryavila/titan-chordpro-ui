import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Settings, importer } from '@coderline/alphatab'

function loadScore() {
  const bytes = new Uint8Array(readFileSync('fixtures/notation/full-song.gp'))
  return importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
}

describe('Quebra do arquivo usa a posição do arquivo', () => {
  it('recorta o layout da faixa de referência a partir do compasso 1', async () => {
    const { excerptSystemsLayout } = await import('../../src/vue/chart/notation-renderer')
    const score = loadScore()
    const track1 = score.tracks[0]!
    expect([...track1.systemsLayout].slice(0, 3)).toEqual([7, 5, 5])
    // Sistemas no arquivo: …[42-46],[47-51],[52-58]; o trecho 46-53 abre com a cauda de 1.
    expect(excerptSystemsLayout([...track1.systemsLayout], track1.defaultSystemsLayout, 46, 53)).toEqual([1, 5, 2])
    // Faixa sem quebras guardadas repete o padrão a partir do compasso 1.
    const track5 = score.tracks[4]!
    expect([...track5.systemsLayout]).toEqual([])
    expect(excerptSystemsLayout([...track5.systemsLayout], track5.defaultSystemsLayout, 46, 53)).toEqual([3, 3, 2])
  })
})

describe('transposição com Mais faixas', () => {
  it('move o tom só das faixas que transpõem', async () => {
    const { applyChartTransposition } = await import('../../src/vue/chart/notation-renderer')
    const score = loadScore()
    const before = score.tracks.map((t) => t.staves.flatMap((s) => s.bars.map((b) => Number(b.keySignature))))
    const settings = new Settings()
    // Referência 5 + extra 6 (com TAB): só a referência transpõe.
    applyChartTransposition(settings, score, [4], 2, false)
    const after = score.tracks.map((t) => t.staves.flatMap((s) => s.bars.map((b) => Number(b.keySignature))))
    expect(after[4]).not.toEqual(before[4])
    expect(after[5]).toEqual(before[5])
    expect(after[0]).toEqual(before[0])
  })
})
