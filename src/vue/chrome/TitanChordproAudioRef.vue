<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AUDIO_ART_DEFAULT_PX,
  audioTrackLabel,
  formatAudioClock,
  type AudioTrack,
} from '@henryavila/titan-chordpro-ui'
import defaultArt from '../assets/audio-ref-default.jpg'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'

const props = defineProps<{
  playing: boolean
  current: number
  duration: number
  error: boolean
  title: string
  artist: string
  art?: string | null
  artWidth?: number
  artHeight?: number
  tracks: AudioTrack[]
  track: AudioTrack | null
  /** Phone dock: headphones on the Cifra/Letra row. */
  inline?: boolean
  /** Zen / auto-hide: close the card and float the headphones. */
  chromeGone?: boolean
}>()

const emit = defineEmits<{
  toggle: []
  skip: [dir: -1 | 1]
  seek: [t: number]
  track: [t: AudioTrack]
  reveal: []
}>()

/** The legacy sung/playback pair keeps its selectors; newer tracks do not. */
function legacyKindOf(t: AudioTrack): string | undefined {
  if (t.group !== '') return undefined
  if (t.name === 'Cantado') return 'sung'
  if (t.name === 'Playback') return 'playback'
  return undefined
}

function labelTextOf(t: AudioTrack): string {
  const l = audioTrackLabel(t, props.tracks)
  return l.group ? `${l.name} · ${l.group}` : l.name
}

const trackLabel = computed(() => (props.track ? labelTextOf(props.track) : ''))
const canSwitch = computed(() => props.tracks.length > 1)

const open = ref(false)
watch(
  () => props.chromeGone,
  (gone) => {
    if (gone) open.value = false
  },
)
const artBroken = ref(false)
watch(
  () => props.art,
  () => {
    artBroken.value = false
  },
)
const hostArt = computed(() => String(props.art ?? '').trim())
const usingDefaultArt = computed(() => artBroken.value || !hostArt.value)
const artSrc = computed(() => (usingDefaultArt.value ? defaultArt : hostArt.value))
const artW = computed(() =>
  usingDefaultArt.value ? AUDIO_ART_DEFAULT_PX : (props.artWidth || AUDIO_ART_DEFAULT_PX),
)
const artH = computed(() =>
  usingDefaultArt.value ? AUDIO_ART_DEFAULT_PX : (props.artHeight || AUDIO_ART_DEFAULT_PX),
)

const elapsed = computed(() => formatAudioClock(props.current))
const total = computed(() => (props.duration ? formatAudioClock(props.duration) : '–:––'))
const clock = computed(() =>
  props.duration ? `${elapsed.value} / ${total.value}` : elapsed.value,
)

const played = computed(() => {
  if (!props.duration) return 0
  return Math.max(0, Math.min(1, props.current / props.duration))
})

function onArtError() {
  if (!usingDefaultArt.value) artBroken.value = true
}

function openCard() {
  open.value = true
  emit('reveal')
}

function onSeek(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  const box = el.getBoundingClientRect()
  if (box.width <= 0 || !props.duration) return
  const t = ((e.clientX - box.left) / box.width) * props.duration
  emit('seek', t)
}
</script>

<template>
  <div
    class="titan-chordpro-hit titan-chordpro-audio-ref"
    :class="{ 'is-playing': playing, 'is-closed': !open, 'is-inline': inline }"
    data-audio-ref
    role="region"
    aria-label="Áudio de referência"
    :aria-expanded="open ? 'true' : 'false'"
    @pointerdown.stop
  >
    <template v-if="!open">
      <button
        v-if="inline"
        type="button"
        class="titan-chordpro-audio-ref-phones"
        data-audio-open
        aria-label="Abrir referência"
        title="Abrir referência"
        @click="openCard"
      >
        <TitanChordproIcon name="headphones" :size="20" />
      </button>
      <template v-else>
      <button
        type="button"
        class="titan-chordpro-audio-ref-launch"
        data-audio-open
        aria-label="Abrir referência"
        title="Abrir referência"
        @click="open = true"
      >
        <span class="titan-chordpro-audio-ref-art is-chip" data-audio-art>
          <img
            :src="artSrc"
            alt=""
            draggable="false"
            :width="artW"
            :height="artH"
            :data-audio-art-default="usingDefaultArt ? '' : undefined"
            @error="onArtError"
          />
        </span>
        <span class="titan-chordpro-audio-ref-launch-copy">
          <span class="titan-chordpro-audio-ref-kicker">{{ trackLabel }}</span>
          <span class="titan-chordpro-audio-ref-launch-title">{{ title }}</span>
        </span>
      </button>
      <button
        type="button"
        class="titan-chordpro-audio-ref-play"
        data-audio-play
        :aria-label="playing ? 'Pausar referência' : 'Tocar referência'"
        :title="playing ? 'Pausar referência' : 'Tocar referência'"
        @click="emit('toggle')"
      >
        <TitanChordproIcon :name="playing ? 'pause' : 'play'" :size="15" />
      </button>
      </template>
    </template>

    <template v-else>
      <div class="titan-chordpro-audio-ref-art" data-audio-art>
        <img
          :src="artSrc"
          alt=""
          draggable="false"
          :width="artW"
          :height="artH"
          :data-audio-art-default="usingDefaultArt ? '' : undefined"
          @error="onArtError"
        />
      </div>

      <div class="titan-chordpro-audio-ref-id">
        <p data-audio-title class="titan-chordpro-audio-ref-title">{{ title }}</p>
        <p data-audio-artist class="titan-chordpro-audio-ref-artist">{{ artist }}</p>
        <div
          class="titan-chordpro-audio-ref-kind"
          :class="{ 'is-switch': canSwitch }"
          data-audio-kind
          role="group"
          :aria-label="canSwitch ? 'Tipo de áudio' : trackLabel"
        >
          <template v-if="canSwitch">
            <button
              v-for="t in tracks"
              :key="`${t.group} ${t.name}`"
              type="button"
              :data-audio-kind="legacyKindOf(t)"
              :data-audio-track="t.name"
              :data-audio-group="t.group"
              :aria-pressed="track && t.group === track.group && t.name === track.name ? 'true' : 'false'"
              :class="{ 'is-on': track && t.group === track.group && t.name === track.name }"
              :title="`Ouvir ${labelTextOf(t)}`"
              @click="emit('track', t)"
            >{{ labelTextOf(t) }}</button>
          </template>
          <span
            v-else-if="track"
            :data-audio-kind="legacyKindOf(track)"
            :data-audio-track="track.name"
            :data-audio-group="track.group"
            class="is-on is-solo"
          >{{ trackLabel }}</span>
        </div>
      </div>

      <button
        type="button"
        class="titan-chordpro-audio-ref-close"
        data-audio-close
        aria-label="Fechar referência"
        title="Fechar referência"
        @click="open = false"
      >
        <TitanChordproIcon name="x" :size="14" />
      </button>

      <p v-if="error" class="titan-chordpro-audio-ref-error">Não foi possível tocar</p>

      <template v-else>
        <div class="titan-chordpro-audio-ref-transport">
          <button
            type="button"
            class="titan-chordpro-audio-ref-skip"
            data-audio-skip="-1"
            aria-label="Recuar 10 segundos"
            @click="emit('skip', -1)"
          >−10</button>
          <button
            type="button"
            class="titan-chordpro-audio-ref-play"
            data-audio-play
            :aria-label="playing ? 'Pausar referência' : 'Tocar referência'"
            :title="playing ? 'Pausar referência' : 'Tocar referência'"
            @click="emit('toggle')"
          >
            <TitanChordproIcon :name="playing ? 'pause' : 'play'" :size="18" />
          </button>
          <button
            type="button"
            class="titan-chordpro-audio-ref-skip"
            data-audio-skip="1"
            aria-label="Avançar 10 segundos"
            @click="emit('skip', 1)"
          >+10</button>
        </div>
        <div
          class="titan-chordpro-audio-ref-seek"
          data-audio-seek
          role="slider"
          :aria-valuemin="0"
          :aria-valuemax="Math.round(duration || 0)"
          :aria-valuenow="Math.round(current)"
          :aria-label="`Posição da referência, ${clock}`"
          @pointerdown="onSeek"
        >
          <span class="titan-chordpro-audio-ref-seek-fill" :style="{ width: `${played * 100}%` }" />
        </div>
        <div class="titan-chordpro-audio-ref-times">
          <span data-audio-clock>{{ elapsed }}</span>
          <span data-audio-total>{{ total }}</span>
        </div>
      </template>
    </template>
  </div>
</template>
