import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/vue/titan-chordpro.css', 'utf8')

/** Specificity (a,b,c) of a single selector. */
function spec(sel: string): [number, number, number] {
  const a = (sel.match(/#/g) ?? []).length
  const b =
    (sel.match(/\.[\w-]+/g) ?? []).length +
    (sel.match(/:[\w-]+(\([^)]*\))?/g) ?? []).length +
    (sel.match(/\[[^\]]+\]/g) ?? []).length
  const atoms = sel.split(/[\s>+~]+/).filter(Boolean)
  let c = 0
  for (const atom of atoms) {
    const m = atom.match(/^[a-zA-Z][\w-]*/)
    if (m && m[0] !== '*') c += 1
  }
  return [a, b, c]
}

function cmp(x: [number, number, number], y: [number, number, number]): number {
  for (let i = 0; i < 3; i++) {
    const xi = x[i] ?? 0
    const yi = y[i] ?? 0
    if (xi !== yi) return xi < yi ? -1 : 1
  }
  return 0
}

/** All rule selectors in order, split from comma lists. */
function rules(): string[] {
  const out: string[] = []
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    const head = m[1] ?? ''
    for (const part of head.split(',')) {
      const s = part.trim().replace(/\s+/g, ' ')
      if (s) out.push(s)
    }
  }
  return out
}

describe('FAIXAS-T5B review fixes', () => {
  // F01 (selector specificity) and F03 (panel height cap) were word games:
  // they passed even when the pill rule won or the cap missed the viewer.
  // Their behaviour now lives in tests/browser/audio-tracks.spec.ts, which
  // reads computed colours and the panel/sheet boxes in a real viewer.
  it('F02: selected row and close button beat the root button reset', () => {
    const reset = '.titan-chordpro-root button'
    const resetSpec = spec(reset)
    const all = rules()
    // The selected row's button must stay chord-coloured: some rule matching
    // the is-on main (not only the dimmed is-off one) beats the reset.
    const onMain = all.filter(
      (s) => s.includes('.titan-chordpro-audio-tracks-main') && s.includes('.is-on'),
    )
    const closeBase = all.filter(
      (s) => s.includes('.titan-chordpro-audio-tracks-close') && !s.includes(':'),
    )
    expect(onMain.length).toBeGreaterThan(0)
    expect(closeBase.length).toBeGreaterThan(0)
    const onWins = onMain.some((s) => cmp(spec(s), resetSpec) > 0)
    const closeWins = closeBase.some((s) => cmp(spec(s), resetSpec) > 0)
    expect(onWins, 'selected tracks-main loses to .titan-chordpro-root button').toBe(true)
    expect(closeWins, 'tracks-close loses to .titan-chordpro-root button').toBe(true)
  })
})
