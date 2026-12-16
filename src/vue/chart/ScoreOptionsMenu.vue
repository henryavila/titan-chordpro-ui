<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { isScoreReference, readScoreReference, scoreFilenameStem } from '@henryavila/titan-chordpro-ui'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import { TAB_RHYTHM_OPTIONS } from '../use/useTabRhythm'
import type { ScoreDisplay } from '../use/useScoreDisplay'
import type { ScoreTrack } from './body/score-host'
import { downloadScoreFile, resolveScoreBytes, saveBlob } from './download-score'
import { excerptGp, excerptMidi } from './export-excerpt'

const props = withDefaults(
  defineProps<{
    label: string
    view: 'tab' | 'score'
    tabAvailable: boolean
    rhythm: string
    noteNames: boolean
    display?: ScoreDisplay
    /** Every track of the file, in file order, for Mais faixas. */
    tracks?: ScoreTrack[]
    /** 1-based reference track. It stays first in the list and cannot be unchecked. */
    referenceTrack?: number
    /** Extra 1-based track indexes drawn with the reference track. */
    extraTracks?: number[]
    singleLine?: boolean
    fileBreak?: boolean
    /** The whole-song Partitura reading scrolls vertically: no Uma linha só. */
    lockScore?: boolean
    zoom: number
    zoomLabel: string
    downloading?: boolean
    canEdit?: boolean
    canDelete?: boolean
    /** Ouvir bar: solo excerpts in view mode, unless the host disabled the player. */
    canListen?: boolean
    /**
     * Song-staff head: the menu holds only Ouvir (the whole-song reading has
     * no excerpt display controls — zoom and Exibição stay where they were).
     */
    listenOnly?: boolean
    /** Offline audio render in progress (disables the audio item). */
    audioBusy?: boolean
    /** Offline audio render failure (one line in the menu, nothing downloaded). */
    audioError?: string
    text?: string
    resolveScore?: (src: string) => string
    bytes?: Uint8Array | null
    getBytes?: () => Uint8Array | null | undefined
    fileType?: string
  }>(),
  { downloading: false, canEdit: false, canDelete: false, lockScore: false, canListen: false,
    listenOnly: false,
    display: () => ({ combined: false, songBook: false, slash: false, chordDiagrams: false }),
    tracks: () => [], referenceTrack: 1, extraTracks: () => [], singleLine: false, fileBreak: false },
)
const emit = defineEmits<{
  view: [view: 'tab' | 'score']
  rhythm: [value: string]
  notes: [value: boolean]
  display: [patch: Partial<ScoreDisplay>]
  toggleExtra: [index: number]
  singleLine: [value: boolean]
  fileBreak: [value: boolean]
  zoom: [value: number]
  adjust: []
  remove: []
  readSong: []
  listen: []
  downloadAudio: [speed: number]
}>()

const open = ref(false)
const displayOpen = ref(false)
const audioOpen = ref(false)
const compact = ref(false)
const excerptBusy = ref(false)
const excerptError = ref('')
const trigger = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const sheetStyle = ref<Record<string, string>>({})
const panelPos = ref<Record<string, string>>({})
const rhythmOptions = [
  { value: 'default', label: 'Padrão do trecho' },
  ...TAB_RHYTHM_OPTIONS,
]
const zoomOptions = computed(() => [
  { value: 0, label: `Auto (${props.zoomLabel})` },
  ...[1.1, 1.3, 1.5, 2].map(value => ({ value, label: `${Math.round(value * 100)}%` })),
])
const optionsLabel = computed(() => `Opções de ${props.label}`)
const showFileActions = computed(() => !props.text || isScoreReference(props.text))
const showRhythm = computed(() => props.view === 'tab' && props.tabAvailable)
/** The stored preference only takes effect when the file has TAB. */
const combinedEffective = computed(() => props.display.combined && props.tabAvailable)
/** Mais faixas: the reference track stays first and locked, the rest in file order. */
const allTracks = computed<ScoreTrack[]>(() => {
  const ref = props.tracks.find(t => t.index === props.referenceTrack)
  const head = ref ?? { index: props.referenceTrack, name: `Faixa ${props.referenceTrack}` }
  return [head, ...props.tracks.filter(t => t.index !== props.referenceTrack)]
})

function captureTheme() {
  const el = trigger.value
  if (!el) return
  const cs = getComputedStyle(el)
  const style: Record<string, string> = { fontFamily: cs.fontFamily }
  for (let i = 0; i < cs.length; i++) {
    const name = cs.item(i)
    if (!name.startsWith('--')) continue
    const value = cs.getPropertyValue(name).trim()
    if (value) style[name] = value
  }
  sheetStyle.value = style
}
function measureCompact() {
  compact.value = window.innerWidth < 640
}
async function place() {
  measureCompact()
  await nextTick()
  if (!open.value || compact.value) {
    panelPos.value = {}
    return
  }
  if (!trigger.value || !panel.value) return
  const t = trigger.value.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(320, vw - 16)
  const height = panel.value.offsetHeight
  let left = Math.min(Math.max(8, t.right - width), vw - width - 8)
  let top = t.bottom + 6
  if (top + height > vh - 8 && t.top - 6 - height >= 8) top = t.top - 6 - height
  else if (top + height > vh - 8) top = Math.max(8, vh - height - 8)
  panelPos.value = {
    top: `${top}px`,
    left: `${left}px`,
    right: 'auto',
    width: `${width}px`,
    maxHeight: `${Math.min(Math.max(height, 120), vh - 16)}px`,
  }
}
function close() {
  if (!open.value) return
  open.value = false
  panelPos.value = {}
  excerptError.value = ''
  trigger.value?.focus()
}
async function toggle(event: Event) {
  event.stopPropagation()
  if (open.value) {
    close()
    return
  }
  captureTheme()
  measureCompact()
  excerptError.value = ''
  open.value = true
  await place()
}
function pickView(next: 'tab' | 'score') {
  if (next === 'tab' && !props.tabAvailable) return
  emit('view', next)
}
async function onDownload(event: Event) {
  event.stopPropagation()
  if (!props.text) return
  await downloadScoreFile({
    text: props.text,
    resolveScore: props.resolveScore,
    bytes: props.getBytes?.() ?? props.bytes,
    contentType: props.fileType,
  })
  close()
}
async function onDownloadExcerpt(event: Event, kind: 'gp' | 'midi') {
  event.stopPropagation()
  if (excerptBusy.value || !props.text) return
  excerptBusy.value = true
  excerptError.value = ''
  try {
    const ref = readScoreReference(props.text)
    if (!ref) throw new Error('Referência do solo inválida.')
    const { bytes } = await resolveScoreBytes({
      text: props.text,
      resolveScore: props.resolveScore,
      bytes: props.getBytes?.() ?? props.bytes,
      contentType: props.fileType,
    })
    const data = kind === 'gp' ? await excerptGp(bytes, ref) : await excerptMidi(bytes, ref)
    const type = kind === 'gp' ? 'application/octet-stream' : 'audio/midi'
    saveBlob(`${scoreFilenameStem(ref.name)}.${kind === 'gp' ? 'gp' : 'mid'}`, new Blob([data as BlobPart], { type }))
    close()
  } catch (e) {
    excerptError.value = e instanceof Error ? e.message : 'Não foi possível baixar o trecho.'
  } finally {
    excerptBusy.value = false
  }
}

function onReadSong() {
  emit('readSong')
  close()
}
function onListen() {
  emit('listen')
  close()
}
const audioSpeeds = [50, 75, 100] as const
function toggleAudio(event: Event) {
  event.stopPropagation()
  if (props.audioBusy) return
  audioOpen.value = !audioOpen.value
}
function onDownloadAudio(event: Event, percent: number) {
  event.stopPropagation()
  if (props.audioBusy) return
  audioOpen.value = false
  emit('downloadAudio', percent / 100)
}

function onAdjust() {
  emit('adjust')
  close()
}
function onRemove() {
  emit('remove')
  close()
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}
function onPointerdown(event: PointerEvent) {
  const node = event.target as Node | null
  if (open.value && node && !trigger.value?.contains(node) && !panel.value?.contains(node)) close()
}
function onResize() {
  if (open.value) void place()
}
watch(
  [open, panel, () => props.view, () => props.tabAvailable, () => props.canEdit, () => props.canDelete],
  () => { if (open.value) void place() },
)
watch(
  [() => props.audioBusy, () => props.audioError],
  ([busy], [wasBusy]) => {
    if (wasBusy && !busy && !props.audioError && open.value) close()
  },
)
onMounted(() => {
  document.addEventListener('pointerdown', onPointerdown)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', onPointerdown)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="titan-chordpro-score-more" @click.stop>
    <button
      ref="trigger"
      type="button"
      class="titan-chordpro-score-more-trigger"
      :aria-label="optionsLabel"
      :aria-expanded="open"
      aria-haspopup="dialog"
      title="Opções do trecho"
      @click="toggle"
    >
      <TitanChordproIcon name="ellipsis" :size="18" />
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        class="titan-chordpro-score-sheet"
        :class="compact ? 'is-sheet' : 'is-menu'"
        :style="sheetStyle"
      >
        <div v-if="compact" class="titan-chordpro-scrim" @click="close" />
        <div
          ref="panel"
          class="titan-chordpro-score-more-card titan-chordpro-veil-2"
          :class="compact ? 'titan-chordpro-bottom-sheet' : 'titan-chordpro-score-more-popover'"
          :style="compact ? undefined : panelPos"
          role="dialog"
          aria-modal="true"
          :aria-label="optionsLabel"
        >
          <div class="titan-chordpro-score-more-head">
            <span>{{ listenOnly ? `Opções de ${label}` : 'Opções do trecho' }}</span>
            <button type="button" class="titan-chordpro-ghost" aria-label="Fechar opções" @click="close">
              <TitanChordproIcon name="x" :size="16" />
            </button>
          </div>
          <template v-if="!listenOnly">
          <div class="titan-chordpro-reading is-dock" role="group" aria-label="Apresentação">
            <button type="button" :disabled="!tabAvailable || combinedEffective" :aria-pressed="view === 'tab'" :class="{ 'is-on': view === 'tab' }" @click="pickView('tab')">TAB</button>
            <button type="button" :disabled="combinedEffective" :aria-pressed="view === 'score'" :class="{ 'is-on': view === 'score' }" @click="pickView('score')">Partitura</button>
          </div>
          </template>
          <button
            v-if="canListen"
            type="button"
            class="titan-chordpro-surface-btn titan-chordpro-more-item"
            data-listen
            :aria-label="lockScore ? 'Ouvir a partitura' : 'Ouvir o solo'"
            @click="onListen"
          >
            <TitanChordproIcon name="play" :size="18" />
            <span class="titan-chordpro-more-copy">Ouvir</span>
            <span>{{ lockScore ? 'tocar a música' : 'tocar o trecho' }}</span>
          </button>
          <template v-if="!listenOnly">
          <button
            v-if="showFileActions"
            type="button"
            class="titan-chordpro-surface-btn titan-chordpro-more-item"
            data-read-song
            aria-label="Ler só a partitura"
            @click="onReadSong"
          >
            <TitanChordproIcon name="music2" :size="18" />
            <span class="titan-chordpro-more-copy">Ler só a partitura</span>
            <span>oculta a cifra</span>
          </button>
          <template v-if="showRhythm">
            <div class="titan-chordpro-insert-where">Ritmo da TAB</div>
            <div class="titan-chordpro-score-more-pick" role="group" aria-label="Ritmo da TAB">
              <button
                v-for="option in rhythmOptions"
                :key="option.value"
                type="button"
                class="titan-chordpro-score-zoom-option"
                :aria-label="option.label"
                :aria-pressed="rhythm === option.value"
                @click="emit('rhythm', String(option.value))"
              >
                <span>{{ option.label }}</span>
                <TitanChordproIcon v-if="rhythm === option.value" name="check" :size="16" />
              </button>
            </div>
          </template>
          <button
            type="button"
            class="titan-chordpro-surface-btn titan-chordpro-more-item"
            aria-label="Notas"
            :aria-pressed="noteNames ? 'true' : 'false'"
            :style="noteNames ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
            @click="emit('notes', !noteNames)"
          >
            <TitanChordproIcon name="eyeOff" :size="18" />
            <span class="titan-chordpro-more-copy">Notas</span>
            <span>{{ noteNames ? 'visíveis' : 'ocultas' }}</span>
          </button>
          <button
            type="button"
            class="titan-chordpro-surface-btn titan-chordpro-more-item"
            aria-label="Exibição"
            :aria-expanded="displayOpen ? 'true' : 'false'"
            @click="displayOpen = !displayOpen"
          >
            <TitanChordproIcon name="eye" :size="18" />
            <span class="titan-chordpro-more-copy">Exibição</span>
            <span>{{ displayOpen ? '⌄' : '›' }}</span>
          </button>
          <template v-if="displayOpen">
            <button
              v-if="tabAvailable"
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              aria-label="TAB e Partitura juntas"
              :aria-pressed="display.combined ? 'true' : 'false'"
              :style="display.combined ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
              @click="emit('display', { combined: !display.combined })"
            >
              <TitanChordproIcon name="layers" :size="18" />
              <span class="titan-chordpro-more-copy">TAB e Partitura juntas</span>
              <span>{{ display.combined ? 'ligadas' : 'desligadas' }}</span>
            </button>
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              aria-label="Cancioneiro"
              :aria-pressed="display.songBook ? 'true' : 'false'"
              :style="display.songBook ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
              @click="emit('display', { songBook: !display.songBook })"
            >
              <TitanChordproIcon name="listMusic" :size="18" />
              <span class="titan-chordpro-more-copy">Cancioneiro</span>
              <span>{{ display.songBook ? 'ligado' : 'desligado' }}</span>
            </button>
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              aria-label="Barras de ritmo"
              :aria-pressed="display.slash ? 'true' : 'false'"
              :style="display.slash ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
              @click="emit('display', { slash: !display.slash })"
            >
              <TitanChordproIcon name="repeatBar" :size="18" />
              <span class="titan-chordpro-more-copy">Barras de ritmo</span>
              <span>{{ display.slash ? 'visíveis' : 'ocultas' }}</span>
            </button>
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              aria-label="Diagramas do arquivo"
              :aria-pressed="display.chordDiagrams ? 'true' : 'false'"
              :style="display.chordDiagrams ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
              @click="emit('display', { chordDiagrams: !display.chordDiagrams })"
            >
              <TitanChordproIcon name="guitar" :size="18" />
              <span class="titan-chordpro-more-copy">Diagramas do arquivo</span>
              <span>{{ display.chordDiagrams ? 'visíveis' : 'ocultos' }}</span>
            </button>
            <div class="titan-chordpro-insert-where">Mais faixas</div>
            <div class="titan-chordpro-score-more-pick" role="group" aria-label="Mais faixas">
              <button
                v-for="track in allTracks"
                :key="track.index"
                type="button"
                class="titan-chordpro-score-zoom-option"
                :disabled="track.index === referenceTrack"
                :aria-pressed="track.index === referenceTrack || extraTracks.includes(track.index) ? 'true' : 'false'"
                @click="emit('toggleExtra', track.index)"
              >
                <span>{{ track.name }}{{ track.index === referenceTrack ? ' (referência)' : '' }}</span>
                <TitanChordproIcon v-if="track.index === referenceTrack || extraTracks.includes(track.index)" name="check" :size="16" />
              </button>
            </div>
            <button
              v-if="!lockScore"
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              aria-label="Uma linha só"
              :aria-pressed="singleLine ? 'true' : 'false'"
              :style="singleLine ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
              @click="emit('singleLine', !singleLine)"
            >
              <TitanChordproIcon name="arrowLR" :size="18" />
              <span class="titan-chordpro-more-copy">Uma linha só</span>
              <span>{{ singleLine ? 'ligada' : 'desligada' }}</span>
            </button>
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              aria-label="Quebra do arquivo"
              :aria-pressed="fileBreak ? 'true' : 'false'"
              :style="fileBreak ? { borderColor: 'var(--chord-edge)', background: 'var(--chord-soft)' } : undefined"
              @click="emit('fileBreak', !fileBreak)"
            >
              <TitanChordproIcon name="list" :size="18" />
              <span class="titan-chordpro-more-copy">Quebra do arquivo</span>
              <span>{{ fileBreak ? 'ligada' : 'desligada' }}</span>
            </button>
          </template>
          <div class="titan-chordpro-insert-where">Zoom</div>
          <div class="titan-chordpro-score-more-pick" role="group" aria-label="Zoom do solo">
            <button
              v-for="option in zoomOptions"
              :key="option.value"
              type="button"
              class="titan-chordpro-score-zoom-option"
              :aria-pressed="zoom === option.value"
              @click="emit('zoom', option.value)"
            >
              <span>{{ option.label }}</span>
              <TitanChordproIcon v-if="zoom === option.value" name="check" :size="16" />
            </button>
          </div>
          <template v-if="showFileActions">
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              data-download-score
              :aria-busy="downloading || undefined"
              :aria-label="`Baixar ${label}`"
              @click="onDownload"
            >
              <TitanChordproIcon name="download" :size="18" />
              <span class="titan-chordpro-more-copy">Baixar {{ label }}</span>
              <span>arquivo original</span>
            </button>
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              data-download-excerpt-gp
              :disabled="excerptBusy"
              :aria-busy="excerptBusy || undefined"
              aria-label="Baixar só o trecho (.gp)"
              @click="onDownloadExcerpt($event, 'gp')"
            >
              <TitanChordproIcon name="download" :size="18" />
              <span class="titan-chordpro-more-copy">Baixar só o trecho (.gp)</span>
              <span>só este trecho</span>
            </button>
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              data-download-excerpt-midi
              :disabled="excerptBusy"
              :aria-busy="excerptBusy || undefined"
              aria-label="Baixar MIDI do trecho"
              @click="onDownloadExcerpt($event, 'midi')"
            >
              <TitanChordproIcon name="download" :size="18" />
              <span class="titan-chordpro-more-copy">Baixar MIDI do trecho</span>
              <span>só este trecho</span>
            </button>
            <p v-if="excerptError" role="alert">{{ excerptError }}</p>
          </template>
          <template v-if="canListen">
            <button
              type="button"
              class="titan-chordpro-surface-btn titan-chordpro-more-item"
              data-download-excerpt-audio
              :disabled="audioBusy"
              :aria-busy="audioBusy || undefined"
              aria-label="Baixar áudio do trecho"
              @click="toggleAudio"
            >
              <TitanChordproIcon name="download" :size="18" />
              <span class="titan-chordpro-more-copy">Baixar áudio do trecho</span>
              <span>{{ audioBusy ? 'Gerando áudio…' : 'escolher velocidade' }}</span>
            </button>
            <div
              v-if="audioOpen && !audioBusy"
              class="titan-chordpro-score-more-pick"
              role="group"
              aria-label="Velocidade do áudio"
            >
              <button
                v-for="percent in audioSpeeds"
                :key="percent"
                type="button"
                class="titan-chordpro-score-zoom-option"
                :aria-label="`Baixar áudio a ${percent}%`"
                @click="onDownloadAudio($event, percent)"
              >
                <span>{{ percent }}%</span>
              </button>
            </div>
            <p v-if="audioError" role="alert">{{ audioError }}</p>
          </template>
          <button
            v-if="canEdit && showFileActions"
            type="button"
            class="titan-chordpro-surface-btn titan-chordpro-more-item"
            data-adjust-score
            @click="onAdjust"
          >
            <TitanChordproIcon name="pencil" :size="18" />
            <span class="titan-chordpro-more-copy">Ajustar trecho</span>
            <span>faixa e compassos</span>
          </button>
          <button
            v-if="canDelete"
            type="button"
            class="titan-chordpro-surface-btn titan-chordpro-more-item"
            data-remove-score
            @click="onRemove"
          >
            <TitanChordproIcon name="trash2" :size="18" />
            <span class="titan-chordpro-more-copy">Excluir trecho</span>
            <span>da cifra</span>
          </button>
          </template>
        </div>
      </div>
    </Teleport>
  </div>
</template>
