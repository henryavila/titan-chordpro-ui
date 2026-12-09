<script setup lang="ts">
import { computed, ref } from 'vue'
import { AUDIO_ART_MEDIA_PX, setAudioArt, setAudioTracks, setAudioUrl } from '../../src/core'
import type { Lens } from '../../src/vue'
import { TitanChordpro } from '../../src/vue'
import raw from '../../fixtures/sda/084-escuta-meu-clamor.cho?raw'
import gpUrl from '../../fixtures/notation/notes.gp?url'
import fullSongUrl from '../../fixtures/notation/full-song.gp?url'
import repeatUrl from '../../fixtures/notation/repeat-alternate-endings.gp?url'
import refAudio from '../../demo/ref-audio.wav?url'
import refPlayback from '../../demo/ref-audio-playback.wav?url'
import refArt from '../../demo/ref-audio-art.jpg?url'
import oRei from '../../fixtures/sda/082-o-rei-vem-vindo.cho?raw'
import jesus from '../../fixtures/sda/087-jesus-tu-es-a-minha-vida-sobe-o-tom-original.cho?raw'

const catalog = import.meta.glob('../../fixtures/sda/*.cho', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>

/**
 * Off by default so no test has to fight a chrome that vanishes under it; the
 * one test that is about the auto-hide asks for it with `?autoHide=1`.
 */
const q = new URLSearchParams(location.search)
const autoHide = q.get('autoHide') === '1'
/** The reported voiceless intro: editor spacing must match reading. */
const PLAYED =
  '{title:T}\n{key:G}\n\n{c:Intro}\n[G/D]x///   [D7(4)]x///    [G]x///    [C/E]x/    [D/F#]//\n'
/** Readable starter chart (a comment keeps it readable so the editor opens). The test empties it for the direct-fill step. */
const META_ONLY = '{title:Rascunho}\n{artist:Quem canta}\n{comment:Escolha um arquivo para criar a cifra}\n'
function pickSource(): string {
  const name = q.get('chart')
  if (name === 'vazio') return ''
  if (name === 'meta') return META_ONLY
  if (name === 'played') return PLAYED
  if (name === 'song-score') {
    return `{title: Música com pauta}\n{duration: 03:00}\n{tempo: 120}\n{time: 4/4}\n{key: C}\n\n{c:Verso}\n[C]Linha da cifra com acordes\n\n{x_titan_score: src=${JSON.stringify(gpUrl)} track=1 start=1 name="Pauta da música"}\n`
  }
  if (name === 'song-repeat') {
    return `{title: Música com repetição}\n{duration: 03:00}\n{tempo: 120}\n{time: 4/4}\n{key: C}\n\n{c:Verso}\n[C]Linha da cifra com acordes\n\n{x_titan_score: src=${JSON.stringify(repeatUrl)} track=1 start=1 name="Pauta com repetição"}\n`
  }
  if (name === 'song-full') {
    return `{title: Música com refrão}\n{duration: 03:00}\n{tempo: 120}\n{time: 4/4}\n{key: C}\n\n{c:Verso}\n[C]Linha da cifra com acordes\n\n{x_titan_score: src=${JSON.stringify(fullSongUrl)} track=5 start=1 name="Pauta da música"}\n`
  }
  if (name === 'alphatex') {
    return `${raw}\n\n{x_titan_start_of_score: format=alphatex name="Riff alphaTex"}\n\\tempo 92\n:8 5.3 7.3 { b (0 4) } 7.3 5.3 :4 7.3 5.3 | 5.2 { sl } 7.2 :4 5.2 :2 3.2\n{x_titan_end_of_score}\n`
  }
  if (name === 'alphatex-erro') {
    return `${raw}\n\n{x_titan_start_of_score: format=alphatex name="Riff quebrado"}\n0.6\n0.99\n{x_titan_end_of_score}\n`
  }
  if (name === 'song-excerpt') {
    return `{title: Solo do refrão}\n{duration: 03:00}\n{tempo: 120}\n{time: 4/4}\n{key: C}\n\n{c:Verso}\n[C]Linha da cifra com acordes\n\n{x_titan_score: src=${JSON.stringify(fullSongUrl)} track=5 start=46 end=53 name="Solo do refrão"}\n`
  }
  if (name === 'song-excerpt-t1') {
    return `{title: Solo do refrão}\n{duration: 03:00}\n{tempo: 120}\n{time: 4/4}\n{key: C}\n\n{c:Verso}\n[C]Linha da cifra com acordes\n\n{x_titan_score: src=${JSON.stringify(fullSongUrl)} track=1 start=46 end=53 name="Solo do refrão"}\n`
  }
  if (name && name !== '084') {
    const hit = Object.entries(catalog).find(([k]) => k.endsWith(`/${name}`) || k.endsWith(`/${name}.cho`))
    if (hit) return String(hit[1])
  }
  /** Scroll is gated on `{duration:}`. The default fixture has none; the harness adds one so layout tests can still roll. */
  return `{duration: 04:26}\n${raw}`
}
function stampAudio(cho: string, slot = 0): string {
  const mode = q.get('audio')
  if (!mode) return cho
  if (mode === 'faixas') {
    const files = [refAudio, refPlayback]
    const groups: Array<[string, string[]]> = [
      ['Referência', ['Cantado', 'Playback']],
      ['Com guia', ['Piano', 'Violão', 'Contrabaixo', 'Bateria']],
      ['Só instrumento', ['Piano', 'Violão', 'Contrabaixo', 'Bateria']],
    ]
    let n = 0
    const faixas = groups.flatMap(([group, names]) =>
      names.map((name) => {
        const url = `${files[n % files.length]}?t=${n}`
        n += 1
        return { group, name, url }
      }),
    )
    const next = setAudioTracks(cho, faixas)
    if (q.get('capa') === '0') return next
    return setAudioArt(next, { url: refArt, width: AUDIO_ART_MEDIA_PX, height: AUDIO_ART_MEDIA_PX })
  }
  const alt = slot % 2 === 1
  let next = cho
  if (mode === '1' || mode === 'ambos' || mode === 'cantado' || mode === 'sung') {
    next = setAudioUrl(next, alt ? refPlayback : refAudio, 'sung')
  }
  if (mode === '1' || mode === 'ambos' || mode === 'playback') {
    next = setAudioUrl(next, alt ? refAudio : refPlayback, 'playback')
  }
  if (q.get('capa') === '0') return next
  return setAudioArt(next, { url: refArt, width: AUDIO_ART_MEDIA_PX, height: AUDIO_ART_MEDIA_PX })
}
const source = stampAudio(pickSource())
/** `?strum=1` appends a reader batida so the dock can cover the Ouvir bar. */
const sourceWithStrum =
  q.get('strum') === '1' && !source.includes('x_titan_strum')
    ? `${source}\n{x_titan_strum:bpm=75; meter=6/8; grid=12; label=Padrão; pat=DdUu DdUu DdUu}\n`
    : source
const fitDefault = q.get('fit') !== '0'
const capoQ = q.get('capo')
const initialCapo = capoQ != null && capoQ !== '' ? Math.max(0, Math.min(9, Number(capoQ))) : undefined
const dualQ = q.get('dual')
const initialDual = dualQ === '0' ? false : dualQ === '1' ? true : undefined
const editQ = q.get('editMode')
const editMode = ref<'none' | 'local' | 'persisted'>(
  editQ === 'none' || editQ === 'local' || editQ === 'persisted' ? editQ : 'persisted',
)
const defaultAudioArt =
  q.get('artDefault') === '1'
    ? { url: refArt, width: AUDIO_ART_MEDIA_PX, height: AUDIO_ART_MEDIA_PX }
    : undefined
/** `?gp=1` enables the Guitar Pro / MusicXML insert, kept in memory. */
const storedScores = new Map<string, string>()
const uploadScore =
  q.get('gp') === '1'
    ? async (file: File) => {
        const ref = `stored/${file.name}`
        storedScores.set(ref, URL.createObjectURL(file))
        return { ref }
      }
    : undefined
const resolveScore = (src: string) => storedScores.get(src) ?? src
const fonts = ref('fallback')
async function loadFonts() {
  await Promise.all([import('@fontsource/figtree/400.css'), import('@fontsource/sora/400.css'), import('@fontsource/space-mono/700.css')])
  await Promise.all([document.fonts.load('18px Figtree'), document.fonts.load('18px Sora'), document.fonts.load('700 22px "Space Mono"')])
  fonts.value = 'loaded'
}
/**
 * `?ficha=1` is a real host page: blocks above and below the chart, and a
 * 100dvh frame in the flow. Default is the standalone page.
 */
const ficha = q.get('ficha') === '1'
const lista = q.get('lista')
const songs = computed(() => {
  if (lista === 'busca') {
    // Search only appears above 10 songs — enough real fixtures for the keyboard overlay test.
    return Object.entries(catalog)
      .slice(0, 12)
      .map(([path, cho], i) => ({
        id: `s${i}`,
        title: path.split('/').pop()?.replace(/\.cho$/, '') ?? `Música ${i + 1}`,
        source: stampAudio(String(cho), i),
      }))
  }
  if (lista === '1') {
    const program = [
      { id: 'o-rei', title: '082 - O Rei vem vindo', source: stampAudio(oRei, 0) },
      { id: 'jesus', title: 'Jesus, Tu És a minha vida', source: stampAudio(jesus, 1) },
    ]
    if (q.get('chart') === 'song-score') {
      program.unshift({ id: 'song-score', title: 'Música com pauta', source: pickSource() })
    }
    return program
  }
  return undefined
})
const theme = ref<'auto' | 'light' | 'dark'>('light')
const themeControl = ref<'host' | 'preference'>('host')
const lensQ = q.get('lens')
const lens: Lens =
  lensQ === 'letra' || lensQ === 'nashville' || lensQ === 'none' ? lensQ : 'none'
const hideComments = q.get('comentarios') === '0'
const zonas = q.get('zonas') === '1'
</script>
<template>
  <div
    id="host"
    :data-ficha="ficha ? '1' : '0'"
    :style="ficha
      ? 'font-family:Arial,sans-serif;height:100%;overflow-y:auto;scroll-snap-type:y proximity;background:#eef1f5'
      : 'font-family:Arial,sans-serif;height:100%;display:flex;flex-direction:column'"
  >
    <div
      v-if="ficha"
      id="host-above"
      style="padding:20px 16px;background:#fff;border-bottom:1px solid #ddd;min-height:280px"
    >
      <p id="host-nav" style="margin:0 0 12px;font-size:22px;font-weight:700">Ficha da música</p>
      <p style="margin:0 0 12px;color:#555;line-height:1.5">
        Letra, vídeo, avisos da banda e o restante do artigo da ficha. Isto não
        é um header: ocupa mais de uma tela no celular, e a cifra vem depois.
      </p>
      <p style="margin:0;color:#555;line-height:1.5">
        Mais um bloco acima — tom da reunião, escala, observações de arranjo —
        para o teste ver o chart nascer abaixo da dobra.
      </p>
    </div>
    <div
      id="host-tools"
      :style="ficha
        ? 'box-sizing:border-box;padding:12px 16px;background:#1a1d26;color:#fff;display:flex;align-items:center;gap:8px;flex-wrap:wrap'
        : 'flex:none;height:28px;overflow:hidden;display:flex;align-items:center;gap:6px;padding:0 8px;box-sizing:border-box'"
    >
      <button id="load-fonts" @click="loadFonts">Load fonts</button>
      <span id="fonts-state">{{ fonts }}</span>
      <select id="host-modes" v-model="editMode"><option>persisted</option><option>local</option><option>none</option></select>
      <select id="host-theme" v-model="theme"><option>light</option><option>dark</option><option>auto</option></select>
      <select id="host-control" v-model="themeControl"><option>host</option><option>preference</option></select>
    </div>
    <div
      id="host-frame"
      :style="ficha
        ? 'height:100dvh;min-height:560px;overflow:hidden;scroll-snap-align:start'
        : 'flex:1;min-height:0;position:relative'"
    >
      <TitanChordpro
        :source="sourceWithStrum"
        :songs="songs"
        :theme="theme"
        :theme-control="themeControl"
        :lens="lens"
        :hide-comments="hideComments"
        :auto-hide="autoHide"
        :edit-mode="editMode"
        :fit-default="fitDefault"
        :upload-score="uploadScore"
        :resolve-score="resolveScore"
        :initial-capo="initialCapo"
        :initial-dual="initialDual"
        :default-audio-art="defaultAudioArt"
        :capabilities="{ debugSwipe: zonas }"
        song-id="sda-86"
      />
    </div>
    <div
      v-if="ficha"
      id="host-below"
      style="padding:24px 16px;background:#fff;border-top:1px solid #ddd;min-height:420px"
    >
      <p style="margin:0 0 8px;font-weight:700">Arquivos e histórico</p>
      <p style="margin:0;color:#555;line-height:1.5">
        Conteúdo abaixo da cifra: partituras, áudio, quem alterou, escalas.
        A ficha continua depois que a cifra termina.
      </p>
    </div>
  </div>
</template>
