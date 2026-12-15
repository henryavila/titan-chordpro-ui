<script setup lang="ts">
import ScoreOptionsMenu from '../ScoreOptionsMenu.vue'
import type { ScoreHost } from './score-host'

defineProps<{
  label: string
  host?: ScoreHost
  text: string
  resolveScore?: (src: string) => string
  canEdit?: boolean
  canDelete?: boolean
  lockScore?: boolean
}>()

const emit = defineEmits<{
  editScore: []
  remove: []
  readSong: []
}>()
</script>

<template>
  <ScoreOptionsMenu
    :label="label"
    :view="host?.view ?? 'tab'"
    :tab-available="host?.tabAvailable ?? false"
    :rhythm="host?.rhythm ?? 'default'"
    :note-names="!!host?.noteNamesOn"
    :display="host?.display"
    :tracks="host?.tracks ?? []"
    :reference-track="host?.referenceTrack ?? 1"
    :extra-tracks="host?.extraTracks ?? []"
    :single-line="!!host?.singleLine"
    :file-break="!!host?.fileBreak"
    :lock-score="!!lockScore"
    :zoom="host?.zoom ?? 0"
    :zoom-label="host?.zoomLabel ?? '110%'"
    :downloading="!!host?.downloading"
    :text="text"
    :resolve-score="resolveScore"
    :get-bytes="() => host?.fileBytes ?? null"
    :file-type="host?.fileType"
    :can-edit="!!canEdit"
    :can-delete="!!canDelete"
    :can-listen="host?.canListen ?? false"
    :audio-busy="host?.audioBusy ?? false"
    :audio-error="host?.audioError ?? ''"
    @view="view => { if (host) host.view = view }"
    @rhythm="value => host?.setRhythm(value)"
    @notes="value => host?.setNoteNames(value)"
    @display="value => host?.setDisplay(value)"
    @toggle-extra="value => host?.toggleExtraTrack(value)"
    @single-line="value => host?.setSingleLine(value)"
    @file-break="value => host?.setFileBreak(value)"
    @zoom="value => { if (host) host.zoom = value }"
    @adjust="emit('editScore')"
    @remove="emit('remove')"
    @read-song="emit('readSong')"
    @listen="host?.openListen()"
    @download-audio="host?.downloadExcerptAudio?.($event)"
  />
</template>
