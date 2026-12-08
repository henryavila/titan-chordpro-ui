<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { drawDiagram, resolveDiagram, type ChordDefine } from '@henryavila/titan-chordpro-ui'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import TitanChordproIconButton from '../ui/TitanChordproIconButton.vue'
import TitanChordproSeg from '../ui/TitanChordproSeg.vue'

/** Movement below this stays a tap, so the instrument buttons still click. */
const DRAG_SLOP_PX = 12
/** Release past this and the sheet leaves. Under it, the sheet snaps back. */
const DISMISS_PX = 96
/** Blur on the chart behind the sheet. Full at the first movement, gone at DISMISS_PX. */
const BLUR_MAX_PX = 22
const EXIT_MS = 200

export type DiagramInstrumentChoice = 'guitar' | 'ukulele' | 'piano'

const props = defineProps<{
  shapeName: string
  concert: string
  capoFret: number
  instrument: DiagramInstrumentChoice
  defines: ChordDefine[]
}>()

const emit = defineEmits<{
  close: []
  instrument: [value: DiagramInstrumentChoice]
}>()

const instruments = [
  { id: 'guitar', label: 'Violão' },
  { id: 'ukulele', label: 'Ukulele' },
  { id: 'piano', label: 'Piano' },
] as const

const token = computed(() => {
  const shape = props.shapeName || props.concert
  return props.instrument === 'piano' ? props.concert || shape : shape
})

const playable = computed(() => token.value)
const shownName = computed(() => playable.value.replace(/[\u0022\u0027\u2018\u2019\u201C\u201D]/g, '').trim())

const resolved = computed(() =>
  resolveDiagram({
    token: token.value,
    instrument: props.instrument,
    overrides: props.defines,
  }),
)

type PianoFrame = { label: string; svg: string; ratio: number }

function frameRatio(svg: string): number {
  const box = /viewBox="0 0 ([0-9.]+) ([0-9.]+)"/.exec(svg)
  if (!box) return 1.75
  const w = Number(box[1])
  const h = Number(box[2])
  if (!w || !h) return 1.75
  return w / h
}

const frames = computed((): PianoFrame[] => {
  const hit = resolved.value
  if (hit.class !== 'hit') return []
  const inversions = props.instrument === 'piano' ? hit.inversions : undefined
  if (inversions && inversions.length > 1) {
    return inversions.map((inv) => {
      const drawn = drawDiagram({
        instrument: 'piano',
        voicing: { ...hit.voicing, pianoTones: inv.tones },
        capoFret: 0,
        token: token.value,
      })
      return { label: inv.label, svg: drawn.svg, ratio: frameRatio(drawn.svg) }
    })
  }
  const drawn = drawDiagram({
    instrument: props.instrument,
    voicing: hit.voicing,
    capoFret: props.instrument === 'piano' ? 0 : props.capoFret,
    token: token.value,
  })
  if (!drawn.svg) return []
  return [{ label: '', svg: drawn.svg, ratio: frameRatio(drawn.svg) }]
})

/** Stack count for the height cap. Column count is CSS, by stage width. */
const inversionLayout = computed(() => ({
  '--inv-count': String(frames.value.length),
}))

const soloFrame = computed(() => (frames.value.length === 1 ? frames.value[0] : undefined))

const sounds = computed(
  () => props.instrument !== 'piano' && props.capoFret > 0 && props.concert && props.concert !== playable.value,
)

const panelRef = ref<HTMLElement | null>(null)
const dragY = ref(0)
const dragging = ref(false)
const scrimOpacity = computed(() => Math.max(0, 1 - dragY.value / 220))
const scrimBlur = computed(() => {
  if (dragY.value <= 0) return 0
  const gone = Math.min(1, dragY.value / DISMISS_PX)
  return BLUR_MAX_PX * (1 - gone)
})

let pointerId = -1
let originX = 0
let originY = 0
let tracking = false
let swallowClick = false
let exitTimer = 0

function detachDrag() {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragEnd)
}

function onDragDown(e: PointerEvent) {
  if (e.button !== 0) return
  tracking = true
  dragging.value = false
  pointerId = e.pointerId
  originX = e.clientX
  originY = e.clientY
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd)
  window.addEventListener('pointercancel', onDragEnd)
  e.stopPropagation()
}

function onDragMove(e: PointerEvent) {
  if (!tracking || e.pointerId !== pointerId) return
  const dx = e.clientX - originX
  const dy = e.clientY - originY
  if (!dragging.value) {
    if (Math.hypot(dx, dy) < DRAG_SLOP_PX) return
    if (dy <= 0 || Math.abs(dx) > dy) {
      tracking = false
      detachDrag()
      return
    }
    dragging.value = true
    swallowClick = true
  }
  dragY.value = Math.max(0, dy)
}

function onDragEnd(e: PointerEvent) {
  if (e.pointerId !== pointerId) return
  const cancelled = e.type === 'pointercancel'
  detachDrag()
  if (!tracking) return
  tracking = false
  if (!dragging.value) return
  const y = dragY.value
  dragging.value = false
  if (!cancelled && y >= DISMISS_PX) {
    const h = panelRef.value?.clientHeight || 0
    dragY.value = h > DISMISS_PX ? h : 640
    window.clearTimeout(exitTimer)
    exitTimer = window.setTimeout(() => emit('close'), EXIT_MS)
    return
  }
  dragY.value = 0
  window.setTimeout(() => {
    swallowClick = false
  }, 400)
}

function onDragClick(e: MouseEvent) {
  if (!swallowClick) return
  swallowClick = false
  e.preventDefault()
  e.stopPropagation()
}

onBeforeUnmount(() => {
  detachDrag()
  window.clearTimeout(exitTimer)
})
</script>

<template>
  <div
    class="titan-chordpro-diagram"
    data-diagram-modal
    :class="{ 'is-dragging': dragging }"
    :style="{ '--diagram-scrim': String(scrimOpacity), '--diagram-blur': `${scrimBlur}px` }"
  >
    <div class="titan-chordpro-diagram-blur" data-diagram-blur />
    <div class="titan-chordpro-diagram-scrim" data-diagram-scrim @click="emit('close')" />
    <div
      ref="panelRef"
      class="titan-chordpro-diagram-panel"
      data-diagram-panel
      role="dialog"
      aria-modal="true"
      aria-labelledby="titan-chordpro-diagram-title"
      :style="dragY > 0 ? { transform: `translate3d(0, ${dragY}px, 0)` } : undefined"
      @pointerdown="onDragDown"
      @click.capture="onDragClick"
      @click.stop
    >
      <div class="titan-chordpro-diagram-grab" data-diagram-grab aria-hidden="true">
        <TitanChordproIcon name="chevronDown" :size="22" />
      </div>
      <div class="titan-chordpro-diagram-stage" data-diagram-stage>
        <div
          v-if="frames.length > 1"
          class="titan-chordpro-diagram-inversions"
          data-diagram-draw
          data-diagram-kind="piano"
          :data-inversion-count="frames.length"
          :style="inversionLayout"
        >
          <figure
            v-for="frame in frames"
            :key="frame.label"
            class="titan-chordpro-diagram-inversion"
            data-piano-inversion
            :style="{ '--draw-ratio': String(frame.ratio) }"
          >
            <div class="titan-chordpro-diagram-inversion-keys" v-html="frame.svg" />
            <figcaption class="titan-chordpro-diagram-inversion-name">{{ frame.label }}</figcaption>
          </figure>
        </div>
        <div
          v-else-if="soloFrame"
          class="titan-chordpro-diagram-draw"
          data-diagram-draw
          :data-diagram-kind="instrument"
          :style="{ '--draw-ratio': String(soloFrame.ratio) }"
          v-html="soloFrame.svg"
        />
        <p v-else class="titan-chordpro-diagram-miss" data-diagram-miss>Sem forma neste instrumento</p>
      </div>

      <header class="titan-chordpro-diagram-head">
        <div>
          <h2 id="titan-chordpro-diagram-title" data-diagram-name>{{ shownName }}</h2>
          <p v-if="sounds" data-diagram-sounds>soa {{ concert }}</p>
        </div>
        <TitanChordproIconButton
          icon="x"
          density="pill"
          class="titan-chordpro-diagram-close"
          data-diagram-close
          aria-label="Fechar"
          @click="emit('close')"
        />
      </header>

      <TitanChordproSeg
        class="titan-chordpro-diagram-instruments"
        label="Instrumento"
        :value="instrument"
        :options="instruments.map((item) => ({
          value: item.id,
          label: item.label,
          attrs: { 'data-diagram-instrument': item.id, class: 'titan-chordpro-diagram-instrument' },
        }))"
        @pick="emit('instrument', $event as DiagramInstrumentChoice)"
      />
    </div>
  </div>
</template>

<style scoped>
.titan-chordpro-diagram {
  position: absolute;
  inset: 0;
  z-index: 40;
}
.titan-chordpro-diagram-blur {
  position: absolute;
  inset: 0;
  pointer-events: none;
  backdrop-filter: blur(var(--diagram-blur, 0px));
  -webkit-backdrop-filter: blur(var(--diagram-blur, 0px));
  transition: backdrop-filter 200ms ease, -webkit-backdrop-filter 200ms ease;
}
.titan-chordpro-diagram-scrim {
  position: absolute;
  inset: 0;
  background: var(--scrim);
  opacity: var(--diagram-scrim, 1);
  transition: opacity 200ms ease;
}
.titan-chordpro-diagram.is-dragging .titan-chordpro-diagram-blur,
.titan-chordpro-diagram.is-dragging .titan-chordpro-diagram-scrim {
  transition: none;
}
.titan-chordpro-diagram-panel {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--canvas);
  color: var(--text);
  touch-action: none;
  user-select: none;
  transition: transform 200ms ease;
}
.titan-chordpro-diagram.is-dragging .titan-chordpro-diagram-panel {
  transition: none;
}
.titan-chordpro-diagram-grab {
  position: absolute;
  top: 4px;
  left: 0;
  right: 0;
  z-index: 2;
  display: grid;
  place-items: center;
  color: var(--muted);
  pointer-events: none;
}
.titan-chordpro-diagram-stage {
  --diagram-card: min(20rem, 100cqi);
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  padding: 72px 12px calc(104px + env(safe-area-inset-bottom, 0px));
  container-type: size;
}
/*
 * One diagram card for every instrument. The SVG keeps its viewBox; the
 * box never grows past 20rem and never stretches to fill leftover stage.
 */
.titan-chordpro-diagram-draw {
  width: min(var(--diagram-card), calc(100cqh * var(--draw-ratio, 1.25)));
  height: auto;
  aspect-ratio: var(--draw-ratio, 1.25);
  max-height: 100%;
  min-height: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  color: var(--text);
}
.titan-chordpro-diagram-draw[data-diagram-kind='piano'] {
  border: 1px solid var(--line);
  border-radius: 0;
  overflow: visible;
  background: var(--canvas);
}
.titan-chordpro-diagram-draw :deep(svg) {
  display: block;
  width: 100%;
  height: auto;
  max-width: 100%;
  max-height: 100%;
}
/*
 * Inversions are a grid of the same card. Stack until two (42rem) or three
 * (62rem) cards fit. A short landscape stage rows three even if they shrink.
 */
.titan-chordpro-diagram-inversions {
  --inv-cols: 1;
  --inv-rows: var(--inv-count, 1);
  width: var(--diagram-card);
  max-height: 100%;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(var(--inv-cols), minmax(0, 1fr));
  gap: 12px 14px;
  align-content: center;
  justify-items: center;
  overflow: hidden;
}
@container (min-width: 42rem) {
  .titan-chordpro-diagram-inversions[data-inversion-count='2'] {
    --inv-cols: 2;
    --inv-rows: 1;
    width: min(100cqi, calc(2 * 20rem + 14px));
  }
  .titan-chordpro-diagram-inversions[data-inversion-count='4'] {
    --inv-cols: 2;
    --inv-rows: 2;
    width: min(100cqi, calc(2 * 20rem + 14px));
  }
}
@container (min-width: 62rem) {
  .titan-chordpro-diagram-inversions[data-inversion-count='3'] {
    --inv-cols: 3;
    --inv-rows: 1;
    width: min(100cqi, calc(3 * 20rem + 28px));
  }
  .titan-chordpro-diagram-inversions[data-inversion-count='5'],
  .titan-chordpro-diagram-inversions[data-inversion-count='6'] {
    --inv-cols: 3;
    --inv-rows: 2;
    width: min(100cqi, calc(3 * 20rem + 28px));
  }
}
@container (max-height: 28rem) and (min-width: 36rem) {
  .titan-chordpro-diagram-inversions[data-inversion-count='3'] {
    --inv-cols: 3;
    --inv-rows: 1;
    width: min(100cqi, calc(3 * 20rem + 28px));
  }
}
.titan-chordpro-diagram-inversion {
  --keys-max-h: calc((100cqh - (var(--inv-rows) - 1) * 12px) / var(--inv-rows) - 1.5rem);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  margin: 0;
  gap: 8px;
  width: 100%;
  max-width: var(--diagram-card);
}
.titan-chordpro-diagram-inversion-keys {
  width: 100%;
  min-height: 0;
  display: grid;
  place-items: center;
}
.titan-chordpro-diagram-inversion-keys :deep(svg) {
  display: block;
  width: min(100%, calc(var(--keys-max-h) * var(--draw-ratio, 2)));
  height: auto;
  max-width: 100%;
  max-height: var(--keys-max-h);
}
.titan-chordpro-diagram-inversion-name {
  flex: none;
  margin: 0;
  font-family: 'Space Mono', ui-monospace, monospace;
  font-size: 14px;
  line-height: 1;
  letter-spacing: -0.03em;
  color: var(--muted);
}
.titan-chordpro-diagram-head {
  position: absolute;
  top: 30px;
  left: 14px;
  right: 14px;
  z-index: 1;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  pointer-events: none;
}
.titan-chordpro-diagram-head h2 {
  margin: 0;
  font-family: 'Space Mono', ui-monospace, monospace;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.04em;
  line-height: 1;
  color: var(--chord);
}
.titan-chordpro-diagram-head p {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 13px;
}
.titan-chordpro-diagram-close {
  pointer-events: auto;
  flex: none;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  padding: 0;
  cursor: pointer;
}
.titan-chordpro-diagram-miss {
  margin: 0;
  font-size: 18px;
  color: var(--muted);
}
.titan-chordpro-diagram-instruments {
  position: absolute;
  left: 16px;
  bottom: calc(36px + env(safe-area-inset-bottom, 0px));
  z-index: 1;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: min(360px, calc(100% - 32px));
  gap: 8px;
}
/*
 * The buttons render inside TitanChordproSeg, so the selectors pierce the
 * child with :deep(). The doubled container class outranks the shared
 * segment rule (34px): the diagram keeps its 48px touch target, every
 * other segment in the app stays at 34px.
 */
.titan-chordpro-diagram-instruments.titan-chordpro-seg :deep(button.titan-chordpro-diagram-instrument) {
  min-height: 48px;
  border: 0;
  border-radius: 999px;
  background: var(--veil-2);
  color: var(--muted);
  font: inherit;
  font-size: 14px;
  line-height: 1;
  padding: 0 8px;
  cursor: pointer;
}
.titan-chordpro-diagram-instruments.titan-chordpro-seg :deep(button.titan-chordpro-diagram-instrument[aria-pressed='true']) {
  background: var(--chord);
  color: var(--chord-ink);
}
</style>
