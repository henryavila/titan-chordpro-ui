import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { DEMOS, GROUPS, demosOf, labQuery } from '../../demo/host/recipe'
import { novidadeChart } from '../../demo/host/novidades'
import Hub from '../../demo/Hub.vue'
import CifraDemo from '../../demo/CifraDemo.vue'

const stub = { TitanChordpro: true }

describe('novidades do alphaTab', () => {
  it('names the two Exibição cards by what they show', () => {
    const byId = new Map(demosOf('alphatab').map((d) => [d.id, d.title]))
    expect(byId.get('novidade-exibicao')).toBe('Exibição: formas de ver')
    expect(byId.get('novidade-exibicao-layouts')).toBe('Exibição: layouts')
  })

  it('opens the alphatab group first with its four cards and links', () => {
    expect(GROUPS[0]?.id).toBe('alphatab')
    expect(demosOf('alphatab').map((d) => d.id)).toEqual([
      'novidade-ritornelo',
      'novidade-trecho',
      'novidade-transpor',
      'novidade-compasso',
      'novidade-exibicao',
      'novidade-exibicao-layouts',
      'novidade-criar-cifra',
      'novidade-alphatex',
      'novidade-ouvir',
      'novidade-gravacao',
      'novidade-ouvir-partitura',
    ])
    const w = mount(Hub)
    const groups = w.findAll('[data-group]').map((g) => g.attributes('data-group'))
    expect(groups[0]).toBe('alphatab')
    const hrefs = w.findAll('a').map((a) => a.attributes('href'))
    expect(hrefs).toContain('/standalone.html?novidade=ritornelo')
    expect(hrefs).toContain('/standalone.html?novidade=trecho')
    expect(hrefs).toContain('/standalone.html?novidade=transpor')
    expect(hrefs).toContain('/standalone.html?novidade=compasso')
    expect(hrefs).toContain('/standalone.html?novidade=exibicao')
    expect(hrefs).toContain('/standalone.html?novidade=exibicao-layouts')
    expect(hrefs).toContain('/standalone.html?novidade=criar-cifra')
    expect(hrefs).toContain('/standalone.html?novidade=alphatex')
    expect(hrefs).toContain('/standalone.html?novidade=ouvir')
    expect(hrefs).toContain('/standalone.html?novidade=gravacao')
    expect(hrefs).toContain('/standalone.html?novidade=ouvir-partitura')
    for (const demo of demosOf('alphatab')) {
      expect(DEMOS).toContainEqual(expect.objectContaining({ id: demo.id }))
      expect(w.get(`[data-demo="${demo.id}"]`).text()).toBeTruthy()
    }
    w.unmount()
  })

  it('reads the novidade flag from the query', () => {
    expect(labQuery('?novidade=ritornelo').novidade).toBe('ritornelo')
    expect(labQuery('?novidade=trecho').novidade).toBe('trecho')
    expect(labQuery('?novidade=transpor').novidade).toBe('transpor')
    expect(labQuery('?novidade=compasso').novidade).toBe('compasso')
    expect(labQuery('?novidade=exibicao').novidade).toBe('exibicao')
    expect(labQuery('?novidade=exibicao-layouts').novidade).toBe('exibicao-layouts')
    expect(labQuery('?novidade=criar-cifra').novidade).toBe('criar-cifra')
    expect(labQuery('?novidade=alphatex').novidade).toBe('alphatex')
    expect(labQuery('?novidade=ouvir').novidade).toBe('ouvir')
    expect(labQuery('?novidade=gravacao').novidade).toBe('gravacao')
    expect(labQuery('?novidade=ouvir-partitura').novidade).toBe('ouvir-partitura')
    expect(labQuery('').novidade).toBeNull()
  })

  it('?novidade=criar-cifra resolves to an empty chart', () => {
    expect(novidadeChart('criar-cifra')).toBe('')
    expect(novidadeChart('desconhecida')).toBeNull()
  })

  it.each([
    ['ritornelo', 'repeat-alternate-endings.gp'],
    ['trecho', 'full-song.gp'],
    ['transpor', 'notes.gp'],
    ['compasso', 'full-song.gp'],
    ['exibicao', 'chords.gp'],
    ['exibicao-layouts', 'full-song.gp'],
    ['ouvir', 'ouvir-solo.gp'],
    ['gravacao', 'syncpoints.gp'],
    ['ouvir-partitura', 'ouvir-partitura.gp'],
  ])('?novidade=%s resolves to a chart with the %s score', (novidade, file) => {
    const source = novidadeChart(novidade)
    expect(source).toContain('{x_titan_score:')
    expect(source).toContain(file)
  })

  it.each([
    ['ritornelo', 'repeat-alternate-endings.gp'],
    ['trecho', 'full-song.gp'],
    ['transpor', 'notes.gp'],
    ['compasso', 'full-song.gp'],
    ['exibicao', 'chords.gp'],
    ['exibicao-layouts', 'full-song.gp'],
    ['ouvir', 'ouvir-solo.gp'],
    ['gravacao', 'syncpoints.gp'],
    ['ouvir-partitura', 'ouvir-partitura.gp'],
  ])('standalone opens ?novidade=%s on its chart', (novidade, file) => {
    const prev = window.location.search
    window.history.replaceState({}, '', `?novidade=${novidade}`)
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const source = String(w.getComponent({ name: 'TitanChordpro' }).props('source'))
      expect(source).toContain('{x_titan_score:')
      expect(source).toContain(file)
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('standalone opens ?novidade=criar-cifra on an empty chart in persisted mode', () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '?novidade=criar-cifra')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(String(viewer.props('source'))).toBe('')
      expect(viewer.props('editMode')).toBe('persisted')
      expect(viewer.props('songs')).toBeUndefined()
      expect(viewer.props('songId')).toBe('novidade-criar-cifra')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('standalone opens ?novidade=alphatex on a chart with format=alphatex', () => {
    const source = novidadeChart('alphatex')
    expect(source).toContain('{x_titan_start_of_score: format=alphatex')
    expect(source).toContain('{x_titan_end_of_score}')
    const prev = window.location.search
    window.history.replaceState({}, '', '?novidade=alphatex')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(String(viewer.props('source'))).toContain('format=alphatex')
      expect(viewer.props('songId')).toBe('novidade-alphatex')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('standalone opens ?novidade=ouvir on a short solo excerpt named Ouvir o solo', () => {
    const source = novidadeChart('ouvir')
    expect(source).toContain('{x_titan_score: src="novidade/ouvir-solo.gp" track=5 start=46 end=49 name="Ouvir o solo"}')
    const prev = window.location.search
    window.history.replaceState({}, '', '?novidade=ouvir')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(String(viewer.props('source'))).toContain('name="Ouvir o solo"')
      expect(viewer.props('songId')).toBe('novidade-ouvir')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('standalone opens ?novidade=gravacao on a recording excerpt named Partitura seguindo a gravação', () => {
    const source = novidadeChart('gravacao')
    expect(source).toContain(
      '{x_titan_score: src="novidade/syncpoints.gp" track=1 start=1 end=4 name="Partitura seguindo a gravação"}',
    )
    const prev = window.location.search
    window.history.replaceState({}, '', '?novidade=gravacao')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(String(viewer.props('source'))).toContain('novidade/syncpoints.gp')
      expect(viewer.props('songId')).toBe('novidade-gravacao')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })
})

describe('novidade ouvir-partitura', () => {
  it('standalone opens ?novidade=ouvir-partitura on the whole song named Partitura da música', () => {
    const source = novidadeChart('ouvir-partitura')
    expect(source).toContain(
      '{x_titan_score: src="novidade/ouvir-partitura.gp" track=5 start=1 name="Partitura da música"}',
    )
    const prev = window.location.search
    window.history.replaceState({}, '', '?novidade=ouvir-partitura')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(String(viewer.props('source'))).toContain('name="Partitura da música"')
      expect(viewer.props('songId')).toBe('novidade-ouvir-partitura')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })
})
