import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/vue/titan-chordpro.css', 'utf8')

/** z-index of the first rule whose selector list contains exactly `selector`. */
function zIndexOf(selector: string): number | null {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const head = (m[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, ' ')
    const parts = head.split(',').map((s) => s.trim().replace(/\s+/g, ' '))
    if (!parts.includes(selector)) continue
    const z = (m[2] ?? '').match(/z-index\s*:\s*(-?\d+)/)
    if (z) return Number(z[1])
  }
  return null
}

describe('ALPHATAB-L4 fix4 F01: Ouvir bar stays above the header chrome', () => {
  it('sticky Ouvir bar paints above the z-12 chrome so Pausar stays tappable', () => {
    const listen = zIndexOf('.titan-chordpro-listen')
    expect(listen, '.titan-chordpro-listen has no z-index').not.toBeNull()
    // The identity chrome overlays the scroller at z-index 12 (see
    // TitanChordpro.vue). A sticky bar below it slides under the header
    // title at the followed scroll position and the real tap never pauses.
    expect(listen! > 12, `.titan-chordpro-listen z-index ${listen} must beat the z-12 chrome`).toBe(true)
    // The whole-song head's "Só partitura/Cifra" control sits at z-13; the
    // bar must win that tie too (the chrome comes later in the DOM).
    expect(listen! > 13, `.titan-chordpro-listen z-index ${listen} must beat the z-13 song head`).toBe(true)
  })
})
