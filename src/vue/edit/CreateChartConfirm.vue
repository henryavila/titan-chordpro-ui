<script setup lang="ts">
import BatidaPresetReplaceDialog from '../sheets/batida/BatidaPresetReplaceDialog.vue'

/** The replace question above the score import dialog. Null: no question open. */
defineProps<{ draft: string | null }>()

const emit = defineEmits<{
  cancel: []
  confirm: []
}>()
</script>

<template>
  <BatidaPresetReplaceDialog v-if="draft" kicker="Criar cifra do arquivo" cancel-label="Cancelar"
    aria-label="Substituir a cifra atual pelo rascunho do arquivo?" initial-focus="cancel" elevated
    @cancel="emit('cancel')" @confirm="emit('confirm')">
    <template #default>
      <p style="margin:0;font-size:13px;line-height:1.45;color:var(--text);">
        Substituir a cifra atual pelo rascunho do arquivo?
      </p>
    </template>
  </BatidaPresetReplaceDialog>
</template>
