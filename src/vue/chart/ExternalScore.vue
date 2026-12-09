<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { isAlphaTexScore, isScoreReference, readAlphaTexScore, readScoreReference, resolveScoreSource, scoreAutoScale } from '@henryavila/titan-chordpro-ui'
import type { model } from '@coderline/alphatab'
import type { ScoreReference } from '@henryavila/titan-chordpro-ui'
import { drawNotation, type NotationSystem } from './notation-renderer'
import { excerptTrack, hasTab, loadAlphaTex, loadNotation, playOrder } from './notation-loader'
import type { ScoreTrack } from './body/score-host'
import { useTabRhythm } from '../use/useTabRhythm'
import { useNoteNames } from '../use/useNoteNames'
import { useScoreDisplay, type ScoreDisplay } from '../use/useScoreDisplay'
import { useScorePlayback, scorePlaybackUnsupported } from '../use/useScorePlayback'
import { useScoreAudioExport } from './use-score-audio-export'
import ScoreZoom from './ScoreZoom.vue'
import ScoreOptionsMenu from './ScoreOptionsMenu.vue'
import ScorePlayerBar from './ScorePlayerBar.vue'
import { downloadScoreFile } from './download-score'
import { systemPlays, systemSeconds, barAt, timingFromScore, type ScoreTiming } from './score-timing'
import type { NoteNameFormat } from '../public'

const props = withDefaults(
  defineProps<{
    text: string
    blockGap: string
    canEdit?: boolean
    hideTitle?: boolean
    /** Editor preview always shows the authored default. */
    preview?: boolean
    preferredView?: 'tab' | 'score'
    theme?: 'light' | 'dark'
    noteNameFormat?: NoteNameFormat
    resolveScore?: (src: string) => string
    /** Whole-song staff. The page is the partitura; TAB stays in the chart. */
    lockScore?: boolean
    /** Excerpt layouts, remembered per song and excerpt. Screen only. */
    preferredExtraTracks?: number[]
    preferredSingleLine?: boolean
    preferredFileBreak?: boolean
    /** Chart transposition in semitones (view mode; 0 in edit). The staff follows; TAB keeps the file's frets. */
    transpose?: number
    /** Spelling of the transposed key at the tritone (6 sharps or 6 flats). */
    flats?: boolean
    /** Controlled zoom. Omit it and the card keeps its own. 0 is automatic. */
    zoom?: number
    /** Host switch for the Ouvir bar (`capabilities.player`). On unless `false`. */
    canListen?: boolean
    /** Linear page time in seconds (`progress × total`). The band follows it. */
    playhead?: number
  }>(),
  { canListen: true },
)
const emit = defineEmits<{
  editScore: []
  viewChange: [view: 'tab' | 'score']
  layoutChange: [patch: { extraTracks?: number[]; singleLine?: boolean; fileBreak?: boolean }]
  'update:zoom': [value: number]
  timing: [payload: ScoreTiming]
}>()
const host = ref<HTMLElement | null>(null)
const preference = useTabRhythm()
const noteNames = useNoteNames()
const display = useScoreDisplay()
const localView = ref<'tab' | 'score'>('tab')
const view = computed<'tab' | 'score'>({
  get: () => {
    if (props.lockScore) return 'score'
    const requested = props.preview || props.canEdit ? localView.value : props.preferredView ?? localView.value
    return requested === 'tab' && !tabAvailable.value ? 'score' : requested
  },
  set: next => {
    localView.value = next
    if (!props.preview && !props.canEdit) emit('viewChange', next)
  },
})
const tabAvailable = ref(false)
/** The stored preference only takes effect when the file has TAB. */
const combinedEffective = computed(() => display.value.value.combined && tabAvailable.value)
/** Excerpt layouts, remembered per song and excerpt. Screen only; the PDF keeps the TAB/Partitura choice. */
const extraTracks = ref<number[]>([...(props.preferredExtraTracks ?? [])])
const singleLine = ref(!!props.preferredSingleLine)
const fileBreak = ref(!!props.preferredFileBreak)
const trackList = ref<ScoreTrack[]>([])
const referenceTrack = ref(1)
function cleanExtras(list: readonly number[]): number[] {
  const count = trackList.value.length || null
  return [...new Set(list)]
    .filter(n => Number.isSafeInteger(n) && n >= 1 && (count === null || n <= count) && n !== referenceTrack.value)
    .sort((a, b) => a - b)
}
function setExtraTracks(next: readonly number[]) {
  extraTracks.value = cleanExtras(next)
  emit('layoutChange', { extraTracks: [...extraTracks.value] })
}
function toggleExtraTrack(index: number) {
  if (index === referenceTrack.value) return
  setExtraTracks(extraTracks.value.includes(index) ? extraTracks.value.filter(n => n !== index) : [...extraTracks.value, index])
}
function setSingleLine(next: boolean) {
  singleLine.value = next
  if (next) fileBreak.value = false
  emit('layoutChange', { singleLine: singleLine.value, fileBreak: fileBreak.value })
}
function setFileBreak(next: boolean) {
  fileBreak.value = next
  if (next) singleLine.value = false
  emit('layoutChange', { singleLine: singleLine.value, fileBreak: fileBreak.value })
}
const error = ref('')
const downloadError = ref('')
const downloading = ref(false)
const loading = ref(true)
/** The excerpt bytes parsed into a score with no load error (menu + player gate). */
const hasScore = ref(false)
const fileBytes = ref<Uint8Array | null>(null)
const fileType = ref('')
const isAlphaTex = computed(() => isAlphaTexScore(props.text))
const label = computed(() => {
  if (isAlphaTex.value) return readAlphaTexScore(props.text)?.name ?? 'Solo'
  try { return readScoreReference(props.text)?.name ?? 'Solo' } catch { return 'Solo' }
})
const localZoom = ref(0) // 0 = automatic
const zoom = computed({
  get: () => (props.zoom === undefined ? localZoom.value : props.zoom),
  set: (next: number) => {
    localZoom.value = next
    emit('update:zoom', next)
  },
})
const scale = ref(1.1)
const resolvedUrl = computed(() => {
  if (!isScoreReference(props.text)) return ''
  try {
    const reference = readScoreReference(props.text)
    return reference ? (props.resolveScore?.(reference.src) ?? reference.src) : ''
  } catch { return '' }
})
const zoomLabel = computed(() => `${Math.round(scoreAutoScale(host.value?.clientWidth || 320) * 100)}%`)
/** Layout actually drawn: single-line scrolling, the file's breaks, or automatic. */
const layoutName = computed(() =>
  !props.preview && !props.lockScore && singleLine.value ? 'single-line'
    : !props.preview && fileBreak.value ? 'file-break' : undefined)
const originalKeyNote = computed(() => !loading.value && !error.value && (props.transpose ?? 0) !== 0 && (view.value === 'tab' || combinedEffective.value))
const noteLaneHeight = (system: NotationSystem) => `${(system.noteNames.reduce((max, name) => Math.max(max, name.row), 0) + 1) * 20}px`
/** Master bar (1-based) holding the linear playhead, or -1 at/below the top. */
const currentMasterBar = computed(() => {
  if (!props.lockScore) return -1
  const t = props.playhead ?? 0
  const excerpt = barAt(barSeconds, t)
  if (excerpt < 0 || !reference) return -1
  return reference.start + excerpt
})
function bandFor(system: NotationSystem): { left: number; width: number } | null {
  if (!props.lockScore) return null
  const master = currentMasterBar.value
  if (master < system.first || master > system.last) return null
  const bar = system.bars.find((b) => b.index === master)
  if (!bar || !(bar.w > 0)) return null
  return { left: bar.x, width: bar.w }
}
type CaptionItem = { x: number; text: string; kind: 'plays' | 'marker'; row: number; width: number }
/** Plays + section markers share one caption lane, wrapped into rows like note names. */
function captionsFor(system: NotationSystem): { items: CaptionItem[]; height: string } | null {
  if (!props.lockScore || !system.markers.length) return null
  const ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (ctx) ctx.font = '600 11px sans-serif'
  const measure = (text: string) => ctx?.measureText(text).width ?? text.length * 7
  const raw: Array<{ x: number; text: string; kind: 'plays' | 'marker' }> = []
  if (system.plays && system.plays > 1) raw.push({ x: 0, text: `Toca ${system.plays}×`, kind: 'plays' })
  for (const marker of system.markers) raw.push({ x: marker.x, text: marker.text, kind: 'marker' })
  raw.sort((a, b) => a.x - b.x)
  const items: CaptionItem[] = []
  const rowEnds: number[] = []
  for (const entry of raw) {
    const width = measure(entry.text)
    const left = Math.max(0, Math.min(entry.x, Math.max(0, system.width - width)))
    let row = rowEnds.findIndex((end) => left >= end + 4)
    if (row < 0) { row = rowEnds.length; rowEnds.push(0) }
    items.push({ ...entry, x: left, row, width })
    rowEnds[row] = left + width
  }
  return { items, height: `${Math.max(1, rowEnds.length) * 20}px` }
}
let score: model.Score | null = null
let reference: ScoreReference | null = null
let barSeconds: number[] = []
let barPlays: number[] = []
let published: ScoreTiming | null = null
const systems = ref<NotationSystem[]>([])
let drawing = 0
function publishTiming() {
  if (published) emit('timing', published)
}
let observer: ResizeObserver | null = null
let abort: AbortController | null = null
let generation = 0
let disposed = false
let resizeFrame = 0
let lastWidth = 0
async function redraw() {
  if (!score || !reference || !host.value || host.value.clientWidth <= 0) return
  const ticket = ++drawing
  const song = generation
  const colors = getComputedStyle(host.value)
  const value = (key: string, fallback: string) => colors.getPropertyValue(key).trim() || fallback
  scale.value = zoom.value || scoreAutoScale(host.value.clientWidth)
  try {
    const rendered = await drawNotation(score, reference, {
      mode: view.value, rhythm: props.preview ? reference.rhythm : preference.value.value ?? reference.rhythm, width: host.value.clientWidth || 320, scale: scale.value,
      noteNames: !props.preview && noteNames.value.value, noteNameFormat: props.noteNameFormat,
      transpose: props.transpose ?? 0, flats: props.flats === true,
      combined: !props.preview && combinedEffective.value,
      songBook: !props.preview && display.value.value.songBook,
      slash: !props.preview && display.value.value.slash,
      chordDiagrams: !props.preview && display.value.value.chordDiagrams,
      extraTracks: !props.preview ? extraTracks.value : [],
      singleLine: !props.preview && !props.lockScore && singleLine.value,
      fileBreak: !props.preview && fileBreak.value,
      palette: { ink: value('--text', '#13161d'), secondary: value('--text', '#13161d'),
        line: value('--muted', '#737b88'), accent: value('--chord', '#17713c') },
    })
    if (disposed || ticket !== drawing || song !== generation) return
    systems.value = reference
      ? rendered.map((system) => ({
          ...system,
          seconds: systemSeconds(barSeconds, reference!.start, system.first, system.last),
          plays: systemPlays(barPlays, reference!.start, system.first, system.last),
        }))
      : rendered
    error.value = ''
    loading.value = false
    publishTiming()
  } catch (e) {
    if (disposed || ticket !== drawing || song !== generation) return
    error.value = e instanceof Error ? e.message : 'Não foi possível desenhar este solo.'
    loading.value = false
    publishTiming()
  }
}

async function load() {
  const ticket = ++generation
  abort?.abort()
  score = null
  reference = null
  barSeconds = []
  barPlays = []
  published = null
  systems.value = []
  error.value = ''
  downloadError.value = ''
  fileBytes.value = null
  fileType.value = ''
  loading.value = true
  hasScore.value = false
  playback.excerptReloading()
  const controller = new AbortController()
  abort = controller
  try {
    const source = resolveScoreSource(props.text)
    reference = source.reference
    let loaded: model.Score
    if (source.kind === 'alphatex') {
      loaded = await loadAlphaTex(source.body)
      if (disposed || ticket !== generation || !host.value) return
    } else {
      const url = resolvedUrl.value
      const parsedUrl = new URL(url, document.baseURI)
      if (!['http:', 'https:', 'blob:'].includes(parsedUrl.protocol)) throw new Error('Use um endereço HTTP ou HTTPS para o arquivo.')
      const response = await fetch(parsedUrl.href, { signal: controller.signal })
      if (!response.ok) throw new Error('Não foi possível abrir o arquivo do solo.')
      const buffer = new Uint8Array(await response.arrayBuffer())
      if (disposed || ticket !== generation) return
      fileBytes.value = buffer
      fileType.value = response.headers.get('content-type') ?? ''
      loaded = await loadNotation(buffer)
      if (disposed || ticket !== generation || !host.value) return
      const timing = timingFromScore(loaded, props.text, reference.start, reference.end, await playOrder(loaded))
      if (disposed || ticket !== generation || !host.value) return
      barSeconds = timing.seconds
      barPlays = timing.plays
      published = timing
    }
    score = loaded
    // A fresh excerpt for an open bar: hold ▶ busy only until here, then play.
    hasScore.value = true
    playback.excerptReady()
    const track = excerptTrack(score, reference.track, reference.start, reference.end)
    tabAvailable.value = hasTab(track)
    referenceTrack.value = reference.track
    trackList.value = (loaded.tracks ?? []).map((t, i) => ({ index: i + 1, name: t.name?.trim() || `Faixa ${i + 1}` }))
    if (!props.preview) {
      extraTracks.value = cleanExtras(props.preferredExtraTracks ?? extraTracks.value)
      singleLine.value = !!props.preferredSingleLine
      fileBreak.value = !!props.preferredFileBreak && !props.preferredSingleLine
    }
    scale.value = zoom.value || scoreAutoScale(host.value.clientWidth)
    await redraw()

  } catch (e) {
    if (disposed || ticket !== generation) return
    error.value = e instanceof Error ? e.message : 'Não foi possível abrir o solo.'
    loading.value = false
    // No excerpt, no player: drop a bar left busy by the reload.
    hasScore.value = false
    playback.close()
  }
}
async function onDownload() {
  if (downloading.value) return
  downloading.value = true
  downloadError.value = ''
  try {
    await downloadScoreFile({
      text: props.text,
      resolveScore: props.resolveScore,
      bytes: fileBytes.value,
      contentType: fileType.value,
    })
  } catch (e) {
    downloadError.value = e instanceof Error ? e.message : 'Não foi possível baixar o arquivo.'
  } finally {
    downloading.value = false
  }
}
watch([() => props.text, resolvedUrl], () => { localView.value = 'tab'; load() })
watch([view, zoom, preference.value, noteNames.value, display.value, extraTracks, singleLine, fileBreak, tabAvailable, () => props.theme, () => props.noteNameFormat, () => props.transpose, () => props.flats, () => props.lockScore, () => props.preview], redraw, { flush: 'post' })
watch([() => props.preferredExtraTracks, () => props.preferredSingleLine, () => props.preferredFileBreak], () => {
  extraTracks.value = cleanExtras(props.preferredExtraTracks ?? [])
  singleLine.value = !!props.preferredSingleLine
  fileBreak.value = !!props.preferredFileBreak && !props.preferredSingleLine
}, { flush: 'post' })
onMounted(() => {
  load()
  observer = new ResizeObserver(() => {
    const width = host.value?.clientWidth ?? 0
    if (width === lastWidth) return
    lastWidth = width
    cancelAnimationFrame(resizeFrame)
    resizeFrame = requestAnimationFrame(() => {
      redraw()
    })
  })
  if (host.value) observer.observe(host.value)
})
onUnmounted(() => { disposed = true; cancelAnimationFrame(resizeFrame); generation++; abort?.abort(); observer?.disconnect(); drawing++ })

const audioExport = useScoreAudioExport({
  getScore: () => score,
  getTrack: () => reference?.track ?? 1,
  getStart: () => reference?.start ?? 1,
  getEnd: () => reference?.end,
  getTranspose: () => props.transpose ?? 0,
  getName: () => label.value,
})
const rhythm = computed(() => preference.value.value ?? 'default')
const playback = useScorePlayback({
  getScore: () => score,
  getTrack: () => reference?.track ?? 1,
  getStart: () => reference?.start ?? 1,
  getEnd: () => reference?.end,
  getTranspose: () => props.transpose ?? 0,
})
/** The ⋯ menu offers Ouvir only on a loaded excerpt in view mode. */
const menuCanListen = computed(
  () =>
    (props.canListen ?? true) &&
    !props.preview &&
    !props.canEdit &&
    !props.lockScore &&
    !scorePlaybackUnsupported.value &&
    hasScore.value &&
    !error.value,
)
watch(
  [() => props.preview, () => props.canEdit],
  ([preview, editing]) => {
    if (preview || editing) playback.close()
  },
)
defineExpose({
  view,
  tabAvailable,
  zoom,
  zoomLabel,
  downloading,
  download: onDownload,
  fileBytes,
  fileType,
  rhythm,
  setRhythm: preference.set,
  noteNamesOn: computed(() => !!noteNames.value.value),
  setNoteNames: (value: boolean) => noteNames.set(value),
  display: computed(() => ({ ...display.value.value })),
  setDisplay: (patch: Partial<ScoreDisplay>) => display.set(patch),
  tracks: computed(() => trackList.value),
  referenceTrack,
  extraTracks: computed(() => [...extraTracks.value]),
  toggleExtraTrack,
  singleLine: computed(() => singleLine.value),
  setSingleLine,
  fileBreak: computed(() => fileBreak.value),
  setFileBreak,
  canListen: menuCanListen,
  openListen: playback.open,
  audioBusy: audioExport.audioBusy,
  audioError: audioExport.audioError,
  downloadExcerptAudio: audioExport.downloadAudio,
})
</script>

<template>
  <figure class="titan-chordpro-figure titan-chordpro-external-score" data-external-score :style="{ margin: `0 0 ${blockGap}` }">
    <figcaption v-if="preview || !hideTitle" class="titan-chordpro-figure-cap">
      <div v-if="!preview" class="titan-chordpro-score-heading">
        <span class="titan-chordpro-figure-kind">{{ label }}</span>
        <ScoreOptionsMenu
          :label="label"
          :view="view"
          :tab-available="tabAvailable"
          :rhythm="rhythm"
          :note-names="!!noteNames.value.value"
          :display="display.value.value"
          :tracks="trackList"
          :reference-track="referenceTrack"
          :extra-tracks="extraTracks"
          :single-line="singleLine"
          :file-break="fileBreak"
          :lock-score="lockScore"
          :zoom="zoom"
          :zoom-label="zoomLabel"
          :downloading="downloading"
          :can-edit="canEdit"
          :can-listen="menuCanListen"
          :audio-busy="audioExport.audioBusy.value"
          :audio-error="audioExport.audioError.value"
          :text="text"
          :resolve-score="resolveScore"
          :bytes="fileBytes"
          :file-type="fileType"
          @view="view = $event"
          @rhythm="preference.set"
          @notes="noteNames.set"
          @display="display.set"
          @toggle-extra="toggleExtraTrack"
          @single-line="setSingleLine"
          @file-break="setFileBreak"
          @zoom="zoom = $event"
          @adjust="emit('editScore')"
          @listen="playback.open"
          @download-audio="audioExport.downloadAudio"
        />
      </div>
      <div v-else class="titan-chordpro-score-controls">
        <button v-for="option in (['tab', 'score'] as const)" :key="option" type="button" class="titan-chordpro-figure-btn"
          :disabled="option === 'tab' && !tabAvailable" :aria-pressed="view === option" @click="view = option">
          {{ option === 'tab' ? 'TAB' : 'Partitura' }}
        </button>
        <ScoreZoom v-model="zoom" :automatic-label="zoomLabel" />
      </div>
    </figcaption>
    <ScorePlayerBar
      v-if="playback.barOpen.value"
      :loading="playback.loading.value"
      :playing="playback.playing.value"
      :failed="playback.failed.value"
      :speed="playback.speed.value"
      :loop="playback.loop.value"
      :count-in="playback.countIn.value"
      :state="playback.state.value"
      :set-bar-el="playback.setBarEl"
      @toggle="playback.togglePlay"
      @speed="playback.setSpeed"
      @loop="playback.setLoop"
      @count-in="playback.setCountIn"
      @close="playback.close"
    />
    <p v-if="loading && !error" role="status">{{ lockScore ? 'Abrindo partitura…' : 'Abrindo solo…' }}</p>
    <p v-if="error" role="alert">{{ error }}<template v-if="!isAlphaTex"> <button type="button" @click="load">Tentar novamente</button></template></p>
    <p v-if="downloadError" role="alert">{{ downloadError }}</p>
    <p v-else-if="!loading && !tabAvailable && !lockScore">{{ isAlphaTex ? 'Esta notação não traz posições nas cordas para exibir TAB.' : 'Este arquivo não traz posições nas cordas para exibir TAB.' }}</p>
    <p v-if="originalKeyNote">TAB no tom original</p>
    <div class="titan-chordpro-notation-paper"><div ref="host" class="titan-chordpro-notation-systems" :data-layout="layoutName">
      <div v-for="(system, i) in systems" :key="i" class="titan-chordpro-notation-system"
        :data-first-bar="system.first" :data-last-bar="system.last"
        :data-score-system="lockScore ? '' : undefined"
        :data-score-seconds="lockScore && system.seconds ? system.seconds : undefined"
        :data-score-plays="lockScore && system.plays && system.plays > 1 ? system.plays : undefined" :style="{ width: `${system.width}px` }">
        <p v-if="lockScore && system.plays && system.plays > 1 && !system.markers.length" class="titan-chordpro-score-plays">Toca {{ system.plays }}×</p>
        <div v-else-if="lockScore && system.markers.length" class="titan-chordpro-score-captions"
          :style="{ width: `${system.width}px`, height: captionsFor(system)?.height ?? '20px' }">
          <span v-for="(caption, c) in captionsFor(system)?.items ?? []" :key="c"
            :class="caption.kind === 'plays' ? 'titan-chordpro-score-plays' : 'titan-chordpro-score-marker'"
            :style="{ left: `${caption.x}px`, top: `${caption.row * 20}px` }">{{ caption.text }}</span>
        </div>
        <div v-if="noteNames.value.value && !preview && system.noteNames.length" class="titan-chordpro-note-names"
          :style="{ width: `${system.width}px`, height: noteLaneHeight(system) }" :aria-label="view === 'tab' ? 'Notas da TAB' : 'Notas da partitura'">
          <span v-for="(name, n) in system.noteNames" :key="n" class="titan-chordpro-note-name" :style="{ left: `${name.x}px`, top: `${name.row * 20}px` }">{{ name.text }}</span>
        </div>
        <div v-if="lockScore && bandFor(system)" class="titan-chordpro-notation-staff">
          <div class="titan-chordpro-score-band" data-score-band :style="{ left: `${bandFor(system)!.left}px`, width: `${bandFor(system)!.width}px` }" />
          <div class="titan-chordpro-notation-drawing" v-html="system.content" />
        </div>
        <div v-else v-html="system.content" />
      </div>
    </div></div>
  </figure>
</template>
