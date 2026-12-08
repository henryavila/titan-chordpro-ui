import { expect, test } from '@playwright/test'

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
function classes(text: string): number[] {
  return text.split(' · ').map((t) => {
    const m = /^([A-G])([#b]?)/.exec(t)
    expect(m, `note name parses: ${t}`).toBeTruthy()
    return (PC[m![1]!]! + (m![2] === '#' ? 1 : m![2] === 'b' ? -1 : 0) + 12) % 12
  })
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
    }
    // TAB never moves: same frets, same names, same drawing.
    expect(drawn.tab2.names).toEqual(drawn.tab0.names)
    if (engine === 'svg') expect(drawn.tab2.svg).toBe(drawn.tab0.svg)
  })
}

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
