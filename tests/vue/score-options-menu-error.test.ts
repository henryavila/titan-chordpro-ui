import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ScoreOptionsMenu from '../../src/vue/chart/ScoreOptionsMenu.vue'

vi.mock('../../src/vue/chart/export-excerpt', () => ({
  excerptGp: vi.fn(async () => { throw new Error('Falha no recorte.') }),
  excerptMidi: vi.fn(async () => { throw new Error('Falha no recorte.') }),
}))

const TEXT = '{x_titan_score: src="https://files.test/solo.gp" track=1 start=1 end=2 name="Solo"}'

describe('score options excerpt error', () => {
  afterEach(() => {
    document.body.querySelectorAll('.titan-chordpro-score-sheet').forEach((el) => el.remove())
  })

  it('clears the excerpt error when the menu closes and reopens', async () => {
    const wrapper = mount(ScoreOptionsMenu, {
      attachTo: document.body,
      props: {
        label: 'Solo',
        view: 'tab',
        tabAvailable: true,
        rhythm: 'default',
        noteNames: false,
        zoom: 0,
        zoomLabel: '110%',
        text: TEXT,
        bytes: new Uint8Array([1, 2, 3]),
      },
    })
    try {
      await wrapper.get('button[aria-label="Opções de Solo"]').trigger('click')
      await flushPromises()
      const sheet = () => document.body.querySelector('.titan-chordpro-score-sheet')!
      expect(sheet()).toBeTruthy()
      const gp = sheet().querySelector<HTMLButtonElement>('[data-download-excerpt-gp]')!
      expect(gp).toBeTruthy()
      gp.click()
      await vi.waitFor(() => {
        expect(sheet().querySelector('[role="alert"]')?.textContent).toContain('Falha no recorte.')
      })
      // Closing clears the error; reopening starts clean.
      await wrapper.get('button[aria-label="Opções de Solo"]').trigger('click')
      await flushPromises()
      expect(document.body.querySelector('.titan-chordpro-score-sheet')).toBeNull()
      await wrapper.get('button[aria-label="Opções de Solo"]').trigger('click')
      await flushPromises()
      expect(sheet().querySelector('[role="alert"]')).toBeNull()
    } finally {
      wrapper.unmount()
    }
  })
})
