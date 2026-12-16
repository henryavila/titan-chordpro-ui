import { afterEach, expect, it, vi } from 'vitest'
import type { ScoreNote } from '../../src/core'

const imported = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('vexflow', () => imported.value)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

// The double reads only the option names used by the selected VexFlow major.
// Everything beyond this boundary is exercised by the SVG browser test.
function engine(major: 4 | 5) {
  const voices: Record<string, number>[] = []
  const ties: unknown[] = []
  class Shape {
    setStyle() { return this }
    setContext() { return this }
    draw() { return this }
    addClef() { return this }
    addTimeSignature() { return this }
    getNoteStartX() { return 50 }
    setNoteStartX() { return this }
    getYForTopText() { return 10 }
    getAbsoluteX() { return 100 }
  }
  class Voice extends Shape {
    constructor(time: Record<string, number>) {
      super()
      const beats = time[major === 5 ? 'numBeats' : 'num_beats'] ?? 4
      const value = time[major === 5 ? 'beatValue' : 'beat_value'] ?? 4
      if (major === 5 && !Number.isInteger(beats)) throw new Error('Invalid meter')
      voices.push({ beats, value })
    }
    setStrict() { return this }
    addTickables() { return this }
  }
  class StaveTie extends Shape {
    constructor(options: Record<string, unknown>) {
      super()
      const first = options[major === 5 ? 'firstNote' : 'first_note']
      const last = options[major === 5 ? 'lastNote' : 'last_note']
      if (!first || !last) throw new Error('Tie needs endpoints')
      ties.push({ first, last })
    }
  }
  class Renderer {
    static Backends = { SVG: 1 }
    constructor(host: HTMLElement) {
      host.innerHTML = `<svg><text font-family="${major === 5 ? 'Academico, Bravura' : 'Arial'}">3</text><text font-family="Bravura,Academico">glyph</text></svg>`
    }
    resize() {}
    getContext() {
      return { setFillStyle() {}, setStrokeStyle() {}, save() {}, restore() {}, setFont() {}, fillText() {} }
    }
  }
  class Formatter {
    joinVoices() { return this }
    format() { return this }
  }
  const V = { Voice, StaveTie, Renderer, Formatter, Stave: Shape, TabStave: Shape, StaveNote: Shape, TabNote: Shape, BarNote: Shape }
  return { V, voices, ties }
}

for (const major of [4, 5] as const) for (const dur of ['h', '8', '16'] as const) {
  it(`score draw preserves voice duration, ties and TAB font on VexFlow ${major} ending in ${dur}`, async () => {
    const { V, voices, ties } = engine(major)
    vi.stubGlobal(major === 5 ? 'VexFlow' : 'Vex', major === 5 ? V : { Flow: V })
    const { loadVex, drawScore } = await import('../../src/vue/edit/score-draw')
    await loadVex()
    const host = document.createElement('div')
    const notes: ScoreNote[] = [{ midi: 60, dur: 'w' }, { midi: 62, dur }]
    expect(drawScore(host, notes, { time: '3/4' })).not.toBeNull()
    expect(voices).toHaveLength(2)
    for (const voice of voices) expect(voice.beats! * 4 / voice.value!).toBe(4 + ({ h: 2, '8': 0.5, '16': 0.25 }[dur]))
    expect(ties).toHaveLength(2)
    expect(host.querySelector('text')?.getAttribute('font-family')).toContain('Space Mono')
    expect(host.querySelectorAll('text')[1]?.getAttribute('font-family')).toBe('Bravura,Academico')
  })
}

for (const via of ['global', 'import'] as const) {
  it(`score waits for VexFlow 5 fonts via ${via} before synchronous drawing is ready`, async () => {
    let finish!: () => void
    const loadFonts = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const V = { ...engine(5).V, loadFonts }
    if (via === 'global') vi.stubGlobal('VexFlow', V)
    else imported.value = { VexFlow: V, default: V }
    const { loadVex, vexNow } = await import('../../src/vue/edit/score-draw')
    expect(vexNow()).toBeNull()
    const pending = loadVex()
    await vi.waitFor(() => expect(loadFonts).toHaveBeenCalledWith('Bravura', 'Academico'))
    expect(vexNow()).toBeNull()
    finish()
    expect(await pending).toBe(V)
    expect(vexNow()).toBe(V)
    expect(await loadVex()).toBe(V)
    expect(loadFonts).toHaveBeenCalledTimes(1)
  })
}

it('score falls back when VexFlow font loading fails', async () => {
  vi.stubGlobal('VexFlow', { loadFonts: () => Promise.reject(new Error('offline')) })
  const { loadVex, vexNow } = await import('../../src/vue/edit/score-draw')
  expect(await loadVex()).toBeNull()
  expect(vexNow()).toBeNull()
})
