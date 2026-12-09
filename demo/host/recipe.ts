import type { Lens, ThemeId } from '@henryavila/titan-chordpro-ui'
import type { EditMode, ModesProp } from '@henryavila/titan-chordpro-ui/vue'
import { resolveEditMode } from '@henryavila/titan-chordpro-ui/vue'

/** Prefix a root-absolute demo path with Vite `base` (GitHub Pages is not `/`). */
export function publicHref(href: string, base = import.meta.env.BASE_URL || '/'): string {
  if (!href.startsWith('/')) return href
  if (base === '/' || base === '') return href
  const prefix = base.endsWith('/') ? base.slice(0, -1) : base
  return `${prefix}${href}`
}

export type Surface = 'standalone' | 'site'
export type ListaMode = 'off' | 'juntas' | 'demanda' | 'cache'
export type DemoGroupId = 'alphatab' | 'incorporar' | 'editar' | 'criar' | 'acento' | 'host'

export type DemoPage = {
  id: 'standalone' | 'standalone-lista' | 'site' | 'site-lista'
  href: string
  surface: Surface
  lista: boolean
}

export type DemoLink = { href: string; label: string }

export type DemoEntry = {
  id: string
  href: string
  group: DemoGroupId
  kicker: string
  title: string
  blurb: string
  /** Compact `<TitanChordpro>` call for this composition. */
  call: string
  /** Named or hex swatch, when this demo is about the host primary. */
  swatch?: string
  /** Same cell, another file or prop — not a fifth state. */
  extra?: readonly DemoLink[]
  warn?: boolean
}

export type DemoGroup = {
  id: DemoGroupId
  title: string
  lead: string
}

/**
 * The four HTML files. Everything else is a query on one of these — not a
 * fifth composition, and not a second-class "lab" list.
 */
export const PAGES: readonly DemoPage[] = [
  { id: 'standalone', href: '/standalone.html', surface: 'standalone', lista: false },
  { id: 'standalone-lista', href: '/standalone-lista.html', surface: 'standalone', lista: true },
  { id: 'site', href: '/site.html', surface: 'site', lista: false },
  { id: 'site-lista', href: '/site-lista.html', surface: 'site', lista: true },
]

export const GROUPS: readonly DemoGroup[] = [
  {
    id: 'alphatab',
    title: 'Novidades do alphaTab',
    lead: 'Estes cartões abrem os recursos novos de Guitar Pro e MusicXML, um por vez.',
  },
  {
    id: 'incorporar',
    title: 'Incorporar',
    lead: 'Standalone = a cifra é a tela. No shell = o consumer envolve. A apresentação é a lista ao vivo (`songs`), não outro componente.',
  },
  {
    id: 'editar',
    title: 'Editar',
    lead: 'Um `editMode` por mount. Frontend = local (overlay + sugerir). Backend = persisted (oficial + fila).',
  },
  {
    id: 'criar',
    title: 'Criar',
    lead: 'Importar ou começar em branco. Vira a cifra do sistema (`editMode=persisted`).',
  },
  {
    id: 'acento',
    title: 'Acento',
    lead: 'O host escolhe uma cor. Soft, borda, glow e o anel de foco saem dela.',
  },
  {
    id: 'host',
    title: 'Não copie',
    lead: 'O ancestral sem altura. A guarda avisa; o dock cai abaixo da dobra.',
  },
]

export const DEMOS: readonly DemoEntry[] = [
  {
    id: 'novidade-ritornelo',
    href: '/standalone.html?novidade=ritornelo',
    group: 'alphatab',
    kicker: 'Partitura',
    title: 'Ritornelo na leitura Partitura',
    blurb: 'Toque em Partitura, procure o Toca 4× sobre o trecho repetido e aperte Rolar: a página espera cada volta.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-ritornelo"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-trecho',
    href: '/standalone.html?novidade=trecho',
    group: 'alphatab',
    kicker: 'Solo',
    title: 'Baixar só o trecho e MIDI',
    blurb: 'Abra o solo, toque nos três pontinhos e baixe o Baixar só o trecho (.gp) ou o Baixar MIDI do trecho.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-trecho"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-transpor',
    href: '/standalone.html?novidade=transpor',
    group: 'alphatab',
    kicker: 'Solo',
    title: 'Transpor a partitura',
    blurb: 'Toque no + do Tom para transpor: na Partitura as notas acompanham o tom; na TAB as casas ficam e o cartão avisa "TAB no tom original".',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-transpor"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-compasso',
    href: '/standalone.html?novidade=compasso',
    group: 'alphatab',
    kicker: 'Partitura',
    title: 'Compasso atual e marcadores',
    blurb: 'Toque em Partitura, aperte Rolar e acompanhe a pauta: a faixa clara segue o compasso que está tocando e o nome Chorus aparece sobre o refrão.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-compasso"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-exibicao',
    href: '/standalone.html?novidade=exibicao',
    group: 'alphatab',
    kicker: 'Solo',
    title: 'Exibição: formas de ver',
    blurb: 'Abra o solo, toque nos três pontinhos, abra Exibição e ligue cada chave: TAB com partitura, Cancioneiro, Barras de ritmo e Diagramas do arquivo.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-exibicao"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-exibicao-layouts',
    href: '/standalone.html?novidade=exibicao-layouts',
    group: 'alphatab',
    kicker: 'Solo',
    title: 'Exibição: layouts',
    blurb: 'Abra o solo, toque nos três pontinhos e abra Exibição: marque outra faixa em Mais faixas, ligue Uma linha só e arraste a pauta para o lado, depois troque por Quebra do arquivo.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-exibicao-layouts"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-criar-cifra',
    href: '/standalone.html?novidade=criar-cifra',
    group: 'alphatab',
    kicker: 'Guitar Pro · MusicXML',
    title: 'Criar cifra do arquivo',
    blurb: 'Cifra nova a partir de um arquivo: na tela vazia, toque em Guitar Pro / MusicXML, escolha o arquivo e toque em Criar cifra deste arquivo — a letra e os acordes entram direto, sem pergunta.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-criar-cifra"
  edit-mode="persisted"
  :upload-score="uploadScore"
/>`,
    extra: [
      { href: '/notation/beat-lyrics.gp', label: 'Baixar beat-lyrics.gp para testar' },
    ],
  },
  {
    id: 'novidade-alphatex',
    href: '/standalone.html?novidade=alphatex',
    group: 'alphatab',
    kicker: 'alphaTex',
    title: 'Notação alphaTex na cifra',
    blurb: 'Cifra com notação alphaTex escrita direto no texto: TAB com bend e slide, Partitura, transposição e PDF sem arquivo externo.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-alphatex"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-ouvir',
    href: '/standalone.html?novidade=ouvir',
    group: 'alphatab',
    kicker: 'Solo',
    title: 'Ouvir o solo',
    blurb: 'Abra o solo, toque nos três pontinhos e em Ouvir: a barra toca o trecho, com velocidade, repetição e contagem. Uma linha fina acompanha as notas, e tocar numa nota só ouve aquela nota. Em ⋯ → Baixar áudio do trecho, o mesmo som sai em WAV na velocidade que você escolher.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-ouvir"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-gravacao',
    href: '/standalone.html?novidade=gravacao',
    group: 'alphatab',
    kicker: 'Solo',
    title: 'Partitura seguindo a gravação',
    blurb: 'Abra o solo e toque em ⋯ → Ouvir → Gravação: a barra toca a gravação do próprio arquivo, do primeiro ao quarto compasso, e a linha fina segue a gravação pelos pontos de sincronia. A Contagem fica desligada e, com a cifra transposta, a barra avisa que a gravação toca no tom original.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-gravacao"
  edit-mode="local"
/>`,
  },
  {
    id: 'novidade-ouvir-partitura',
    href: '/standalone.html?novidade=ouvir-partitura',
    group: 'alphatab',
    kicker: 'Partitura',
    title: 'Ouvir a música na leitura Partitura',
    blurb: 'Toque em Partitura para ler a música inteira e, nos três pontinhos, em Ouvir: a música toda toca com Faixas (solo e mudo por faixa) e a página acompanha o cursor. O Rolar volta quando a música pausa.',
    call: `<TitanChordpro
  :source="novidade"
  song-id="novidade-ouvir-partitura"
  edit-mode="local"
/>`,
  },
  {
    id: 'standalone',
    href: '/standalone.html',
    group: 'incorporar',
    kicker: 'Standalone',
    title: 'Uma cifra',
    blurb: 'A cifra é a página. Rota 100dvh, sem shell. Default = editMode local.',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  edit-mode="local"
/>`,
    extra: [
      { href: '/standalone.html?song=006-poder-do-amor-original', label: 'Poder do Amor · Original e Hinário' },
      { href: '/standalone.html?lens=letra', label: 'Letra (cantor)' },
      { href: '/standalone.html?song=013-ele-vive-em-mim', label: 'Partitura e TAB' },
      { href: '/standalone.html?audio=1', label: 'Cantado e playback' },
      { href: '/standalone.html?audio=faixas', label: 'Faixas em grupos' },
      { href: '/standalone.html?audio=1&capa=0', label: 'Arte genérica' },
      { href: '/standalone.html?song=100-nasce-em-mim&audio=1', label: 'Nasce em Mim (65 BPM, 2:41)' },
      { href: '/media.html', label: 'Central de Mídia (1024)' },
      { href: '/media.html?capa=0', label: 'Capa padrão do consumer' },
    ],
  },
  {
    id: 'media-session',
    href: '/media.html',
    group: 'incorporar',
    kicker: 'Consumer',
    title: 'Central de Mídia',
    blurb: 'Host completo: cifra em leitura, cantado e playback, capa quadrada 1024 px. O título da página é o do consumer; a tela de bloqueio mostra a música.',
    call: `cho = setRehearsalAudio(cho, {
  sung, playback,
  art: { url, width: 1024, height: 1024 },
})
<TitanChordpro
  :source="cho"
  :default-audio-art="{ url, width: 1024, height: 1024 }"
  song-id="nasce-em-mim"
  edit-mode="none"
/>`,
  },
  {
    id: 'standalone-apresentacao',
    href: '/standalone-lista.html',
    group: 'incorporar',
    kicker: 'Standalone',
    title: 'Apresentação',
    blurb: 'Lista ao vivo: anterior, próxima, lugar por música. Com áudio, a Central de Mídia também troca de cifra.',
    call: `<TitanChordpro :songs="songs" edit-mode="local" />`,
    extra: [
      { href: '/standalone-lista.html?par=1', label: 'Poder do Amor (versões) e uma sem versão' },
      { href: '/standalone-lista.html?lens=letra', label: 'Letra (cantor)' },
      { href: '/standalone-lista.html?ensaio=demanda', label: 'Fontes sob demanda' },
      { href: '/standalone-lista.html?audio=1', label: 'Áudio na lista' },
      { href: '/standalone-lista.html?audio=faixas', label: 'Faixas na lista' },
    ],
  },
  {
    id: 'standalone-cache',
    href: '/standalone-lista.html?ensaio=cache&audio=1',
    group: 'incorporar',
    kicker: 'Standalone',
    title: 'Lista em cache',
    blurb: 'Três músicas pedidas via loadSong. O Titan guarda cifras e áudios da lista inteira, para o ensaio continuar se a rede cair.',
    call: `<TitanChordpro
  :songs="repertorio"
  :load-song="buscarCifra"
  prefetch-all
/>`,
  },
  {
    id: 'shell',
    href: '/site.html',
    group: 'incorporar',
    kicker: 'No shell',
    title: 'Uma cifra',
    blurb: 'O Vue no meio da página do consumer: conteúdo acima e abaixo. Não é iframe.',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  edit-mode="local"
  theme="light"
  theme-control="host"
/>`,
  },
  {
    id: 'shell-apresentacao',
    href: '/site-lista.html',
    group: 'incorporar',
    kicker: 'No shell',
    title: 'Apresentação',
    blurb: 'A mesma lista ao vivo, no shell do site. Trocar de música é do Titan.',
    call: `<TitanChordpro
  :songs="songs"
  edit-mode="local"
  theme="light"
  theme-control="host"
/>`,
  },
  {
    id: 'edit-local',
    href: '/standalone.html?editMode=local',
    group: 'editar',
    kicker: 'Frontend',
    title: 'Só para mim + sugerir',
    blurb:
      'Overlay no aparelho. Edite letra ou importe Guitar Pro/MusicXML, abra Minha versão → Sugerir. O arquivo acompanha o pedido. Depois abra “Para todos” na mesma música.',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  edit-mode="local"
  actor-key="demo-musico"
  :upload-score="uploadScore"
  :load-bundle-asset="loadDemoAsset"
  :persist-suggestion="persistDemoSuggestion"
/>`,
  },
  {
    id: 'edit-persisted',
    href: '/standalone.html?editMode=persisted',
    group: 'editar',
    kicker: 'Backend / admin',
    title: 'Para todos + fila',
    blurb:
      'Salvar grava o oficial. Em Sugestões dos músicos, veja o solo antes/depois e aceite o arquivo para todos; outra aba do mesmo navegador acompanha a fila.',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  edit-mode="persisted"
  :suggestion-queue="suggestionQueue"
  :upload-score="uploadScore"
/>`,
  },
  {
    id: 'edit-none',
    href: '/standalone.html?editMode=none',
    group: 'editar',
    kicker: 'Leitura',
    title: 'Sem edição',
    blurb: 'Só leitura — sem botão Editar.',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  edit-mode="none"
/>`,
    extra: [
      { href: '/standalone.html?editMode=none&lens=letra', label: 'Letra (cantor)' },
    ],
  },
  {
    id: 'criar',
    href: '/standalone.html?criar=1',
    group: 'criar',
    kicker: 'Standalone',
    title: 'Cifra nova',
    blurb: 'Importar (link, arquivo, texto, PDF) ou começar em branco.',
    call: `<TitanChordpro
  source=""
  song-id="vazio"
  edit-mode="persisted"
  :fetch-chart="fetchChart"
  :fetch-youtube-duration="fetchYoutubeDuration"
  :read-pdf="pdfText"
/>`,
  },
  {
    id: 'accent-verde',
    href: '/standalone.html?accent=verde',
    group: 'acento',
    kicker: 'Standalone',
    title: 'Verde',
    blurb: 'O par medido contra os dois temas. Default se o host não passa nada.',
    swatch: '#84DFA6',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  accent="verde"
/>`,
  },
  {
    id: 'accent-teal',
    href: '/standalone.html?accent=teal',
    group: 'acento',
    kicker: 'Standalone',
    title: 'Teal',
    blurb: 'Segundo nome medido. Soft e borda saem do mesmo matiz.',
    swatch: '#2DD4BF',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  accent="teal"
/>`,
  },
  {
    id: 'accent-hex',
    href: '/standalone.html?accent=%234F46E5',
    group: 'acento',
    kicker: 'Standalone',
    title: 'Hex do host',
    blurb: 'Qualquer `#hex` / `rgb()`. O Titan deriva soft, edge e glow.',
    swatch: '#4F46E5',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  accent="#4F46E5"
/>`,
  },
  {
    id: 'accent-shell',
    href: '/site.html?accent=teal&tema=claro',
    group: 'acento',
    kicker: 'No shell',
    title: 'Teal no claro',
    blurb: 'Mesma primária no papel do host. O teal escurece no tema light.',
    swatch: '#0E6E7D',
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
  accent="teal"
  theme="light"
  theme-control="host"
/>`,
  },
  {
    id: 'quebrar',
    href: '/standalone.html?quebrar=1',
    group: 'host',
    kicker: 'Não copie',
    title: 'Frame sem altura',
    blurb: 'O ancestral não tem height. A guarda avisa, o dock cai abaixo da dobra.',
    warn: true,
    call: `<TitanChordpro
  :source="cho"
  :song-id="id"
/>`,
  },
]

export function demosOf(group: DemoGroupId): DemoEntry[] {
  return DEMOS.filter((d) => d.group === group)
}

const INTENT = new Set([
  'ficha',
  'ensaio',
  'song',
  'quebrar',
  'tema',
  'criar',
  'modes',
  'editMode',
  'edit-mode',
  'accent',
  'lens',
  'comentarios',
  'cc',
  'novidade',
])

/** Old `/` + query bookmarks land on the matching named page. */
export function hubRedirect(search: string): string | null {
  const p = new URLSearchParams(search)
  if (![...p.keys()].some((key) => INTENT.has(key))) return null
  const ficha = p.get('ficha') === '1'
  const ensaio = p.get('ensaio')
  const criar = p.get('criar') === '1'
  const lista = criar
    ? false
    : ensaio === 'off'
      ? false
      : ensaio === 'juntas' || ensaio === 'demanda' || ensaio === 'cache' || (ficha && !ensaio)
  const page = ficha
    ? lista
      ? '/site-lista.html'
      : '/site.html'
    : lista
      ? '/standalone-lista.html'
      : '/standalone.html'
  p.delete('ficha')
  if (ensaio === 'off' || ensaio === 'juntas') p.delete('ensaio')
  const q = p.toString()
  return publicHref(q ? `${page}?${q}` : page)
}

export type LabQuery = {
  song: string | null
  tema: 'claro' | 'escuro' | null
  quebrar: boolean
  carga: 'juntas' | 'demanda' | 'cache'
  /** Empty song + persisted mode: Importar / Começar em branco. */
  criar: boolean
  /** Preferred query: editMode=local|persisted|none */
  editMode: EditMode | null
  /** @deprecated query `modes=` — still parsed for old links */
  modes: ModesProp | null
  /** Host primary: named accent or `#hex`. */
  accent: string | null
  /** Reading lens for the demo / singer URL. */
  lens: Lens | null
  /** Hide rehearsal comments in the reading projection. */
  hideComments: boolean
  /** Paint swipe rails in the rehearsal chart. */
  zonas: boolean
  /** Stamp rehearsal audio on the demo chart: one track, both, track list, or none. */
  audio: false | 'cantado' | 'playback' | 'ambos' | 'faixas'
  /** When false (`capa=0`), skip cover so the packaged generic art shows. */
  capa: boolean
  /** Captured Cifra Club page slug under tests/helpers/cifraclub-pages/. */
  cc: string | null
  /** Two-song rehearsal: one envelope, one plain file. */
  par: boolean
  /** AlphaTab feature card: which bundled `{x_titan_score:}` chart to open. */
  novidade: string | null
}

function parseEditMode(raw: string | null): EditMode | null {
  if (raw === 'local' || raw === 'persisted' || raw === 'none') return raw
  return null
}

function parseModes(raw: string | null): ModesProp | null {
  if (
    raw === 'none' ||
    raw === 'local' ||
    raw === 'content' ||
    raw === 'both' ||
    raw === 'persisted'
  ) {
    return raw
  }
  return null
}

export function labQuery(search: string): LabQuery {
  const p = new URLSearchParams(search)
  const tema = p.get('tema')
  const lens = p.get('lens')
  return {
    song: p.get('song'),
    tema: tema === 'claro' || tema === 'escuro' ? tema : null,
    quebrar: p.get('quebrar') === '1',
    carga:
      p.get('ensaio') === 'demanda' ? 'demanda' : p.get('ensaio') === 'cache' ? 'cache' : 'juntas',
    criar: p.get('criar') === '1',
    editMode: parseEditMode(p.get('editMode') ?? p.get('edit-mode')),
    modes: parseModes(p.get('modes')),
    accent: p.get('accent'),
    lens: lens === 'none' || lens === 'letra' || lens === 'nashville' ? lens : null,
    hideComments: p.get('comentarios') === '0',
    zonas: p.get('zonas') === '1',
    audio: parseDemoAudio(p.get('audio')),
    capa: p.get('capa') !== '0',
    cc: p.get('cc'),
    par: p.get('par') === '1',
    novidade: p.get('novidade'),
  }
}

function parseDemoAudio(raw: string | null): LabQuery['audio'] {
  if (raw === '1' || raw === 'ambos') return 'ambos'
  if (raw === 'cantado' || raw === 'sung') return 'cantado'
  if (raw === 'playback') return 'playback'
  if (raw === 'faixas') return 'faixas'
  return false
}

/** Creating a chart is always persisted. Otherwise editMode / modes query, or local. */
export function writeEditMode(lab: LabQuery): EditMode {
  if (lab.criar) return 'persisted'
  return resolveEditMode({ editMode: lab.editMode ?? undefined, modes: lab.modes ?? undefined })
}

/** @deprecated use writeEditMode */
export function writeModes(lab: LabQuery): ModesProp {
  return writeEditMode(lab)
}

export function hostTheme(surface: Surface, tema: LabQuery['tema']): ThemeId {
  if (tema === 'claro') return 'light'
  if (tema === 'escuro') return 'dark'
  return surface === 'site' ? 'light' : 'auto'
}

/** Ficha → palco of the same list mode, keeping lab flags. */
export function palcoHref(lista: boolean, search: string): string {
  const page = lista ? '/standalone-lista.html' : '/standalone.html'
  const p = new URLSearchParams(search)
  p.delete('ficha')
  const q = p.toString()
  return publicHref(q ? `${page}?${q}` : page)
}
