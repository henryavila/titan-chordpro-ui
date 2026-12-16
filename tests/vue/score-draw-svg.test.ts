import { afterEach, expect, it, vi } from 'vitest'
import { parseScore } from '../../src/core'

// jsdom has no font loader/canvas. Only those platform services are doubled;
// notes, meter, formatting, ties and SVG output come from the installed peer.
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetModules()
})

it('score draws real VexFlow SVG with tied notes in 3/4', async () => {
  vi.stubGlobal('FontFace', class {
    load() { return Promise.resolve(this) }
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 10, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 2, fontBoundingBoxAscent: 10, fontBoundingBoxDescent: 2 }),
  } as unknown as CanvasRenderingContext2D)
  const { loadVex, drawScore } = await import('../../src/vue/edit/score-draw')
  expect(await loadVex()).not.toBeNull()
  const parsed = parseScore('{x_titan_start_of_score: time=3/4}\n| c4:h~l c4:q~l | c4:q d4:h |\n{x_titan_end_of_score}')
  const host = document.createElement('div')
  expect(drawScore(host, parsed.notes, { time: parsed.meta.time })).not.toBeNull()
  expect(host.querySelector('svg')).not.toBeNull()
  // Musical glyphs inherit their font from SVG groups; TAB fret labels
  // carry an explicit text font that the renderer replaces.
  expect(host.querySelector('text[font-family*="Space Mono"]')).not.toBeNull()
  const ties = host.querySelectorAll('.vf-stavetie path')
  expect(ties).toHaveLength(2)
  for (const tie of ties) expect(tie.getAttribute('d')).toMatch(/[CQ]/i)
})
