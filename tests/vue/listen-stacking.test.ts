import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useChromeLayout } from '../../src/vue/use/useChromeLayout'

const css = readFileSync('src/vue/titan-chordpro.css', 'utf8')
const vue = readFileSync('src/vue/TitanChordpro.vue', 'utf8')
const layout = readFileSync('src/vue/use/useChromeLayout.ts', 'utf8')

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

/** Raw `top:` value of the first rule for `selector`. */
function topOf(selector: string): string | null {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const head = (m[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, ' ')
    const parts = head.split(',').map((s) => s.trim().replace(/\s+/g, ' '))
    if (!parts.includes(selector)) continue
    const top = (m[2] ?? '').match(/top\s*:\s*([^;]+);/)
    if (top) return top[1]!.trim()
  }
  return null
}

describe('ALPHATAB-L4 fix5: Ouvir bar sticks just below the top chrome', () => {
  it('sticky bar parks below the chrome instead of painting over it', () => {
    const listen = zIndexOf('.titan-chordpro-listen')
    expect(listen, '.titan-chordpro-listen has no z-index').not.toBeNull()
    // The identity chrome overlays the scroller at z-index 12. Fix 4 painted
    // the bar above it (z-16) so Pausar stayed tappable but the bar covered
    // Tom/Capo. Fix 5 parks the bar *below* the chrome instead: it must sit
    // above the notation (cursor z-2) and below the chrome and every menu.
    expect(listen! > 2, `.titan-chordpro-listen z-index ${listen} must stay above the notation`).toBe(true)
    expect(listen! < 12, `.titan-chordpro-listen z-index ${listen} must sit below the z-12 chrome`).toBe(true)
  })

  it('sticky offset reuses the measured chrome height, not a magic top', () => {
    const top = topOf('.titan-chordpro-listen')
    expect(top, '.titan-chordpro-listen has no top').not.toBeNull()
    expect(top!).toContain('--titan-chordpro-listen-top')
    // The app already measures the head with a ResizeObserver (headH) and
    // offsets content below it (pagePad / countTop). The sticky offset is the
    // same measure, exposed on the root — never a bare `top: 0`.
    expect(top!.trim()).not.toBe('0')
    expect(layout).toContain('listenTop')
    expect(vue).toContain('--titan-chordpro-listen-top')
  })

  it('ALPHATAB-L4 fix6: the bar stacks below the batida dock, never under it', () => {
    const width = ref(1280)
    const fs = ref(false)
    const scrolling = ref(false)
    const visibleDockBottom = ref(0)
    const headH = ref(56)
    const strumVisible = ref(false)
    const strumH = ref(0)
    const chrome = useChromeLayout({ width, fs, scrolling, visibleDockBottom, headH, strumVisible, strumH })
    const base = Number.parseFloat(chrome.countTop.value)
    expect(chrome.listenTop.value).toBe(`${base}px`)
    // With the batida strip open the bar clears it (dock height + gap).
    strumVisible.value = true
    strumH.value = 64
    expect(Number.parseFloat(chrome.listenTop.value)).toBe(base + 72)
  })
})
