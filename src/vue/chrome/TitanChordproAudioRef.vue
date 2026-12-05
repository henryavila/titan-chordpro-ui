<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  AUDIO_ART_DEFAULT_PX,
  audioTrackKey,
  formatAudioClock,
  type AudioTrack,
} from '@henryavila/titan-chordpro-ui'
import defaultArt from '../assets/audio-ref-default.jpg'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import TitanChordproDialogShell from '../ui/TitanChordproDialogShell.vue'
import TitanChordproAudioTracks from './TitanChordproAudioTracks.vue'
import { audioTrackLabelText } from '../audio-track-label'

const props = withDefaults(
  defineProps<{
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
    /** URLs that failed to play in this session. */
    failed?: ReadonlySet<string>
    /** Offline rule: which tracks can still play. */
    playable?: (t: AudioTrack) => boolean
    offline?: boolean
  }>(),
  {
    failed: () => new Set<string>(),
    playable: () => true,
    offline: false,
  },
)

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
  return audioTrackLabelText(t, props.tracks)
}

const trackLabel = computed(() => (props.track ? labelTextOf(props.track) : ''))
const canSwitch = computed(() => props.tracks.length > 1)
/** Pills stay only for one group with up to 3 tracks; otherwise one selector. */
const useSelector = computed(() => {
  if (props.tracks.length <= 1) return false
  if (new Set(props.tracks.map((t) => t.group)).size === 1 && props.tracks.length <= 3) return false
  return true
})

const open = ref(false)
/**
 * The viewer owns this flag (`v-model:list-open`): it pins the chrome while
 * the list is open and closes the list on Escape before anything else. The
 * card never listens to `window` for it, so one Escape cannot do two things.
 */
const listOpen = defineModel<boolean>('listOpen', { default: false })
const rootEl = ref<HTMLElement | null>(null)
/** The phone sheet covers the viewer, not the card. */
const sheetHost = ref<HTMLElement | null>(null)
onMounted(() => {
  sheetHost.value =
    (rootEl.value?.closest('[data-titan-chordpro-root]') as HTMLElement | null) ?? null
})
watch(
  () => props.chromeGone,
  (gone) => {
    if (gone) {
      open.value = false
      listOpen.value = false
    }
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

function onPick(t: AudioTrack) {
  listOpen.value = false
  emit('track', t)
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
    ref="rootEl"
    class="titan-chordpro-hit titan-chordpro-audio-ref"
    :class="{ 'is-playing': playing, 'is-closed': !open, 'is-inline': inline, 'is-tracks': listOpen && !inline }"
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

    <template v-else-if="listOpen && !inline">
      <div
        class="titan-chordpro-audio-tracks-panel"
        role="dialog"
        aria-modal="false"
        aria-label="Faixas"
      >
        <TitanChordproAudioTracks
          :tracks="tracks"
          :track="track"
          :title="title"
          :failed="failed"
          :playable="playable"
          :offline="offline"
          @pick="onPick"
          @close="listOpen = false"
        />
      </div>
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
          :aria-label="useSelector && track ? `Faixa atual: ${trackLabel}` : canSwitch ? 'Tipo de áudio' : trackLabel"
        >
          <template v-if="useSelector && track">
            <button
              type="button"
              class="titan-chordpro-audio-pick"
              data-audio-tracks-open
              :data-audio-track="track.name"
              :data-audio-group="track.group"
              aria-haspopup="dialog"
              :aria-expanded="listOpen ? 'true' : 'false'"
              :aria-label="`Faixa: ${trackLabel}. Trocar faixa`"
              @click="listOpen = true"
            >
              <span class="titan-chordpro-audio-pick-name">{{ trackLabel }}</span>
              <TitanChordproIcon name="chevronDown" :size="13" />
            </button>
          </template>
          <template v-else-if="canSwitch">
            <button
              v-for="t in tracks"
              :key="audioTrackKey(t)"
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

      <p v-if="error" class="titan-chordpro-audio-ref-error">
        <TitanChordproIcon name="alertTri" :size="14" />Não foi possível tocar esta faixa
      </p>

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

    <Teleport v-if="listOpen && inline && sheetHost" :to="sheetHost">
      <TitanChordproDialogShell variant="sheet" label="Faixas" :closable="false" @close="listOpen = false">
        <TitanChordproAudioTracks
          :tracks="tracks"
          :track="track"
          :title="title"
          :failed="failed"
          :playable="playable"
          :offline="offline"
          @pick="onPick"
          @close="listOpen = false"
        />
      </TitanChordproDialogShell>
    </Teleport>
    <TitanChordproDialogShell
      v-else-if="listOpen && inline"
      variant="sheet"
      label="Faixas"
      :closable="false"
      @close="listOpen = false"
    >
      <TitanChordproAudioTracks
        :tracks="tracks"
        :track="track"
        :title="title"
        :failed="failed"
        :playable="playable"
        :offline="offline"
        @pick="onPick"
        @close="listOpen = false"
      />
    </TitanChordproDialogShell>
  </div>
</template>
