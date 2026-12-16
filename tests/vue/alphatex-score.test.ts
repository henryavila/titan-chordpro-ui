import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadAlphaTex } from '../../src/vue/chart/notation-loader'
import ScoreOptionsMenu from '../../src/vue/chart/ScoreOptionsMenu.vue'
import TitanChordpro from '../../src/vue/TitanChordpro.vue'
import { useExport } from '../../src/vue/use/useExport'
import { parse } from '../../src/core'
import { renderPdf } from '../../src/pdf'

const VALID_ALPHATEX_BLOCK = [
  '{x_titan_start_of_score: format=alphatex name="Riff"}',
  '\\tempo 92',
  ':8 5.3 7.3 { b (0 4) } 7.3 5.3 :4 7.3 5.3 | 5.2 { sl } 7.2 :4 5.2 :2 3.2',
  '{x_titan_end_of_score}',
].join('\n')

describe('alphaTex loader and UI integration', () => {
  afterEach(() => {
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
  })

  it('loads a valid alphaTex phrase with 1 track, expected bars and frets via alphaTab 1.8.4', async () => {
    const score = await loadAlphaTex('\\tempo 92\n:8 5.3 7.3 { b (0 4) } 7.3 5.3 :4 7.3 5.3 | 5.2 { sl } 7.2 :4 5.2 :2 3.2')
    expect(score.tracks).toHaveLength(1)
    expect(score.masterBars).toHaveLength(2)
    const frets = score.tracks[0]!.staves[0]!.bars
      .flatMap((bar) => bar.voices[0]!.beats)
      .flatMap((beat) => beat.notes)
      .map((note) => note.fret)
    expect(frets).toEqual([5, 7, 7, 5, 7, 5, 5, 7, 5, 3])
  })

  it('reports Portuguese error with line and column from alphaTab 1.8.4 when alphaTex is invalid', async () => {
    await expect(loadAlphaTex('0.6\n0.99')).rejects.toThrow(
      /Não foi possível ler a notação alphaTex: Note string is out of range.*\(linha 2, coluna 2\)/,
    )
    await expect(loadAlphaTex('0.99')).rejects.toThrow(
      /Não foi possível ler a notação alphaTex: Note string is out of range.*\(linha 1, coluna 2\)/,
    )
    await expect(loadAlphaTex('0.6 1.2 :invalid')).rejects.toThrow(
      /Não foi possível ler a notação alphaTex: .*\(linha 1, coluna 9\)/,
    )
  })

  it('hides file download and read-song actions in ScoreOptionsMenu for alphaTex blocks', async () => {
    const wrapper = mount(ScoreOptionsMenu, {
      attachTo: document.body,
      props: {
        label: 'Riff',
        view: 'tab',
        tabAvailable: true,
        rhythm: 'default',
        noteNames: false,
        zoom: 0,
        zoomLabel: '110%',
        canEdit: true,
        canDelete: true,
        text: VALID_ALPHATEX_BLOCK,
      },
    })
    try {
      await wrapper.get('button[aria-label="Opções de Riff"]').trigger('click')
      const sheet = document.body.querySelector('.titan-chordpro-score-sheet')!
      expect(sheet).toBeTruthy()
      expect(sheet.querySelector('[data-read-song]')).toBeNull()
      expect(sheet.querySelector('[data-download-score]')).toBeNull()
      expect(sheet.querySelector('[data-download-excerpt-gp]')).toBeNull()
      expect(sheet.querySelector('[data-download-excerpt-midi]')).toBeNull()
      expect(sheet.querySelector('button[aria-label="Notas"]')).toBeTruthy()
      expect(sheet.querySelector('button[aria-label="Exibição"]')).toBeTruthy()
      expect(sheet.querySelector('[data-adjust-score]')).toBeNull()
    } finally {
      wrapper.unmount()
    }
  })

  it('routes format=alphatex through ExternalScore, hides in lens=letra, and never opens visual editor', async () => {
    const source = `{title: Teste}\n\n[G]Verso\n\n${VALID_ALPHATEX_BLOCK}\n`
    const wrapper = mount(TitanChordpro, {
      props: { source, modes: 'content', theme: 'light', autoHide: false },
      attachTo: document.body,
      global: {
        stubs: {
          ExternalScore: { props: ['text'], template: '<div data-external-stub>{{ text }}</div>' },
        },
      },
    })
    try {
      await flushPromises()
      expect(wrapper.find('[data-external-stub]').text()).toContain('format=alphatex')
      expect(wrapper.find('.titan-chordpro-notation-title').text()).toBe('Riff')
      expect(wrapper.find('[data-read-song]').exists()).toBe(false)

      await wrapper.get('[data-edit]').trigger('click')
      await flushPromises()
      const block = wrapper.get('[data-external-stub]').element.closest('[data-block]')!
      const bi = block.getAttribute('data-block')
      await wrapper.get(`[data-grip="${bi}"]`).trigger('keydown', { key: 'Enter' })
      await flushPromises()
      expect(wrapper.find('[data-edit-score]').exists()).toBe(false)
      expect(wrapper.find('[data-adjust-score]').exists()).toBe(false)
      expect(wrapper.find('[aria-label="Editor de partitura"]').exists()).toBe(false)

      await wrapper.get('[data-read]').trigger('click')
      await flushPromises()
      await wrapper.setProps({ lens: 'letra' })
      await flushPromises()
      expect(wrapper.find('[data-external-stub]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it('enables PDF TAB/Partitura choice and calls renderNotation for alphaTex blocks', async () => {
    const source = `{title: Teste}\n\n[G]Verso\n\n${VALID_ALPHATEX_BLOCK}\n`
    const exp = useExport({
      source: () => source,
      semitones: () => 0,
      capo: () => 0,
      transpose: () => 0,
      flats: () => false,
      title: () => 'Teste',
      key: () => 'G',
      personal: () => false,
      accent: () => undefined,
      pdfShouldFail: () => false,
      slidesShouldFail: () => false,
      ppsxShouldFail: () => false,
      resolveScore: () => undefined,
      resolveImage: () => undefined,
      loadBundleAsset: () => undefined,
      defaultAudioArt: () => undefined,
      coverImage: () => undefined,
      slidesImage: () => undefined,
      tabRhythm: () => undefined,
      toast: () => {},
    })
    expect(exp.exportHasNotation.value).toBe(true)

    const calls: Array<{ text: string; mode: string }> = []
    const png1x1 = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 144, 119,
      83, 222, 0, 0, 0, 12, 73, 68, 65, 84, 8, 215, 99, 248, 207, 192, 0, 0, 3, 1, 1, 0, 24, 221, 141, 176, 0, 0, 0,
      0, 73, 69, 78, 68, 174, 66, 96, 130,
    ])
    const pdfBytes = await renderPdf(parse(source), {
      notation: 'tab',
      renderNotation: async (text, mode) => {
        calls.push({ text, mode })
        return [{ data: png1x1, width: 100, height: 40 }]
      },
    })
    expect(calls).toEqual([{ text: VALID_ALPHATEX_BLOCK, mode: 'tab' }])
    expect(new TextDecoder().decode(pdfBytes.slice(0, 5))).toBe('%PDF-')
  })
})
