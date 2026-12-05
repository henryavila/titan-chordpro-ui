<script setup lang="ts">
import { computed } from 'vue'
import { audioTrackKey, audioTrackLabel, type AudioTrack } from '@henryavila/titan-chordpro-ui'
import TitanChordproIcon from '../icon/TitanChordproIcon.vue'
import { audioTrackLabelText } from '../audio-track-label'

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
  }>(),
  {
    failed: () => new Set<string>(),
    playable: () => true,
    offline: false,
  },
)

const emit = defineEmits<{
  pick: [t: AudioTrack]
  close: []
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
          <span v-if="isOff(t)" class="titan-chordpro-audio-tracks-state">
            <TitanChordproIcon name="wifiOff" :size="14" />Sem rede
          </span>
          <span v-else-if="isBad(t)" class="titan-chordpro-audio-tracks-state is-danger">
            <TitanChordproIcon name="alertTri" :size="14" />Não toca
          </span>
        </div>
      </template>
    </div>
  </div>
</template>
