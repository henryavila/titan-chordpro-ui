import { ref, type Ref } from 'vue'
import { chartHasBody } from '@henryavila/titan-chordpro-ui'

/** The score import dialog the draft replaces: open text, or a block span. */
export type CreateChartTarget = { text: string; li0?: number; li1?: number } | null

export type CreateChartHost = {
  /** Source of the chart on screen. */
  getSource: () => string
  /** Replace the source in a single undo step. */
  replace: (text: string) => void
  /** Refresh the working copy after a replace. */
  touch: () => void
  /** The score import dialog. Null: closed. */
  editor: Ref<CreateChartTarget>
}

/**
 * Criar cifra deste arquivo: the open file's draft replaces the chart in a
 * single undo step. A header-only chart is filled in directly; anything with
 * lyrics or chords waits for the confirm. Cancelar keeps the chart and the
 * open dialog.
 */
export function useCreateChart(host: CreateChartHost) {
  /** Draft waiting for the replace confirm. Null: no question open. */
  const pending = ref<string | null>(null)

  function close() {
    host.editor.value = null
    pending.value = null
  }

  function replace(text: string) {
    host.replace(text)
    host.touch()
    close()
  }

  function create(text: string) {
    if (!host.editor.value) return
    if (!chartHasBody(host.getSource())) {
      replace(text)
      return
    }
    pending.value = text
  }

  function confirm() {
    const text = pending.value
    pending.value = null
    if (!host.editor.value || text == null) return
    replace(text)
  }

  function cancel() {
    pending.value = null
  }

  return { pending, create, confirm, cancel, close }
}
