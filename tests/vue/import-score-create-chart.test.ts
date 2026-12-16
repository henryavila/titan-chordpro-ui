import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import ImportScoreDialog from '../../src/vue/edit/ImportScoreDialog.vue'

function stubUrls() {
  const create = vi.fn(() => 'blob:preview')
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create
    static revokeObjectURL = vi.fn()
  })
  return create
}

function gpFile(name: string): File {
  const bytes = readFileSync(`fixtures/notation/${name}`)
  const chosen = new File([bytes], name)
  Object.defineProperty(chosen, 'arrayBuffer', { value: async () => Uint8Array.from(bytes).buffer })
  return chosen
}

async function openFile(wrapper: ReturnType<typeof mount>, name: string) {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [gpFile(name)] })
  await input.trigger('change')
  await vi.waitFor(() => expect(wrapper.find('button[aria-label="Faixa"]').exists()).toBe(true))
  await flushPromises()
}

describe('import dialog creates a chart from the file', () => {
  it('shows the create button only with a loaded file and emits its draft', async () => {
    stubUrls()
    const uploadScore = vi.fn().mockResolvedValue({ ref: 'stored/beat-lyrics.gp' })
    const wrapper = mount(ImportScoreDialog, {
      props: { uploadScore },
      global: { stubs: { ExternalScore: true } },
    })
    try {
      expect(wrapper.findAll('button').map((b) => b.text())).not.toContain('Criar cifra deste arquivo')
      await openFile(wrapper, 'beat-lyrics.gp')
      const button = wrapper.findAll('button').find((b) => b.text() === 'Criar cifra deste arquivo')
      expect(button?.exists()).toBe(true)
      await button!.trigger('click')
      await flushPromises()
      const emitted = wrapper.emitted('createChart')
      expect(emitted).toHaveLength(1)
      const text = String(emitted![0]![0])
      expect(text).toContain('{tempo:120}')
      expect(text).toContain('This is a test file for lyrics')
      // The draft comes from the file already open: nothing is uploaded.
      expect(uploadScore).not.toHaveBeenCalled()
      expect(wrapper.emitted('save')).toBeUndefined()
      expect(wrapper.emitted('close')).toBeUndefined()
    } finally { wrapper.unmount(); vi.unstubAllGlobals() }
  })
})
