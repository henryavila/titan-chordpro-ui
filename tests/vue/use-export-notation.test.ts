import { beforeEach, describe, expect, it, vi } from 'vitest'

type NotationCall = { text: string; mode: string; transpose: number; flats: boolean }
const notationCalls: NotationCall[] = []

vi.mock('@henryavila/titan-chordpro-ui/pdf', () => ({
  renderPdf: vi.fn(async (
    _view: unknown,
    opts?: { renderNotation?: (text: string, mode: 'tab' | 'score') => Promise<unknown> },
  ) => {
    if (opts?.renderNotation) await opts.renderNotation('{x_titan_score: src="solo.gp"}', 'score')
    return new Uint8Array([1, 2, 3])
  }),
}))

vi.mock('../../src/vue/chart/pdf-notation', () => ({
  renderPdfNotation: vi.fn(async (
    text: string,
    mode: string,
    _resolve?: unknown,
    _rhythm?: unknown,
    transpose = 0,
    flats = false,
  ) => {
    notationCalls.push({ text, mode, transpose, flats })
    return []
  }),
}))

vi.mock('../../src/vue/export/run-export', () => ({
  downloadExportedFile: vi.fn(),
  runExportJob: async (opts: { produce: () => Promise<unknown>; onSuccess: () => void }) => {
    await opts.produce()
    opts.onSuccess()
  },
}))

import { useExport } from '../../src/vue/use/useExport'

function optsFor(transpose: number, flats: boolean) {
  return {
    source: () => '{title: T}\n\n[G]linha cantada\n\n{x_titan_score: src="solo.gp"}\n',
    semitones: () => 0,
    capo: () => 0,
    transpose: () => transpose,
    flats: () => flats,
    title: () => 'T',
    key: () => null as string | null,
    personal: () => false,
    accent: () => undefined,
    pdfShouldFail: () => undefined as boolean | undefined,
    slidesShouldFail: () => undefined as boolean | undefined,
    ppsxShouldFail: () => undefined as boolean | undefined,
    resolveScore: () => undefined,
    resolveImage: () => undefined,
    loadBundleAsset: () => undefined,
    defaultAudioArt: () => undefined,
    coverImage: () => undefined,
    slidesImage: () => undefined,
    tabRhythm: () => undefined,
    toast: (_msg: string) => {},
  }
}

describe('useExport leva o tom da cifra ao desenho do PDF', () => {
  beforeEach(() => {
    notationCalls.length = 0
  })

  it('repassa os semitons do gráfico ao renderPdfNotation', async () => {
    const api = useExport(optsFor(2, false))
    await api.doExportPdf('score')
    expect(notationCalls.length).toBeGreaterThan(0)
    expect(notationCalls.at(-1)).toMatchObject({ transpose: 2, flats: false })
  })

  it('repassa a grafia dos bemóis ao renderPdfNotation', async () => {
    const api = useExport(optsFor(6, true))
    await api.doExportPdf('score')
    expect(notationCalls.length).toBeGreaterThan(0)
    expect(notationCalls.at(-1)).toMatchObject({ transpose: 6, flats: true })
  })
})
