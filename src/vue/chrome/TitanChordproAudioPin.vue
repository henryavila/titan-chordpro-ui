<script setup lang="ts">
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import type { AudioPinRowState } from '../use/useAudioPinView'

const props = withDefaults(
  defineProps<{
    /** Download state of this track. */
    state?: AudioPinRowState
    /** Keep progress, null while indeterminate. */
    progress?: number | null
    /** Full accessible name, built where the track label lives. */
    label: string
    /** Pressed only means something for none (false) and saved (true). */
    pressed?: 'true' | 'false'
    title?: string
    /** Row icon in the list, card icon next to the selector. */
    kind?: 'row' | 'card'
  }>(),
  {
    state: 'none' as AudioPinRowState,
    progress: null,
    pressed: undefined,
    title: undefined,
    kind: 'row' as const,
  },
)

const emit = defineEmits<{
  tap: []
}>()
</script>

<template>
  <button
    type="button"
    class="titan-chordpro-audio-pin"
    :class="{
      'is-card': kind === 'card',
      'is-busy': state === 'busy',
      'is-saved': state === 'saved',
      'is-danger': state === 'fail' || state === 'space',
    }"
    :data-audio-pin="kind === 'row' ? '' : undefined"
    :data-audio-pin-card="kind === 'card' ? '' : undefined"
    :data-pin-state="state"
    :aria-pressed="pressed"
    :aria-label="label"
    :title="title"
    @click="emit('tap')"
  >
    <svg
      v-if="state === 'busy'"
      class="titan-chordpro-audio-pin-ring"
      :class="{ 'is-spin': progress == null }"
      data-audio-pin-ring
      width="26"
      height="26"
      viewBox="0 0 26 26"
      aria-hidden="true"
    >
      <circle cx="13" cy="13" r="10.9" fill="none" stroke="var(--line)" stroke-width="2.2" />
      <circle
        cx="13"
        cy="13"
        r="10.9"
        fill="none"
        stroke="var(--chord)"
        stroke-width="2.2"
        stroke-linecap="round"
        :stroke-dasharray="progress == null ? '17 68.5' : `${((progress ?? 0) * 68.5).toFixed(1)} 68.5`"
        transform="rotate(-90 13 13)"
      />
    </svg>
    <TitanChordproIcon v-if="state === 'saved'" name="check" :size="15" />
    <TitanChordproIcon v-else-if="state === 'fail' || state === 'space'" name="alertTri" :size="15" />
    <TitanChordproIcon v-else name="download" :size="state === 'busy' ? 12 : 16" />
    <span v-if="kind === 'row' && state === 'fail'" class="titan-chordpro-audio-pin-text">Tentar de novo</span>
    <span v-else-if="kind === 'row' && state === 'space'" class="titan-chordpro-audio-pin-text">Sem espaço</span>
  </button>
</template>
