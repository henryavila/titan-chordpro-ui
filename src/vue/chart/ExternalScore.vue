<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { isAlphaTexScore, isScoreReference, readAlphaTexScore, readScoreReference, resolveScoreSource, scoreAutoScale } from '@henryavila/titan-chordpro-ui'
import type { model } from '@coderline/alphatab'
import type { ScoreReference } from '@henryavila/titan-chordpro-ui'
import { drawNotation, type NotationSystem } from './notation-renderer'
import { excerptTrack, hasTab, loadAlphaTex, loadNotation, playOrder, scoreHasRecording } from './notation-loader'
import type { ScoreTrack } from './body/score-host'
import { useTabRhythm } from '../use/useTabRhythm'
import { useNoteNames } from '../use/useNoteNames'
import { useScoreDisplay, type ScoreDisplay } from '../use/useScoreDisplay'
import { useScorePlayback, scorePlaybackUnsupported } from '../use/useScorePlayback'
import { songListenPlaying } from '../use/useScoreReading'
import { useScoreAudioExport } from './use-score-audio-export'
import ScoreZoom from './ScoreZoom.vue'
import ScoreOptionsMenu from './ScoreOptionsMenu.vue'
import ScorePlayerBar from './ScorePlayerBar.vue'
import { downloadScoreFile } from './download-score'
import { systemPlays, systemSeconds, timingFromScore, type ScoreTiming } from './score-timing'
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
    /** Excerpt bar under the score clock (integer), 0-based; -1 before the top. */
    bar?: number
    /** Whole click beats played (integer, monotonic); the band's musical position. */
    beat?: number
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
/** Master bar (1-based) holding the score clock, or -1 at/below the top. */
const currentMasterBar = computed(() => {
  if (!props.lockScore) return -1
  // While Ouvir is open the strip and markers follow the player, not Rolar;
  // closing the bar drops the cursor and hands them back to the Rolar clock.
  if (playback.barOpen.value && playback.cursorBar.value > 0) return playback.cursorBar.value
  const excerpt = props.bar ?? -1
  if (excerpt < 0 || excerpt >= barSeconds.value.length || !reference) return -1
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
const barSeconds = ref<number[]>([])
let barPlays: number[] = []
let published: ScoreTiming | null = null
const systems = ref<NotationSystem[]>([])
/** Paper scroller (sideways in "Uma linha só"); the cursor keeps it following. */
const paper = ref<HTMLElement | null>(null)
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
          seconds: systemSeconds(barSeconds.value, reference!.start, system.first, system.last),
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
  barSeconds.value = []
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
      barSeconds.value = timing.seconds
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
  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', markUserScroll, { capture: true, passive: true })
    window.addEventListener('touchstart', markUserScroll, { capture: true, passive: true })
    window.addEventListener('wheel', markUserScrollIntent, { capture: true, passive: true })
    window.addEventListener('touchmove', markUserScrollIntent, { capture: true, passive: true })
  }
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
onUnmounted(() => { disposed = true; cancelAnimationFrame(resizeFrame); generation++; abort?.abort(); observer?.disconnect(); drawing++
  if (listenOwned) { songListenPlaying.value = false; listenOwned = false }
  if (typeof window !== 'undefined') {
    window.removeEventListener('scroll', markUserScroll, { capture: true })
    window.removeEventListener('touchstart', markUserScroll, { capture: true })
    window.removeEventListener('wheel', markUserScrollIntent, { capture: true })
    window.removeEventListener('touchmove', markUserScrollIntent, { capture: true })
  }
})

const audioExport = useScoreAudioExport({
  getScore: () => score,
  getTrack: () => reference?.track ?? 1,
  getStart: () => reference?.start ?? 1,
  getEnd: () => reference?.end,
  getTranspose: () => props.transpose ?? 0,
  getName: () => label.value,
})
const rhythm = computed(() => preference.value.value ?? 'default')
/** The loaded file carries its own recording with sync points (Gravação). */
const hasRecording = computed(() => hasScore.value && score !== null && scoreHasRecording(score))
const playback = useScorePlayback(
  {
    getScore: () => score,
    getTrack: () => reference?.track ?? 1,
    getStart: () => reference?.start ?? 1,
    getEnd: () => reference?.end,
    getTranspose: () => props.transpose ?? 0,
    getHasRecording: () => hasRecording.value,
  },
  { wholeSong: () => props.lockScore === true },
)
/** Beat under the Ouvir cursor, resolved to its drawn system and x. */
const cursorPos = computed(() => {
  const key = playback.cursorKey.value
  if (!playback.barOpen.value || !key) return null
  for (let i = 0; i < systems.value.length; i++) {
    const beat = systems.value[i]!.beats.find((entry) => entry.key === key)
    if (beat) return { system: i, x: beat.x, key }
  }
  return null
})
/** Visible beat bounds while the bar is open, so taps and tests can find them. */
const listenBeats = computed(() =>
  playback.barOpen.value
    ? JSON.stringify(
        systems.value.flatMap((system, s) =>
          system.beats.map((beat) => ({ s, x: Math.round(beat.x * 10) / 10, key: beat.key })),
        ),
      )
    : undefined,
)

/** Tapping a drawn beat previews it (paused) or seeks to it (playing). */
function onNotationTap(event: MouseEvent): void {
  if (!playback.barOpen.value) return
  const target = event.target as HTMLElement | null
  const systemEl = target?.closest?.('.titan-chordpro-notation-system') as HTMLElement | null
  const systemsEl = host.value
  if (!systemEl || !systemsEl) return
  const index = [...systemsEl.children].indexOf(systemEl)
  const beats = systems.value[index]?.beats
  if (!beats?.length) return
  const x = event.clientX - systemEl.getBoundingClientRect().left
  let best = beats[0]!
  for (const beat of beats) if (Math.abs(beat.x - x) < Math.abs(best.x - x)) best = beat
  void playback.tapBeat(best.key)
}

let lastUserScroll = 0
let programmaticUntil = 0
/**
 * ALPHATAB-L4 fix 6: one 3 s hand-scroll hold for every follow path.
 * `followCursor` (card scroller) and `followPage` (whole-song page) share
 * this constant, so a cursor change at 2.5 s still holds while 3.1 s follows.
 */
const FOLLOW_HOLD_MS = 3000
/** Last target the follow asked for: the cursor advances every beat, so a
 * target that barely moved must not restart the in-flight smooth scroll. */
let followTarget = -1
function markUserScroll(): void {
  if (Date.now() < programmaticUntil) return
  lastUserScroll = Date.now()
}
/** Wheel and touch drags are always the musician's hand, never a smooth follow. */
function markUserScrollIntent(): void {
  lastUserScroll = Date.now()
}
/** Keep the cursor visible: follow it in the card scroller; page-scroll only when it leaves the viewport. */
function followCursor(): void {
  const pos = cursorPos.value
  const paperEl = paper.value
  if (!pos || !paperEl || typeof document === 'undefined' || document.hidden) return
  const cursorEl = paperEl.querySelector('[data-listen-cursor]')
  const systemEl = host.value?.children[pos.system] as HTMLElement | undefined
  if (!cursorEl || !systemEl) return
  const margin = 24
  const paperRect = paperEl.getBoundingClientRect()
  const cursorX = systemEl.getBoundingClientRect().left + pos.x
  if (cursorX < paperRect.left + margin || cursorX > paperRect.right - margin) {
    programmaticUntil = Date.now() + 500
    paperEl.scrollLeft +=
      cursorX < paperRect.left + margin
        ? cursorX - (paperRect.left + margin)
        : cursorX - (paperRect.right - margin)
  }
  const rect = cursorEl.getBoundingClientRect()
  const outside = rect.bottom < 0 || rect.top > window.innerHeight
  if (outside && Date.now() - lastUserScroll > FOLLOW_HOLD_MS) {
    programmaticUntil = Date.now() + 500
    cursorEl.scrollIntoView({ block: 'nearest' })
  }
}
/** Whole-song reading: keep the cursor's system in view while Ouvir plays. */
function followPage(): void {
  const pos = cursorPos.value
  if (!props.lockScore || !pos || !playback.playing.value) {
    followTarget = -1
    return
  }
  if (typeof document === 'undefined' || document.hidden) return
  // The musician just scrolled by hand: hold the follow for 3 s.
  if (Date.now() - lastUserScroll < FOLLOW_HOLD_MS) {
    followTarget = -1
    return
  }
  const scroller = host.value?.closest('.titan-chordpro-scroll') as HTMLElement | null
  const systemEl = host.value?.children[pos.system] as HTMLElement | undefined
  if (!scroller || !systemEl) return
  // Measured from the live boxes: the song's seconds never estimate a verse.
  const scrollerRect = scroller.getBoundingClientRect()
  const systemRect = systemEl.getBoundingClientRect()
  // The sticky Ouvir bar covers the top of the page — a tall wrap on a
  // narrow phone. Park the system below the bar's live bottom (+16 px), or
  // at 25% of the scroller, whichever sits lower: the cursor is never left
  // sounding behind the bar.
  const barEl = host.value?.closest('[data-external-score]')?.querySelector('.titan-chordpro-listen') as HTMLElement | null
  const barClear = barEl ? barEl.getBoundingClientRect().bottom - scrollerRect.top + 16 : 0
  const clearBy = Math.max(barClear, scroller.clientHeight * 0.25)
  const target = Math.max(
    0,
    scroller.scrollTop + (systemRect.top - scrollerRect.top) - clearBy,
  )
  if (Math.abs(target - scroller.scrollTop) < 8) {
    followTarget = target
    return
  }
  // The cursor advances every beat: restarting the smooth scroll for a target
  // that barely moved keeps the page in perpetual motion (and starves the
  // taps that land while it sounds). Let the in-flight animation land; a new
  // scroll starts once the target really moved, e.g. at a system crossing.
  if (followTarget >= 0 && Math.abs(target - followTarget) < 8) return
  followTarget = target
  programmaticUntil = Date.now() + 1500
  try {
    scroller.scrollTo({ top: target, behavior: 'smooth' })
  } catch {
    scroller.scrollTop = target
  }
}
watch(cursorPos, () => { followCursor(); followPage() }, { flush: 'post' })
/**
 * This card owns the Rolar park while its whole-song Ouvir sounds. Tracked
 * per instance (not via `lockScore` at clear time): the Partitura reading
 * flips `lockScore` on a mounted card, and a solo card must never clear a
 * park it did not set — so pause, close and unmount clear only what this
 * instance raised.
 */
let listenOwned = false
/** While the whole-song Ouvir sounds, the dock parks Rolar; pausing or
 * closing hands it back exactly as it was (it never restarts by itself). */
watch(
  () => playback.playing.value,
  (on) => {
    if (on && props.lockScore) {
      songListenPlaying.value = true
      listenOwned = true
    } else if (!on && listenOwned) {
      songListenPlaying.value = false
      listenOwned = false
    }
  },
)
/**
 * ALPHATAB-L4 fix 7: the Partitura reading flips `lockScore` on a mounted
 * card (same v-for index) when the song score is the chart's first block.
 * `wholeSong` is reactive, but the live player kind is fixed at creation —
 * so switching readings closes the Ouvir bar and destroys the player; the
 * next Ouvir creates the right kind (whole band vs isolated excerpt).
 */
watch(() => props.lockScore, () => { playback.close() })
/** The ⋯ menu offers Ouvir on a loaded excerpt in view mode — solo card or whole-song reading. */
const menuCanListen = computed(
  () =>
    (props.canListen ?? true) &&
    !props.preview &&
    !props.canEdit &&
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
          :listen-only="lockScore"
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
      :loading="playback.loading.value || playback.starting.value"
      :playing="playback.playing.value"
      :failed="playback.failed.value"
      :speed="playback.speed.value"
      :loop="playback.loop.value"
      :count-in="playback.countIn.value"
      :state="playback.state.value"
      :bar="playback.cursorBar.value"
      :source="playback.soundSource.value"
      :engine="playback.soundEngine.value"
      :has-recording="hasRecording"
      :transposed="(props.transpose ?? 0) !== 0"
      :set-bar-el="playback.setBarEl"
      :label="lockScore ? 'Ouvir a partitura' : 'Ouvir o solo'"
      :tracks="lockScore ? trackList : undefined"
      :reading-track="referenceTrack"
      :muted="playback.muted.value"
      :soloed="playback.soloed.value"
      @play="playback.play"
      @pause="playback.pause"
      @speed="playback.setSpeed"
      @loop="playback.setLoop"
      @count-in="playback.setCountIn"
      @source="playback.setSoundSource"
      @track-mute="playback.setTrackMute"
      @track-solo="playback.setTrackSolo"
      @solo-reading="playback.soloReadingTrack"
      @mute-reading="playback.muteReadingTrack"
      @close="playback.close"
    />
    <p v-if="loading && !error" role="status">{{ lockScore ? 'Abrindo partitura…' : 'Abrindo solo…' }}</p>
    <p v-if="error" role="alert">{{ error }}<template v-if="!isAlphaTex"> <button type="button" @click="load">Tentar novamente</button></template></p>
    <p v-if="downloadError" role="alert">{{ downloadError }}</p>
    <p v-else-if="!loading && !tabAvailable && !lockScore">{{ isAlphaTex ? 'Esta notação não traz posições nas cordas para exibir TAB.' : 'Este arquivo não traz posições nas cordas para exibir TAB.' }}</p>
    <p v-if="originalKeyNote">TAB no tom original</p>
    <div class="titan-chordpro-notation-paper" ref="paper"><div ref="host" class="titan-chordpro-notation-systems" :data-layout="layoutName" :data-listen-beats="listenBeats" @click="onNotationTap">
      <div v-for="(system, i) in systems" :key="i" class="titan-chordpro-notation-system"
        :data-first-bar="system.first" :data-last-bar="system.last"
        :data-score-system="lockScore ? '' : undefined"
        :data-score-seconds="lockScore && system.seconds ? system.seconds : undefined"
        :data-score-plays="lockScore && system.plays && system.plays > 1 ? system.plays : undefined" :style="{ width: `${system.width}px` }">
        <div
          v-if="cursorPos && cursorPos.system === i"
          class="titan-chordpro-listen-cursor"
          data-listen-cursor
          :data-beat-key="cursorPos.key"
          :style="{ left: `${cursorPos.x}px` }"
          aria-hidden="true"
        />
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
          <div class="titan-chordpro-score-band" data-score-band :data-score-bar="props.bar ?? -1" :data-score-beat="props.beat ?? -1" :style="{ left: `${bandFor(system)!.left}px`, width: `${bandFor(system)!.width}px` }" />
          <div class="titan-chordpro-notation-drawing" v-html="system.content" />
        </div>
        <div v-else v-html="system.content" />
      </div>
    </div></div>
  </figure>
</template>
