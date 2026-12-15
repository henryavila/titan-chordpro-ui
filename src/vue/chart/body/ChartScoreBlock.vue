<script setup lang="ts">
import { isAlphaTexScore, isInlineScore, isScoreReference } from '@henryavila/titan-chordpro-ui'
import ExternalScore from '../ExternalScore.vue'
import ScoreFigure from '../ScoreFigure.vue'
import type { BlockEditApi } from '../../use/useBlockEdit'
import type { NoteNameFormat } from '../../public'
import type { ScoreTiming } from '../score-timing'

withDefaults(
  defineProps<{
    text: string
    shown: boolean
    domId: string
    blockGap: string
    edit: BlockEditApi | null
    resolveScore?: (src: string) => string
    theme: 'light' | 'dark'
    noteNameFormat?: NoteNameFormat
    preferredView?: 'tab' | 'score'
    preferredExtraTracks?: number[]
    preferredSingleLine?: boolean
    preferredFileBreak?: boolean
    lockScore: boolean
    /** Chart transposition in semitones (view mode; 0 in edit). */
    transpose?: number
    /** Host switch for the Ouvir bar (`capabilities.player`). On unless `false`. */
    canListen?: boolean
    /** Spelling of the transposed key at the tritone (6 sharps or 6 flats). */
    flats?: boolean
    zoom?: number
    /** Excerpt bar under the score clock, shown as a band only on the whole-song staff. */
    bar?: number
    /** Whole click beats played; the band's musical position. */
    beat?: number
    bind?: (el: unknown) => void
  }>(),
  { canListen: true },
)

const emit = defineEmits<{
  viewChange: [view: 'tab' | 'score']
  layoutChange: [patch: { extraTracks?: number[]; singleLine?: boolean; fileBreak?: boolean }]
  editScore: []
  timing: [payload: ScoreTiming]
  'update:zoom': [value: number]
  remove: []
}>()
</script>

<template>
  <div v-if="edit?.canDelete.value && !isScoreReference(text)" class="titan-chordpro-figure-cap">
    <button type="button" class="titan-chordpro-figure-btn" data-remove-score @click="emit('remove')">Excluir trecho</button>
  </div>
  <ExternalScore
    v-if="isScoreReference(text) || isAlphaTexScore(text)"
    v-show="shown"
    :id="domId"
    :ref="(el) => bind?.(el)"
    :text="text"
    hide-title
    :block-gap="edit ? blockGap : '0'"
    :can-edit="!!edit"
    :resolve-score="resolveScore"
    :theme="theme"
    :note-name-format="noteNameFormat"
    :preferred-view="lockScore ? 'score' : preferredView"
    :preferred-extra-tracks="preferredExtraTracks"
    :preferred-single-line="preferredSingleLine"
    :preferred-file-break="preferredFileBreak"
    :lock-score="lockScore"
    :can-listen="canListen"
    :transpose="transpose"
    :flats="flats"
    :zoom="lockScore ? zoom : undefined"
    :bar="lockScore ? bar : undefined"
    :beat="lockScore ? beat : undefined"
    @view-change="emit('viewChange', $event)"
    @layout-change="emit('layoutChange', $event)"
    @edit-score="emit('editScore')"
    @timing="emit('timing', $event)"
    @update:zoom="emit('update:zoom', $event)"
  />
  <div
    v-else-if="!isInlineScore(text)"
    v-show="shown"
    :id="domId"
    class="titan-chordpro-figure"
    data-invalid-score
    style="padding:12px"
  >
    <p role="status">Trecho de partitura inválido. Remova este trecho e importe o arquivo novamente.</p>
  </div>
  <ScoreFigure
    v-else
    v-show="shown"
    :id="domId"
    :text="text"
    :block-gap="blockGap"
    :theme="theme"
    :can-edit="!!edit"
    @edit-score="emit('editScore')"
  />
</template>
