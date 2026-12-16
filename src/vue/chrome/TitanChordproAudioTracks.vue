<script setup lang="ts">
import { computed } from 'vue'
import { audioTrackKey, audioTrackLabel, type AudioTrack } from '@henryavila/titan-chordpro-ui'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import TitanChordproAudioPin from './TitanChordproAudioPin.vue'
import { audioTrackLabelText } from '../audio-track-label'
import type { AudioPinFoot, AudioPinRowState } from '../use/useAudioPinView'

const props = withDefaults(
  defineProps<{
    tracks: AudioTrack[]
    track: AudioTrack | null
    /** Song title for the `title · n faixas` line. */
    title: string
    /** URLs that failed to play in this session. */
    failed?: ReadonlySet<string>
    /** Offline rule: which tracks can still play. */
    playable?: (t: AudioTrack) => boolean
    offline?: boolean
    /** No song identity, no pin affordances (G5). */
    hasPin?: boolean
    /** Download icon state of one row. */
    pinState?: (t: AudioTrack) => AudioPinRowState
    /** Keep progress of one row, null while indeterminate. */
    pinProgress?: (t: AudioTrack) => number | null
    /** List footer variant. */
    pinFoot?: AudioPinFoot
    /** Known download size for the no-space warning, null without Content-Length. */
    pinSpaceBytes?: number | null
    /** A background re-keep out of space keeps the current track: no tap hint. */
    pinSpaceRetains?: boolean
  }>(),
  {
    failed: () => new Set<string>(),
    playable: () => true,
    offline: false,
    hasPin: false,
    pinState: () => 'none' as AudioPinRowState,
    pinProgress: () => null,
    pinFoot: 'rule' as AudioPinFoot,
    pinSpaceBytes: null,
    pinSpaceRetains: false,
  },
)

const emit = defineEmits<{
  pick: [t: AudioTrack]
  close: []
  pin: [t: AudioTrack]
}>()

const showGroups = computed(() => new Set(props.tracks.map((t) => t.group)).size > 1)

function isCurrent(t: AudioTrack): boolean {
  return !!props.track && props.track.group === t.group && props.track.name === t.name
}

function isOff(t: AudioTrack): boolean {
  return props.offline && !props.playable(t)
}

function isBad(t: AudioTrack): boolean {
  return !isOff(t) && props.failed.has(t.url)
}

function pinLabelOf(t: AudioTrack): string {
  return audioTrackLabelText(t, props.tracks)
}

function pinStateOf(t: AudioTrack): AudioPinRowState {
  try {
    return props.pinState(t)
  } catch {
    return 'none'
  }
}

function pinProgressOf(t: AudioTrack): number | null {
  try {
    return props.pinProgress(t)
  } catch {
    return null
  }
}

function showPin(t: AudioTrack): boolean {
  return props.hasPin && !isOff(t) && !isBad(t)
}

function pinAria(t: AudioTrack): string {
  const label = pinLabelOf(t)
  const st = pinStateOf(t)
  if (st === 'busy') {
    const f = pinProgressOf(t)
    return f == null
      ? `Guardando ${label}. Tocar para parar`
      : `Guardando ${label}, ${Math.round(f * 100)}%. Tocar para parar`
  }
  if (st === 'saved') return `${label} está no aparelho. Tocar para tirar`
  if (st === 'fail') return `${label} não baixou. Tentar de novo`
  if (st === 'space') return `Sem espaço no aparelho para ${label}. Tentar de novo`
  return `Guardar ${label} no aparelho`
}

function spaceSize(): string | null {
  const bytes = props.pinSpaceBytes
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null
  return `${Math.max(1, Math.round(bytes / 1e6))} MB`
}
</script>

<template>
  <div class="titan-chordpro-audio-tracks" data-audio-tracks>
    <div class="titan-chordpro-audio-tracks-head">
      <span class="titan-chordpro-audio-tracks-head-copy">
        <span class="titan-chordpro-audio-tracks-kicker">Faixas</span>
        <span class="titan-chordpro-audio-tracks-sub">{{ title }} · {{ tracks.length }} faixas</span>
      </span>
      <button
        type="button"
        class="titan-chordpro-audio-tracks-close"
        aria-label="Fechar faixas"
        title="Fechar"
        @click="emit('close')"
      >
        <TitanChordproIcon name="x" :size="16" />
      </button>
    </div>
    <div class="titan-chordpro-audio-tracks-body" data-audio-tracks-body>
      <template v-for="(t, i) in tracks" :key="audioTrackKey(t)">
        <p
          v-if="showGroups && (i === 0 || t.group !== tracks[i - 1]?.group)"
          class="titan-chordpro-audio-tracks-group"
          data-audio-tracks-group
        >{{ t.group }}</p>
        <div
          class="titan-chordpro-audio-tracks-row"
          :class="{ 'is-on': isCurrent(t), 'is-off': isOff(t) }"
          data-audio-track-row
          :data-audio-track="t.name"
          :data-audio-group="t.group"
        >
          <button
            type="button"
            class="titan-chordpro-audio-tracks-main"
            :aria-pressed="isCurrent(t) ? 'true' : 'false'"
            :aria-label="`Ouvir ${audioTrackLabelText(t, tracks)}`"
            :disabled="isOff(t)"
            @click="emit('pick', t)"
          >
            <span class="titan-chordpro-audio-tracks-lead" aria-hidden="true">
              <svg
                v-if="isCurrent(t) && !isBad(t) && !isOff(t)"
                width="13"
                height="13"
                viewBox="0 0 14 14"
              >
                <rect x="1" y="5" width="3" height="8" rx="1.2" fill="currentColor" />
                <rect x="5.5" y="1" width="3" height="12" rx="1.2" fill="currentColor" />
                <rect x="10" y="7" width="3" height="6" rx="1.2" fill="currentColor" />
              </svg>
            </span>
            <span class="titan-chordpro-audio-tracks-name">{{ audioTrackLabel(t, tracks).name }}</span>
          </button>
          <TitanChordproAudioPin
            v-if="showPin(t)"
            kind="row"
            :state="pinStateOf(t)"
            :progress="pinProgressOf(t)"
            :pressed="pinStateOf(t) === 'saved' ? 'true' : pinStateOf(t) === 'none' ? 'false' : undefined"
            :label="pinAria(t)"
            :title="pinStateOf(t) === 'saved' ? 'No aparelho. Tocar para tirar' : pinStateOf(t) === 'none' ? 'Guardar no aparelho' : undefined"
            @tap="emit('pin', t)"
          />
          <span v-else-if="isOff(t)" class="titan-chordpro-audio-tracks-state">
            <TitanChordproIcon name="wifiOff" :size="14" />Sem rede
          </span>
          <span v-else-if="isBad(t)" class="titan-chordpro-audio-tracks-state is-danger">
            <TitanChordproIcon name="alertTri" :size="14" />Não toca
          </span>
        </div>
      </template>
    </div>
    <div v-if="hasPin" class="titan-chordpro-audio-tracks-foot" data-audio-tracks-foot :data-foot="pinFoot">
      <div v-if="pinFoot === 'space'" class="titan-chordpro-audio-tracks-warn" role="alert">
        <TitanChordproIcon name="alertTri" :size="16" />
        <span>
          <b>Sem espaço no aparelho</b>
          <span v-if="pinSpaceRetains && spaceSize()">Esta faixa pede {{ spaceSize() }}. A atual continua no aparelho. Libere espaço.</span>
          <span v-else-if="pinSpaceRetains">A atual continua no aparelho. Libere espaço.</span>
          <span v-else-if="spaceSize()">Esta faixa pede {{ spaceSize() }}. Libere espaço e toque de novo no ícone.</span>
          <span v-else>Libere espaço e toque de novo no ícone.</span>
        </span>
      </div>
      <p v-else-if="pinFoot === 'offline'" class="titan-chordpro-audio-tracks-rule">
        <TitanChordproIcon name="wifiOff" :size="14" />
        <span>Sem rede. Só a faixa do aparelho toca.</span>
      </p>
      <p v-else class="titan-chordpro-audio-tracks-rule">
        <TitanChordproIcon name="download" :size="14" />
        <span>Uma faixa por música fica no aparelho e toca sem rede.</span>
      </p>
    </div>
  </div>
</template>
