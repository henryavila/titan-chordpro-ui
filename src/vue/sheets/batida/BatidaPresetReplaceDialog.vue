<script setup lang="ts">
import { onMounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    label?: string
    /** Kicker above the question. Defaults to the batida wording. */
    kicker?: string
    /** Accessible name of the dialog. Defaults to the kicker. */
    ariaLabel?: string
    cancelLabel?: string
    confirmLabel?: string
    /** Rises above the score import dialog (default sits inside its sheet). */
    elevated?: boolean
    /** Which button takes focus on open. Absent keeps today's no-steal. */
    initialFocus?: 'cancel' | 'confirm'
  }>(),
  {
    label: '',
    kicker: 'Substituir batida',
    ariaLabel: '',
    cancelLabel: 'Manter atual',
    confirmLabel: 'Substituir',
    elevated: false,
    initialFocus: undefined,
  },
)

const emit = defineEmits<{
  cancel: []
  confirm: []
}>()

const cancelBtn = ref<HTMLButtonElement | null>(null)
const confirmBtn = ref<HTMLButtonElement | null>(null)
onMounted(() => {
  if (props.initialFocus === 'cancel') cancelBtn.value?.focus()
  else if (props.initialFocus === 'confirm') confirmBtn.value?.focus()
})
function keydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    emit('cancel')
  }
}
</script>

<template>
  <div
    class="titan-chordpro-sheet"
    :style="{ zIndex: elevated ? 44 : 32 }"
    data-batida-preset-replace-dialog
    @keydown="keydown"
  >
    <div class="titan-chordpro-scrim" data-batida-preset-replace-scrim @click="emit('cancel')" />
    <div
      class="titan-chordpro-dialog titan-chordpro-veil-2"
      role="dialog"
      aria-modal="true"
      :aria-label="ariaLabel || kicker"
      style="max-width:380px;gap:12px;"
    >
      <span style="font-size:9.5px;letter-spacing:0.16em;text-transform:uppercase;color:var(--muted);font-weight:700;">{{ kicker }}</span>
      <slot>
        <p style="margin:0;font-size:13px;line-height:1.45;color:var(--text);">
          A batida atual tem alterações. Substituir pelo preset
          <strong style="color:var(--chord);">{{ label }}</strong>?
        </p>
      </slot>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:2px;">
        <button
          ref="cancelBtn"
          type="button"
          class="titan-chordpro-ghost"
          data-batida-preset-replace-cancel
          style="height:38px;padding:0 14px;border-radius:11px;color:var(--muted);font-size:13px;font-weight:600;"
          @click="emit('cancel')"
        >{{ cancelLabel }}</button>
        <button
          ref="confirmBtn"
          type="button"
          data-batida-preset-replace-ok
          style="height:38px;padding:0 16px;border-radius:11px;border:0;background:var(--chord);color:var(--chord-ink);font:inherit;font-size:13px;font-weight:700;cursor:pointer;"
          @click="emit('confirm')"
        >{{ confirmLabel }}</button>
      </div>
    </div>
  </div>
</template>
