<script setup lang="ts">
import ScoreOptionsMenu from '../ScoreOptionsMenu.vue'

defineProps<{
  title: string
  /** The whole-song reading offers Ouvir under the same conditions as solo excerpts. */
  canListen?: boolean
}>()
const emit = defineEmits<{
  readSong: []
  listen: []
}>()
</script>

<template>
  <div class="titan-chordpro-notation-fold" :class="{ 'has-more': canListen }">
    <span class="titan-chordpro-notation-title">{{ title }}</span>
    <ScoreOptionsMenu
      v-if="canListen"
      :label="title"
      :view="'score'"
      :tab-available="false"
      :rhythm="'default'"
      :note-names="false"
      :zoom="0"
      zoom-label="Auto"
      :lock-score="true"
      :listen-only="true"
      :can-listen="true"
      @listen="emit('listen')"
    />
    <button
      type="button"
      class="titan-chordpro-song-read is-on"
      data-leave-song
      @click.stop="emit('readSong')"
    >Cifra</button>
  </div>
</template>
