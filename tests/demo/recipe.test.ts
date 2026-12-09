import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import {
  DEMOS,
  GROUPS,
  PAGES,
  demosOf,
  hubRedirect,
  hostTheme,
  labQuery,
  palcoHref,
  publicHref,
  writeEditMode,
  writeModes,
} from '../../demo/host/recipe'
import { CACHE_LIST_IDS, defaultSongId, songsFor } from '../../demo/host/charts'
import Hub from '../../demo/Hub.vue'
import CifraDemo from '../../demo/CifraDemo.vue'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')

const fixtures = {
  '001-tudo-que-ha-de-bom-em-mim': '{title: Tudo}\n{key: C}\n[C]a\n',
  '078-entrega-h310': '{title: Entrega}\n{subtitle: Hinário}\n{key: C}\n[C]b\n',
  vazio: '',
}

describe('the four HTML mounts', () => {
  it('are standalone/site × with/without list — not a fifth page', () => {
    expect(PAGES.map((d) => d.id)).toEqual([
      'standalone',
      'standalone-lista',
      'site',
      'site-lista',
    ])
    expect(new Set(PAGES.map((d) => d.href)).size).toBe(4)
    expect(PAGES.filter((d) => d.surface === 'standalone' && !d.lista)).toHaveLength(1)
    expect(PAGES.filter((d) => d.surface === 'standalone' && d.lista)).toHaveLength(1)
    expect(PAGES.filter((d) => d.surface === 'site' && !d.lista)).toHaveLength(1)
    expect(PAGES.filter((d) => d.surface === 'site' && d.lista)).toHaveLength(1)
  })

  it('points at real HTML files a consumer can open', () => {
    for (const page of PAGES) {
      const file = join(root, 'demo', page.href.replace(/^\//, ''))
      expect(existsSync(file), file).toBe(true)
    }
  })

  it('paints a boot shell before the JS graph arrives', () => {
    const pages = [
      'standalone.html',
      'standalone-lista.html',
      'site.html',
      'site-lista.html',
      'media.html',
      'index.html',
    ]
    for (const name of pages) {
      const html = readFileSync(join(root, 'demo', name), 'utf8')
      expect(html, name).toContain('data-boot-shell')
      expect(html, name).toContain('boot-shell.css')
      expect(html, name).toMatch(/Preparando/)
      expect(html, name).not.toContain('fonts.googleapis.com')
      expect(html, name).not.toContain('titan-demo-fonts')
    }
  })
})

describe('the catalog', () => {
  it('is the alphatab novelties first, then the 2×2 of incorporating, plus edit roles, create, accent and a bad host', () => {
    expect(GROUPS.map((g) => g.id)).toEqual(['alphatab', 'incorporar', 'editar', 'criar', 'acento', 'host'])
    expect(DEMOS.every((d) => GROUPS.some((g) => g.id === d.group))).toBe(true)
    expect(DEMOS.map((d) => d.id).length).toBe(new Set(DEMOS.map((d) => d.id)).size)
    expect(demosOf('incorporar').map((d) => d.id)).toEqual([
      'standalone',
      'media-session',
      'standalone-apresentacao',
      'standalone-cache',
      'shell',
      'shell-apresentacao',
    ])
    expect(demosOf('editar').map((d) => d.id)).toEqual(['edit-local', 'edit-persisted', 'edit-none'])
    expect(demosOf('alphatab').map((d) => d.id)).toEqual(['novidade-ritornelo', 'novidade-trecho', 'novidade-transpor', 'novidade-compasso', 'novidade-exibicao', 'novidade-exibicao-layouts', 'novidade-criar-cifra', 'novidade-alphatex', 'novidade-ouvir', 'novidade-gravacao', 'novidade-ouvir-partitura'])
  })

  it('keeps the four states and the extras on those cells, not as sibling types', () => {
    const hrefs = DEMOS.map((d) => d.href)
    const extra = DEMOS.flatMap((d) => d.extra ?? []).map((l) => l.href)
    expect(hrefs).toContain('/standalone.html')
    expect(hrefs).toContain('/standalone-lista.html')
    expect(hrefs).toContain('/site.html')
    expect(hrefs).toContain('/site-lista.html')
    expect(hrefs).toContain('/standalone.html?criar=1')
    expect(hrefs).not.toContain('/site.html?criar=1')
    expect(hrefs).toContain('/standalone.html?quebrar=1')
    expect(hrefs).toContain('/standalone.html?editMode=local')
    expect(hrefs).toContain('/standalone.html?editMode=persisted')
    expect(hrefs).toContain('/standalone.html?editMode=none')
    expect(hrefs).toContain('/standalone.html?accent=verde')
    expect(hrefs).toContain('/standalone.html?accent=teal')
    expect(hrefs.some((h) => h.includes('accent=') && h.includes('4F46E5'))).toBe(true)
    expect(extra).toContain('/standalone.html?lens=letra')
    expect(extra).toContain('/standalone.html?song=013-ele-vive-em-mim')
    expect(extra).toContain('/standalone-lista.html?lens=letra')
    expect(extra).toContain('/standalone-lista.html?ensaio=demanda')
    expect(extra).toContain('/standalone-lista.html?audio=1')
    expect(extra).toContain('/standalone.html?audio=faixas')
    expect(extra).toContain('/standalone-lista.html?audio=faixas')
    expect(hrefs).toContain('/standalone-lista.html?ensaio=cache&audio=1')
    expect(extra).toContain('/standalone.html?editMode=none&lens=letra')
    expect(extra).toContain('/media.html')
    expect(extra).toContain('/media.html?capa=0')
    expect(hrefs).toContain('/media.html')
  })

  it('ships a compact TitanChordpro call on every catalog entry', () => {
    for (const demo of DEMOS) {
      expect(demo.call, demo.id).toMatch(/<TitanChordpro/)
      expect(demo.call, demo.id).toMatch(/\/>/)
    }
    expect(DEMOS.find((d) => d.id === 'standalone-apresentacao')?.call).toMatch(/:songs="songs"/)
    expect(DEMOS.find((d) => d.id === 'standalone-apresentacao')?.call).not.toMatch(/song-id/)
    expect(DEMOS.find((d) => d.id === 'shell-apresentacao')?.call).not.toMatch(/song-id/)
    expect(DEMOS.find((d) => d.id === 'criar')?.call).toMatch(/edit-mode="persisted"/)
    expect(DEMOS.find((d) => d.id === 'accent-teal')?.call).toMatch(/accent="teal"/)
    expect(DEMOS.find((d) => d.id === 'accent-hex')?.call).toMatch(/accent="#4F46E5"/)
  })

  it('only links the four mounts plus the Media Session host and served fixtures, with query flags', () => {
    const pages = new Set([...PAGES.map((p) => p.href), '/media.html'])
    for (const demo of DEMOS) {
      expect(pages.has(demo.href.split('?')[0] ?? ''), demo.href).toBe(true)
      for (const link of demo.extra ?? []) {
        const path = link.href.split('?')[0] ?? ''
        const served =
          pages.has(path) || existsSync(join(root, 'demo/public', path.replace(/^\//, '')))
        expect(served, link.href).toBe(true)
      }
    }
    expect(DEMOS.find((d) => d.id === 'novidade-criar-cifra')?.extra?.map((l) => l.href)).toEqual([
      '/notation/beat-lyrics.gp',
    ])
  })

  it('ships the Media Session host as a complete consumer example', () => {
    const demo = DEMOS.find((d) => d.id === 'media-session')
    expect(demo?.href).toBe('/media.html')
    expect(demo?.call).toMatch(/setRehearsalAudio/)
    expect(demo?.call).toMatch(/width: 1024/)
    expect(demo?.call).toMatch(/edit-mode="none"/)
    expect(demo?.call).toMatch(/default-audio-art/)
    expect(existsSync(join(root, 'demo/media.html'))).toBe(true)
  })

  it('keeps each group non-empty', () => {
    for (const group of GROUPS) {
      expect(demosOf(group.id).length, group.id).toBeGreaterThan(0)
    }
  })
})

describe('hubRedirect keeps old ?ficha= / ?ensaio= bookmarks', () => {
  it('leaves a clean / on the hub', () => {
    expect(hubRedirect('')).toBeNull()
    expect(hubRedirect('?')).toBeNull()
  })

  it.each([
    ['?ficha=1', '/site-lista.html'],
    ['?ficha=1&ensaio=off', '/site.html'],
    ['?ficha=1&ensaio=demanda', '/site-lista.html?ensaio=demanda'],
    ['?ensaio=juntas', '/standalone-lista.html'],
    ['?ensaio=demanda', '/standalone-lista.html?ensaio=demanda'],
    ['?ensaio=cache', '/standalone-lista.html?ensaio=cache'],
    ['?ficha=1&ensaio=cache', '/site-lista.html?ensaio=cache'],
    ['?song=001-tudo-que-ha-de-bom-em-mim', '/standalone.html?song=001-tudo-que-ha-de-bom-em-mim'],
    ['?quebrar=1', '/standalone.html?quebrar=1'],
    ['?tema=claro', '/standalone.html?tema=claro'],
    ['?ficha=1&song=x&tema=claro', '/site-lista.html?song=x&tema=claro'],
    ['?criar=1', '/standalone.html?criar=1'],
    ['?ficha=1&criar=1', '/site.html?criar=1'],
    ['?modes=local', '/standalone.html?modes=local'],
    ['?accent=teal', '/standalone.html?accent=teal'],
  ])('%s → %s', (search, href) => {
    expect(hubRedirect(search)).toBe(href)
  })
})

describe('labQuery', () => {
  it('reads song, theme, broken frame and lazy setlist', () => {
    expect(labQuery('')).toEqual({
      song: null,
      tema: null,
      quebrar: false,
      carga: 'juntas',
      criar: false,
      editMode: null,
      modes: null,
      accent: null,
      lens: null,
      hideComments: false,
      zonas: false,
      audio: false,
      capa: true,
      cc: null,
      par: false,
      novidade: null,
    })
    expect(labQuery('?song=a&tema=escuro&quebrar=1&ensaio=demanda')).toEqual({
      song: 'a',
      tema: 'escuro',
      quebrar: true,
      carga: 'demanda',
      criar: false,
      editMode: null,
      modes: null,
      accent: null,
      lens: null,
      hideComments: false,
      zonas: false,
      audio: false,
      capa: true,
      cc: null,
      par: false,
      novidade: null,
    })
    expect(labQuery('?par=1')).toMatchObject({ par: true })
    expect(labQuery('?ensaio=cache')).toMatchObject({ carga: 'cache' })
    expect(labQuery('?zonas=1')).toMatchObject({ zonas: true })
    expect(labQuery('?audio=1')).toMatchObject({ audio: 'ambos', capa: true })
    expect(labQuery('?audio=1&capa=0')).toMatchObject({ audio: 'ambos', capa: false })
    expect(labQuery('?audio=cantado')).toMatchObject({ audio: 'cantado' })
    expect(labQuery('?audio=sung')).toMatchObject({ audio: 'cantado' })
    expect(labQuery('?audio=playback')).toMatchObject({ audio: 'playback' })
    expect(labQuery('?audio=faixas')).toMatchObject({ audio: 'faixas' })
  })

  it('reads the reading lens and comment filter', () => {
    expect(labQuery('?lens=letra')).toMatchObject({ lens: 'letra', hideComments: false })
    expect(labQuery('?lens=nashville')).toMatchObject({ lens: 'nashville' })
    expect(labQuery('?lens=none')).toMatchObject({ lens: 'none' })
    expect(labQuery('?lens=nope').lens).toBeNull()
    expect(labQuery('?comentarios=0')).toMatchObject({ hideComments: true })
  })

  it('reads the empty-chart authoring flag', () => {
    expect(labQuery('?criar=1')).toMatchObject({ criar: true, song: null })
    expect(labQuery('?criar=1&ensaio=demanda')).toMatchObject({
      criar: true,
      carga: 'demanda',
    })
  })

  it('reads editMode and legacy modes from the query', () => {
    expect(labQuery('?editMode=persisted').editMode).toBe('persisted')
    expect(labQuery('?edit-mode=none').editMode).toBe('none')
    expect(labQuery('?modes=local').modes).toBe('local')
    expect(labQuery('?modes=content').modes).toBe('content')
    expect(labQuery('?modes=none').modes).toBe('none')
    expect(labQuery('?modes=both').modes).toBe('both')
    expect(labQuery('?modes=nope').modes).toBeNull()
  })

  it('reads the host accent, named or hex', () => {
    expect(labQuery('?accent=teal').accent).toBe('teal')
    expect(labQuery('?accent=%234F46E5').accent).toBe('#4F46E5')
  })
})

describe('writeEditMode', () => {
  it('defaults to local; creating a chart is always persisted', () => {
    expect(writeEditMode(labQuery(''))).toBe('local')
    expect(writeEditMode(labQuery('?editMode=persisted'))).toBe('persisted')
    expect(writeModes(labQuery('?modes=local'))).toBe('local')
    expect(writeEditMode(labQuery('?criar=1'))).toBe('persisted')
    expect(writeEditMode(labQuery('?criar=1&modes=local'))).toBe('persisted')
  })
})

describe('songsFor', () => {
  it('omits the prop when the recipe has no list — not an empty setlist', () => {
    expect(songsFor(fixtures, 'off')).toBeUndefined()
  })

  it('turns rehearsal on from two real charts, sources inline in juntas', () => {
    const list = songsFor(fixtures, 'juntas')
    expect(list?.length).toBeGreaterThanOrEqual(2)
    expect(list?.every((s) => s.source)).toBe(true)
    expect(list?.some((s) => s.id === 'vazio')).toBe(false)
  })

  it('drops sources and plants a failing neighbour in demanda', () => {
    const list = songsFor(fixtures, 'demanda')
    expect(list?.every((s) => !s.source)).toBe(true)
    expect(list?.some((s) => s.id === 'falha-de-rede' && s.title === 'Cifra que não chega')).toBe(
      true,
    )
  })

  it('cache list is a short ajax set without sources', () => {
    const corpus = {
      ...fixtures,
      '100-nasce-em-mim': '{title: Nasce}\n',
      '018-te-agradeco': '{title: Agradeço}\n',
    }
    const list = songsFor(corpus, 'cache')
    expect(list?.map((s) => s.id)).toEqual([...CACHE_LIST_IDS])
    expect(list?.every((s) => !s.source)).toBe(true)
    expect(list?.some((s) => s.id === 'falha-de-rede')).toBe(false)
  })
})

describe('hostTheme / palcoHref', () => {
  it('pins a site chart to light unless the lab asks otherwise', () => {
    expect(hostTheme('site', null)).toBe('light')
    expect(hostTheme('standalone', null)).toBe('auto')
    expect(hostTheme('site', 'escuro')).toBe('dark')
    expect(hostTheme('standalone', 'claro')).toBe('light')
  })

  it('sends Tocar ao vivo to the matching palco, not another ficha', () => {
    expect(palcoHref(false, '?song=a&tema=claro')).toBe('/standalone.html?song=a&tema=claro')
    expect(palcoHref(true, '?ensaio=demanda')).toBe('/standalone-lista.html?ensaio=demanda')
  })

  it('prefixes GitHub Pages base on root-absolute demo paths', () => {
    expect(publicHref('/standalone.html')).toBe('/standalone.html')
    expect(publicHref('/standalone.html', '/titan-chordpro-ui/')).toBe(
      '/titan-chordpro-ui/standalone.html',
    )
    expect(publicHref('/standalone.html?audio=1', '/titan-chordpro-ui/')).toBe(
      '/titan-chordpro-ui/standalone.html?audio=1',
    )
    expect(publicHref('/', '/titan-chordpro-ui/')).toBe('/titan-chordpro-ui/')
  })
})

describe('Hub', () => {
  it('links every catalog entry, grouped', () => {
    const w = mount(Hub)
    const hrefs = w.findAll('a').map((a) => a.attributes('href'))
    for (const demo of DEMOS) expect(hrefs).toContain(demo.href)
    for (const group of GROUPS) expect(w.find(`[data-group="${group.id}"]`).exists()).toBe(true)
    expect(w.text()).not.toMatch(/Laboratório/)
    expect(w.text()).not.toMatch(/quatro receitas/i)
    expect(w.text()).not.toMatch(/\bPalco\b/)
    expect(w.text()).not.toMatch(/\bFicha\b/)
    expect(w.text()).not.toMatch(/\bEnsaio\b/)
    expect(w.get('[data-demo-ephemeral]').text()).toMatch(/PWA/i)
    expect(w.get('[data-demo-ephemeral]').text()).toMatch(/sem rede/i)
    for (const demo of DEMOS) {
      expect(w.get(`[data-demo="${demo.id}"] [data-call]`).text()).toContain('TitanChordpro')
    }
    expect(w.get('[data-demo="standalone"] .more').text()).toMatch(/Partitura/)
    expect(w.get('[data-demo="standalone-apresentacao"] .more').text()).toMatch(/demanda/i)
  })

  /**
   * Phone widths used to grow past the viewport: grid items default to
   * min-width:auto and a snippet <pre> forced ~537px into a 390px frame.
   */
  it('lets cards shrink so the page does not scroll sideways', () => {
    const w = mount(Hub, { attachTo: document.body })
    try {
      const hub = w.get('[data-demo-hub]').element
      const card = w.get('.card').element
      expect(getComputedStyle(hub).overflowX).toMatch(/clip|hidden/)
      expect(parseFloat(getComputedStyle(card).minWidth)).toBe(0)
      const call = w.get('[data-call]').element
      expect(getComputedStyle(call).whiteSpace).toMatch(/pre-wrap/)
      expect(parseFloat(getComputedStyle(call).minWidth)).toBe(0)
    } finally {
      w.unmount()
    }
  })
})

describe('CifraDemo', () => {
  const stub = { TitanChordpro: true }

  async function mountReady(
    props: { surface: 'standalone' | 'site'; lista: boolean },
  ) {
    const w = mount(CifraDemo, { props, global: { stubs: stub } })
    if (w.find('[data-boot-shell]').exists()) {
      await flushPromises()
      await vi.waitUntil(() => w.findComponent({ name: 'TitanChordpro' }).exists(), {
        timeout: 5000,
      })
    }
    return w
  }

  it('does not pass songs when the recipe has no list', () => {
    const w = mount(CifraDemo, {
      props: { surface: 'standalone', lista: false },
      global: { stubs: stub },
    })
    expect(w.getComponent({ name: 'TitanChordpro' }).props('songs')).toBeUndefined()
  })

  it('uses default device storage so overlay/suggestions survive navigation', () => {
    const w = mount(CifraDemo, {
      props: { surface: 'standalone', lista: false },
      global: { stubs: stub },
    })
    // Omitted `storage` → package default (localStorage) for local→persisted lab.
    expect(w.getComponent({ name: 'TitanChordpro' }).props('storage')).toBeUndefined()
    expect(w.getComponent({ name: 'TitanChordpro' }).props('editMode')).toBe('local')
    w.unmount()
  })

  it('passes a rehearsal list when the recipe has one', async () => {
    const w = await mountReady({ surface: 'standalone', lista: true })
    const songs = w.getComponent({ name: 'TitanChordpro' }).props('songs') as { id: string }[]
    expect(songs.length).toBeGreaterThanOrEqual(2)
    w.unmount()
  })

  it('stamps rehearsal audio onto each setlist chart', async () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '?audio=1')
    try {
      const w = await mountReady({ surface: 'standalone', lista: true })
      const songs = w.getComponent({ name: 'TitanChordpro' }).props('songs') as {
        source?: string
      }[]
      expect(songs.length).toBeGreaterThanOrEqual(2)
      expect(songs[0]?.source).toContain('{x_titan_audio_sung:')
      expect(songs[1]?.source).toContain('{x_titan_audio_sung:')
      const sungOf = (cho: string | undefined) =>
        String(cho ?? '').match(/\{x_titan_audio_sung:\s*([^}]+)\}/)?.[1]?.trim() ?? ''
      expect(sungOf(songs[0]?.source)).toBeTruthy()
      expect(sungOf(songs[1]?.source)).toBeTruthy()
      expect(sungOf(songs[0]?.source)).not.toBe(sungOf(songs[1]?.source))
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('wires loadSong only for the demanda lab, not the juntas recipe', async () => {
    const juntas = await mountReady({ surface: 'standalone', lista: true })
    expect(juntas.getComponent({ name: 'TitanChordpro' }).props('loadSong')).toBeUndefined()
    expect(juntas.getComponent({ name: 'TitanChordpro' }).props('prefetchAll')).toBe(false)

    const prev = window.location.search
    window.history.replaceState({}, '', '?ensaio=demanda')
    try {
      const demanda = await mountReady({ surface: 'standalone', lista: true })
      expect(typeof demanda.getComponent({ name: 'TitanChordpro' }).props('loadSong')).toBe(
        'function',
      )
      expect(demanda.getComponent({ name: 'TitanChordpro' }).props('prefetchAll')).toBe(false)
      demanda.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
    juntas.unmount()
  })

  it('cache list asks for three charts and turns prefetchAll on', async () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '?ensaio=cache&audio=1')
    try {
      const w = await mountReady({ surface: 'standalone', lista: true })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(viewer.props('prefetchAll')).toBe(true)
      expect(typeof viewer.props('loadSong')).toBe('function')
      const songs = viewer.props('songs') as { id: string; source?: string }[]
      expect(songs.map((s) => s.id)).toEqual([...CACHE_LIST_IDS])
      expect(songs.every((s) => !s.source)).toBe(true)
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('keeps site chrome hub links inside the Vite base', () => {
    const src = readFileSync(join(root, 'demo/host/HostSite.vue'), 'utf8')
    expect(src).toContain("publicHref('/')")
    expect(src).not.toMatch(/href="\/"/)
    const site = mount(CifraDemo, {
      props: { surface: 'site', lista: false },
      global: { stubs: stub },
    })
    expect(site.get('.host-brand').attributes('href')).toBe(publicHref('/'))
    expect(site.get('.host-links a').attributes('href')).toBe(publicHref('/'))
    site.unmount()
  })

  it('wraps the viewer in host chrome only inside another site', () => {
    const site = mount(CifraDemo, {
      props: { surface: 'site', lista: false },
      global: { stubs: stub },
    })
    expect(site.find('[data-host-site]').exists()).toBe(true)
    const palco = mount(CifraDemo, {
      props: { surface: 'standalone', lista: false },
      global: { stubs: stub },
    })
    expect(palco.find('[data-host-site]').exists()).toBe(false)
  })

  it('opens the empty-chart flow when criar is on', () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '?criar=1')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: true },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(viewer.props('source')).toBe('')
      expect(viewer.props('editMode')).toBe('persisted')
      expect(viewer.props('songs')).toBeUndefined()
      expect(viewer.props('songId')).toBe('vazio')
      expect(typeof viewer.props('fetchChart')).toBe('function')
      expect(typeof viewer.props('readPdf')).toBe('function')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('honours ?accent= as the host primary', () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '?accent=teal')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      expect(w.getComponent({ name: 'TitanChordpro' }).props('accent')).toBe('teal')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('honours ?editMode= on an ordinary chart', () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '?editMode=persisted')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      expect(w.getComponent({ name: 'TitanChordpro' }).props('editMode')).toBe('persisted')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })

  it('keeps a real chart and local editMode on the ordinary recipes', () => {
    const prev = window.location.search
    window.history.replaceState({}, '', '/')
    try {
      const w = mount(CifraDemo, {
        props: { surface: 'standalone', lista: false },
        global: { stubs: stub },
      })
      const viewer = w.getComponent({ name: 'TitanChordpro' })
      expect(String(viewer.props('source'))).toMatch(/\{/)
      expect(viewer.props('editMode')).toBe('local')
      expect(viewer.props('actorKey')).toBe('demo-musico')
      w.unmount()
    } finally {
      window.history.replaceState({}, '', prev || '/')
    }
  })
})

describe('bundled fixtures', () => {
  it('default song is a real chart', () => {
    const id = defaultSongId(fixtures)
    expect(id).toBe('001-tudo-que-ha-de-bom-em-mim')
    expect(defaultSongId({ vazio: '', sozinha: '{title:X}\n' })).toBe('sozinha')
  })
})
