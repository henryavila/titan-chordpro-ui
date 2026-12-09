<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import type { ScorePlayerSource } from './score-player'

const SPEEDS = [0.5, 0.75, 1] as const

export type ListenTrack = { index: number; name: string }

const props = withDefaults(
  defineProps<{
    loading: boolean
    playing: boolean
    failed: boolean
    speed: number
    loop: boolean
    countIn: boolean
    state: string
    /** 1-based master bar under the cursor (0 while unknown). */
    bar: number
    /** Which sound the bar plays (only offered when `hasRecording` is true). */
    source?: ScorePlayerSource
    /**
     * The engine alphaTab really runs, published after the player is ready
     * (null while there is no player). Rendered as `data-listen-engine` so
     * the mode is observable, not just the requested source.
     */
    engine?: 'backing-track' | 'synthesizer' | null
    /** The loaded score carries its own recording with sync points. */
    hasRecording?: boolean
    /** The chart is transposed: the recording still sounds in the original key. */
    transposed?: boolean
    /** Lets the playback engine stamp position ticks without a re-render. */
    setBarEl: (el: HTMLElement | null) => void
    /** Toolbar name: the solo card says "Ouvir o solo", the whole-song reading "Ouvir a partitura". */
    label?: string
    /** Whole-song Faixas: every file track, in file order. Absent on solo cards. */
    tracks?: ListenTrack[]
    /** 1-based reading track (the one the Partitura reading shows). */
    readingTrack?: number
    /** 1-based file track index → muted/soloed (whole-song reading only). */
    muted?: Record<number, boolean>
    soloed?: Record<number, boolean>
  }>(),
  { source: 'synth', hasRecording: false, transposed: false, engine: null, label: 'Ouvir o solo', tracks: undefined, readingTrack: 1, muted: undefined, soloed: undefined },
)

const emit = defineEmits<{
  play: []
  pause: []
  speed: [value: number]
  loop: [value: boolean]
  countIn: [value: boolean]
  source: [value: ScorePlayerSource]
  close: []
  trackMute: [index: number, mute: boolean]
  trackSolo: [index: number, solo: boolean]
  soloReading: []
  muteReading: []
}>()

const root = ref<HTMLElement | null>(null)
/** The Faixas chooser stays shut until the musician asks for it. */
const tracksOpen = ref(false)

onMounted(() => props.setBarEl(root.value))
onUnmounted(() => props.setBarEl(null))

function speedLabel(value: number): string {
  return `${Math.round(value * 100)}%`
}

/** 1-based muted/soloed track indexes, for tests and host introspection. */
const mutedList = computed(() =>
  (props.tracks ?? []).filter((t) => props.muted?.[t.index] === true).map((t) => t.index).join(','),
)
const soloList = computed(() =>
  (props.tracks ?? []).filter((t) => props.soloed?.[t.index] === true).map((t) => t.index).join(','),
)
function isMuted(index: number): boolean {
  return props.muted?.[index] === true
}
function isSolo(index: number): boolean {
  return props.soloed?.[index] === true
}
function trackLabel(track: ListenTrack): string {
  return track.index === props.readingTrack ? `${track.name} (leitura)` : track.name
}
function sourceName(value: ScorePlayerSource): string {
  return value === 'recording' ? 'gravacao' : 'sintetizador'
}
/**
 * Whole-song Faixas needs the synth mixer: alphaTab's backing-track output
 * ignores mute/solo, so the control hides while the source is Gravação and
 * comes back for Sintetizador (the stored mix is kept).
 */
const showFaixas = computed(() => (props.tracks?.length ?? 0) > 0 && props.source !== 'recording')
</script>

<template>
  <div
    ref="root"
    class="titan-chordpro-listen"
    role="toolbar"
    :aria-label="label"
    :data-listen-state="state"
    :data-listen-source="sourceName(source)"
    :data-listen-engine="engine ?? 'none'"
    data-listen-tick="0"
    :data-listen-muted="mutedList"
    :data-listen-solo="soloList"
  >
    <template v-if="failed">
      <p class="titan-chordpro-listen-error" role="status">Não foi possível tocar o som neste aparelho.</p>
      <button
        type="button"
        class="titan-chordpro-listen-close"
        aria-label="Fechar"
        title="Fechar"
        @click="emit('close')"
      >
        <TitanChordproIcon name="x" :size="18" />
      </button>
    </template>
    <template v-else>
      <button
        type="button"
        class="titan-chordpro-listen-play"
        :disabled="loading"
        :aria-busy="loading || undefined"
        :aria-pressed="playing"
        :aria-label="loading ? 'Carregando som…' : playing ? 'Pausar' : 'Tocar'"
        :title="loading ? 'Carregando som…' : playing ? 'Pausar' : 'Tocar'"
        @click="playing ? emit('pause') : emit('play')"
      >
        <TitanChordproIcon :name="playing ? 'pause' : 'play'" :size="20" />
      </button>
      <span class="titan-chordpro-listen-caption">Velocidade</span>
      <div class="titan-chordpro-listen-speed" role="radiogroup" aria-label="Velocidade">
        <button
          v-for="value in SPEEDS"
          :key="value"
          type="button"
          class="titan-chordpro-listen-option"
          role="radio"
          :aria-checked="speed === value"
          :aria-label="`Velocidade ${speedLabel(value)}`"
          @click="emit('speed', value)"
        >{{ speedLabel(value) }}</button>
      </div>
      <span v-if="hasRecording" class="titan-chordpro-listen-caption">Fonte</span>
      <div
        v-if="hasRecording"
        class="titan-chordpro-listen-speed"
        role="radiogroup"
        aria-label="Fonte do som"
      >
        <button
          type="button"
          class="titan-chordpro-listen-option"
          role="radio"
          :aria-checked="source === 'synth'"
          aria-label="Fonte Sintetizador"
          @click="emit('source', 'synth')"
        >Sintetizador</button>
        <button
          type="button"
          class="titan-chordpro-listen-option"
          role="radio"
          :aria-checked="source === 'recording'"
          aria-label="Fonte Gravação"
          @click="emit('source', 'recording')"
        >Gravação</button>
      </div>
      <button
        type="button"
        class="titan-chordpro-listen-toggle"
        :aria-pressed="loop"
        aria-label="Repetir"
        title="Repetir"
        @click="emit('loop', !loop)"
      >
        <TitanChordproIcon name="rotateCcw" :size="18" />
        <span>Repetir</span>
      </button>
      <button
        type="button"
        class="titan-chordpro-listen-toggle"
        :aria-pressed="countIn"
        :disabled="source === 'recording'"
        :aria-label="source === 'recording' ? 'Contagem indisponível na gravação' : 'Contagem'"
        :title="source === 'recording' ? 'Contagem indisponível na gravação' : 'Contagem'"
        @click="emit('countIn', !countIn)"
      >
        <TitanChordproIcon name="metronome" :size="18" />
        <span>Contagem</span>
      </button>
      <span
        v-if="source === 'recording' && transposed"
        class="titan-chordpro-listen-note"
      >A gravação toca no tom original.</span>
      <template v-if="showFaixas">
        <button
          type="button"
          class="titan-chordpro-listen-toggle"
          :aria-expanded="tracksOpen"
          aria-label="Faixas"
          title="Faixas"
          @click="tracksOpen = !tracksOpen"
        >
          <TitanChordproIcon name="layers" :size="18" />
          <span>Faixas</span>
        </button>
      </template>
      <span class="titan-chordpro-live" aria-live="polite">{{ bar > 0 ? `Compasso ${bar}` : '' }}</span>
      <button
        type="button"
        class="titan-chordpro-listen-close"
        aria-label="Fechar"
        title="Fechar"
        @click="emit('close')"
      >
        <TitanChordproIcon name="x" :size="18" />
      </button>
    </template>
    <!-- Whole-song Faixas: inside the sticky toolbar (not a sibling after
      it), so opening it after the page has followed the cursor keeps every
      Solo/Mudo row in view — a sibling stays parked above the viewport. -->
    <div
      v-if="!failed && tracksOpen && showFaixas"
      class="titan-chordpro-listen-tracks"
      role="group"
      aria-label="Faixas"
    >
      <div class="titan-chordpro-listen-tracks-row">
        <button
          type="button"
          class="titan-chordpro-listen-option"
          @click="emit('soloReading')"
        >Só esta faixa</button>
        <button
          type="button"
          class="titan-chordpro-listen-option"
          @click="emit('muteReading')"
        >Tudo menos esta faixa</button>
      </div>
      <div v-for="track in tracks" :key="track.index" class="titan-chordpro-listen-tracks-row">
        <span class="titan-chordpro-listen-caption">{{ trackLabel(track) }}</span>
        <button
          type="button"
          class="titan-chordpro-listen-toggle"
          :aria-pressed="isSolo(track.index)"
          :aria-label="`Solo ${track.name}`"
          :title="`Solo ${track.name}`"
          @click="emit('trackSolo', track.index, !isSolo(track.index))"
        >
          <span>Solo</span>
        </button>
        <button
          type="button"
          class="titan-chordpro-listen-toggle"
          :aria-pressed="isMuted(track.index)"
          :aria-label="`Mudo ${track.name}`"
          :title="`Mudo ${track.name}`"
          @click="emit('trackMute', track.index, !isMuted(track.index))"
        >
          <span>Mudo</span>
        </button>
      </div>
    </div>
  </div>
</template>
