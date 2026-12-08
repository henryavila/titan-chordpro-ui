import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { DEMOS, GROUPS, demosOf, labQuery } from '../../demo/host/recipe'
import { novidadeChart } from '../../demo/host/novidades'
import Hub from '../../demo/Hub.vue'
import CifraDemo from '../../demo/CifraDemo.vue'

const stub = { TitanChordpro: true }

describe('novidades do alphaTab', () => {
  it('opens the alphatab group first with its two cards and links', () => {
    expect(GROUPS[0]?.id).toBe('alphatab')
    expect(demosOf('alphatab').map((d) => d.id)).toEqual([
      'novidade-ritornelo',
      'novidade-trecho',
      'novidade-compasso',
    ])
    const w = mount(Hub)
    const groups = w.findAll('[data-group]').map((g) => g.attributes('data-group'))
    expect(groups[0]).toBe('alphatab')
    const hrefs = w.findAll('a').map((a) => a.attributes('href'))
    expect(hrefs).toContain('/standalone.html?novidade=ritornelo')
    expect(hrefs).toContain('/standalone.html?novidade=trecho')
    expect(hrefs).toContain('/standalone.html?novidade=compasso')
    for (const demo of demosOf('alphatab')) {
      expect(DEMOS).toContainEqual(expect.objectContaining({ id: demo.id }))
      expect(w.get(`[data-demo="${demo.id}"]`).text()).toBeTruthy()
    }
    w.unmount()
  })

  it('reads the novidade flag from the query', () => {
    expect(labQuery('?novidade=ritornelo').novidade).toBe('ritornelo')
    expect(labQuery('?novidade=trecho').novidade).toBe('trecho')
    expect(labQuery('?novidade=compasso').novidade).toBe('compasso')
    expect(labQuery('').novidade).toBeNull()
  })

  it.each([
    ['ritornelo', 'repeat-alternate-endings.gp'],
    ['trecho', 'full-song.gp'],
    ['compasso', 'full-song.gp'],
  ])('?novidade=%s resolves to a chart with the %s score', (novidade, file) => {
    const source = novidadeChart(novidade)
    expect(source).toContain('{x_titan_score:')
    expect(source).toContain(file)
  })

  it.each([
    ['ritornelo', 'repeat-alternate-endings.gp'],
    ['trecho', 'full-song.gp'],
    ['compasso', 'full-song.gp'],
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
})
