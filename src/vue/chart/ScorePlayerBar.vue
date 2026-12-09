<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'

const SPEEDS = [0.5, 0.75, 1] as const

const props = defineProps<{
  loading: boolean
  playing: boolean
  failed: boolean
  speed: number
  loop: boolean
  countIn: boolean
  state: string
  /** 1-based master bar under the cursor (0 while unknown). */
  bar: number
  /** Lets the playback engine stamp position ticks without a re-render. */
  setBarEl: (el: HTMLElement | null) => void
}>()

const emit = defineEmits<{
  toggle: []
  speed: [value: number]
  loop: [value: boolean]
  countIn: [value: boolean]
  close: []
}>()

const root = ref<HTMLElement | null>(null)

onMounted(() => props.setBarEl(root.value))
onUnmounted(() => props.setBarEl(null))

function speedLabel(value: number): string {
  return `${Math.round(value * 100)}%`
}
</script>

<template>
  <div
    ref="root"
    class="titan-chordpro-listen"
    role="toolbar"
    aria-label="Ouvir o solo"
    :data-listen-state="state"
    data-listen-tick="0"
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
        @click="emit('toggle')"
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
        aria-label="Contagem"
        title="Contagem"
        @click="emit('countIn', !countIn)"
      >
        <TitanChordproIcon name="metronome" :size="18" />
        <span>Contagem</span>
      </button>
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
  </div>
</template>
