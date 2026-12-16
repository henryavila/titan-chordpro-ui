import { expect, test } from '@playwright/test'

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
function classes(text: string): number[] {
  return text.split(' · ').map((t) => {
    const m = /^([A-G])([#b]?)/.exec(t)
    expect(m, `note name parses: ${t}`).toBeTruthy()
    return (PC[m![1]!]! + (m![2] === '#' ? 1 : m![2] === 'b' ? -1 : 0) + 12) % 12
  })
}

/** Y positions of the engraved note heads: Bravura whole/half/quarter heads. */
function noteHeads(svg: string): Array<{ x: number; y: number }> {
  const heads: Array<{ x: number; y: number }> = []
  const re = /translate\(([0-9.\-eE+]+) ([0-9.\-eE+]+)\)[^<]*<text[^>]*>&#(\d+);/g
  let m: RegExpExecArray | null
  while ((m = re.exec(svg))) {
    const code = Number(m[3])
    if (code >= 57506 && code <= 57509) heads.push({ x: Number(m[1]), y: Number(m[2]) })
  }
  heads.sort((a, b) => a.x - b.x)
  return heads
}

/** One staff step (line to neighbouring space) from the full-width staff lines. */
function staffStep(svg: string): number {
  const ys: number[] = []
  const re = /<rect x="8" y="([0-9.]+)" width="([0-9.]+)" height="1\.287"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(svg))) {
    if (Number(m[2]) > 800) ys.push(Number(m[1]))
    if (ys.length >= 2) break
  }
  expect(ys.length, 'staff lines parse').toBeGreaterThanOrEqual(2)
  return (ys[1]! - ys[0]!) / 2
}

for (const engine of ['svg', 'html5'] as const) {
  test(`${engine}: score follows chart transposition, tab keeps its frets`, async ({ page }) => {
    await page.goto('/notation.html')
    const drawn = await page.evaluate(async ({ root, engine }) => {
      const { loadNotation } = await import(`${root}/src/vue/chart/notation-loader.ts`)
      const { drawNotation, PAPER_PALETTE } = await import(`${root}/src/vue/chart/notation-renderer.ts`)
      const url = (await import(`${root}/fixtures/notation/notes.gp?url`)).default
      const draw = async (mode: 'tab' | 'score', transpose: number, flats = false) => {
        const score = await loadNotation(new Uint8Array(await (await fetch(url)).arrayBuffer()))
        const systems = await drawNotation(score, { src: url, track: 1, start: 1 },
          { engine, mode, width: 900, scale: 1.1, palette: PAPER_PALETTE, noteNames: true, transpose, flats })
        return {
          names: systems.flatMap((s: { noteNames: Array<{ text: string }> }) => s.noteNames.map((n: { text: string }) => n.text)),
          svg: systems.map((s: { content: unknown }) => (typeof s.content === 'string' ? s.content : 'canvas')).join('\n'),
        }
      }
      return {
        tab0: await draw('tab', 0),
        tab2: await draw('tab', 2),
        score0: await draw('score', 0),
        score2: await draw('score', 2),
        scoreUp1: await draw('score', 1),
      }
    }, { root: `/@fs${process.cwd()}`, engine })
    // A note C written in the file shows as D with +2: here the file opens on F.
    expect(drawn.score0.names.length).toBeGreaterThan(0)
    expect(drawn.score0.names[0]).toBe('F')
    expect(drawn.score2.names).toHaveLength(drawn.score0.names.length)
    expect(drawn.score2.names[0]).toBe('G')
    for (let i = 0; i < drawn.score0.names.length; i++) {
      const before = classes(drawn.score0.names[i]!)
      const after = classes(drawn.score2.names[i]!)
      expect(after).toHaveLength(before.length)
      expect(after).toEqual(before.map((p) => (p + 2) % 12))
    }
    // C major up a semitone is D♭: the transposed key drives flat spellings.
    expect(drawn.scoreUp1.names.some((n: string) => n.includes('b'))).toBe(true)
    expect(drawn.scoreUp1.names.some((n: string) => n.includes('#'))).toBe(false)
    // The key signature itself moved: D major carries two sharps C major lacks.
    if (engine === 'svg') {
      const sharps = (svg: string) => svg.split('&#57954;').length - 1
      expect(sharps(drawn.score2.svg)).toBeGreaterThan(sharps(drawn.score0.svg))
      // The engraved heads themselves move: F up two semitones reads G, one
      // staff step higher. Names and key signatures are computed values; the
      // glyph positions prove the drawn staff follows the transposition.
      const heads0 = noteHeads(drawn.score0.svg)
      const heads2 = noteHeads(drawn.score2.svg)
      expect(heads0.length).toBeGreaterThan(0)
      expect(heads2).toHaveLength(heads0.length)
      const step = staffStep(drawn.score0.svg)
      expect(step).toBeGreaterThan(0)
      for (let i = 0; i < heads0.length; i++) {
        expect(heads2[i]!.y - heads0[i]!.y).toBeCloseTo(-step, 1)
      }
    }
    // TAB never moves: same frets, same names, same drawing.
    expect(drawn.tab2.names).toEqual(drawn.tab0.names)
    if (engine === 'svg') expect(drawn.tab2.svg).toBe(drawn.tab0.svg)
  })
}

test('svg: the combined view keeps the file key and the card warns about the original key', async ({ page }) => {
  await page.goto('/notation.html')
  const drawn = await page.evaluate(async ({ root }) => {
    const { loadNotation } = await import(`${root}/src/vue/chart/notation-loader.ts`)
    const { drawNotation, PAPER_PALETTE } = await import(`${root}/src/vue/chart/notation-renderer.ts`)
    const url = (await import(`${root}/fixtures/notation/notes.gp?url`)).default
    const draw = async (transpose: number) => {
      const score = await loadNotation(new Uint8Array(await (await fetch(url)).arrayBuffer()))
      const systems = await drawNotation(score, { src: url, track: 1, start: 1 },
        { engine: 'svg', mode: 'tab', combined: true, width: 900, scale: 1.1, palette: PAPER_PALETTE, transpose })
      return systems.map((s: { content: unknown }) => (typeof s.content === 'string' ? s.content : 'canvas')).join('\n')
    }
    return { combined0: await draw(0), combined2: await draw(2) }
  }, { root: `/@fs${process.cwd()}` })
  // Neither the staff nor the TAB moves: the combined drawing stays in the
  // file's key, so +2 renders exactly like 0.
  expect(drawn.combined2).toBe(drawn.combined0)
  // The TAB keeps the frets of the file.
  const tabFrets = (svg: string) => [...svg.matchAll(/<text[^>]*>(\d)<\/text>/g)].map(m => m[1])
  const frets0 = tabFrets(drawn.combined0)
  const frets2 = tabFrets(drawn.combined2)
  expect(frets0.length).toBeGreaterThan(0)
  expect(frets2).toEqual(frets0)
  expect([...new Set(frets0)].sort()).toEqual(['1', '2', '3', '4'])
  // The card says the TAB stays in the original key while the chart is transposed.
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-score')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: 'Pauta da música' })
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await card.getByRole('button', { name: 'Opções de Pauta da música' }).click()
  await page.getByRole('button', { name: 'Exibição' }).click()
  await page.getByRole('button', { name: 'TAB e Partitura juntas' }).click()
  await page.keyboard.press('Escape')
  await expect(card.getByText('TAB no tom original')).toHaveCount(0)
  await page.locator('[data-transpose-up]').click()
  await page.locator('[data-transpose-up]').click()
  await expect(card.getByText('TAB no tom original')).toBeVisible()
})

test('svg: the tritone spells sharps unless flats asks for flats', async ({ page }) => {
  await page.goto('/notation.html')
  const drawn = await page.evaluate(async ({ root }) => {
    const { loadNotation } = await import(`${root}/src/vue/chart/notation-loader.ts`)
    const { drawNotation, PAPER_PALETTE } = await import(`${root}/src/vue/chart/notation-renderer.ts`)
    const url = (await import(`${root}/fixtures/notation/notes.gp?url`)).default
    const draw = async (flats: boolean) => {
      const score = await loadNotation(new Uint8Array(await (await fetch(url)).arrayBuffer()))
      const systems = await drawNotation(score, { src: url, track: 1, start: 1 },
        { engine: 'svg', mode: 'score', width: 900, scale: 1.1, palette: PAPER_PALETTE, noteNames: true, transpose: 6, flats })
      return {
        names: systems.flatMap((s: { noteNames: Array<{ text: string }> }) => s.noteNames.map((n: { text: string }) => n.text)),
        svg: systems.map((s: { content: unknown }) => (typeof s.content === 'string' ? s.content : 'canvas')).join('\n'),
      }
    }
    return { sharp: await draw(false), flat: await draw(true) }
  }, { root: `/@fs${process.cwd()}` })
  expect(drawn.sharp.names.length).toBeGreaterThan(0)
  expect(drawn.sharp.names.some((n: string) => n.includes('#'))).toBe(true)
  expect(drawn.sharp.names.some((n: string) => n.includes('b'))).toBe(false)
  expect(drawn.flat.names.some((n: string) => n.includes('b'))).toBe(true)
  expect(drawn.flat.names.some((n: string) => n.includes('#'))).toBe(false)
  expect(drawn.flat.svg).not.toBe(drawn.sharp.svg)
})

test('transposing the chart marks TAB as original and moves the staff', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-score')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: 'Pauta da música' })
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await expect(card.getByText('TAB no tom original')).toHaveCount(0)
  const options = card.getByRole('button', { name: 'Opções de Pauta da música' })
  await options.click()
  await page.getByRole('button', { name: 'Notas', exact: true }).click()
  await expect(card.getByLabel('Notas da TAB').locator('.titan-chordpro-note-name').first()).toHaveText('F')
  await page.keyboard.press('Escape')
  await page.locator('[data-transpose-up]').click()
  await page.locator('[data-transpose-up]').click()
  await expect(card.getByText('TAB no tom original')).toBeVisible()
  // TAB keeps the frets of the file.
  await expect(card.getByLabel('Notas da TAB').locator('.titan-chordpro-note-name').first()).toHaveText('F')
  await options.click()
  await page.getByRole('button', { name: 'Partitura', exact: true }).click()
  await page.keyboard.press('Escape')
  // The staff follows the chart: F up two semitones reads G.
  await expect(card.getByLabel('Notas da partitura').locator('.titan-chordpro-note-name').first()).toHaveText('G')
  await page.locator('[data-transpose-down]').click()
  await page.locator('[data-transpose-down]').click()
  await options.click()
  await page.getByRole('button', { name: 'TAB', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(card.getByText('TAB no tom original')).toHaveCount(0)
  await expect(card.getByLabel('Notas da TAB').locator('.titan-chordpro-note-name').first()).toHaveText('F')
})
