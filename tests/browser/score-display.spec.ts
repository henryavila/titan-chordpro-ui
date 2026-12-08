import { expect, test, type Page } from '@playwright/test'

async function openScoreOptions(page: Page, name = 'Solo') {
  const trigger = page.getByRole('button', { name: `Opções de ${name}` })
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  await expect(page.getByRole('dialog', { name: `Opções de ${name}` })).toBeVisible()
}

async function firstSystemHeight(page: Page): Promise<number> {
  return (await page.locator('.titan-chordpro-notation-system').first().boundingBox())?.height ?? 0
}

async function expectMenuOrder(page: Page, names: string[]) {
  const dialog = page.getByRole('dialog', { name: 'Opções de Solo' })
  const handles = []
  for (const name of names) handles.push(await dialog.getByRole('button', { name, exact: true }).elementHandle())
  for (let i = 0; i + 1 < handles.length; i++) {
    expect(await handles[i]!.evaluate((el, next) => Boolean(el.compareDocumentPosition(next!) & Node.DOCUMENT_POSITION_FOLLOWING), handles[i + 1])).toBe(true)
  }
}

test('keeps the Exibição group closed and the rows before it unchanged', async ({ page }) => {
  await page.goto('/notation.html?file=chords.gp')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page)
  const dialog = page.getByRole('dialog', { name: 'Opções de Solo' })
  await expect(dialog.getByRole('button', { name: 'Exibição' })).toHaveAttribute('aria-expanded', 'false')
  await expect(dialog.getByRole('button', { name: 'TAB e Partitura juntas' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Cancioneiro' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Barras de ritmo' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Diagramas do arquivo' })).toHaveCount(0)
  await expectMenuOrder(page, ['TAB', 'Partitura', 'Ler só a partitura', 'Padrão do trecho', 'Ritmo estendido', 'Ritmo na base', 'Sem ritmo', 'Notas', 'Exibição'])
})

test('TAB e Partitura juntas draws a taller system, locks the switch and persists', async ({ page }) => {
  await page.goto('/notation.html?file=chords.gp')
  const paper = page.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible()
  const before = await firstSystemHeight(page)
  await openScoreOptions(page)
  await expect(page.getByRole('button', { name: 'TAB', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Exibição' }).click()
  const together = page.getByRole('button', { name: 'TAB e Partitura juntas' })
  await expect(together).toBeVisible()
  await together.click()
  await expect(together).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'TAB', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Partitura', exact: true })).toBeDisabled()
  await expect.poll(() => firstSystemHeight(page)).toBeGreaterThan(before)
  const taller = await firstSystemHeight(page)
  await page.reload()
  await expect(paper.locator('svg').first()).toBeVisible()
  await expect.poll(() => firstSystemHeight(page)).toBe(taller)
  await openScoreOptions(page)
  await expect(page.getByRole('button', { name: 'TAB', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Partitura', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Exibição' }).click()
  await expect(page.getByRole('button', { name: 'TAB e Partitura juntas' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'TAB e Partitura juntas' }).click()
  await expect.poll(() => firstSystemHeight(page)).toBe(before)
  await expect(page.getByRole('button', { name: 'TAB', exact: true })).toBeEnabled()
})

test('Cancioneiro redraws bends and restores them when off', async ({ page }) => {
  await page.goto('/notation.html?file=bends.gp')
  const paper = page.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible()
  const before = await paper.innerHTML()
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Exibição' }).click()
  await page.getByRole('button', { name: 'Cancioneiro' }).click()
  await expect.poll(() => paper.innerHTML()).not.toBe(before)
  await page.getByRole('button', { name: 'Cancioneiro' }).click()
  await expect.poll(() => paper.innerHTML()).toBe(before)
})

test('Barras de ritmo adds a staff and restores the height when off', async ({ page }) => {
  await page.goto('/notation.html?file=chords.gp')
  const paper = page.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible()
  const before = await firstSystemHeight(page)
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Exibição' }).click()
  await page.getByRole('button', { name: 'Barras de ritmo' }).click()
  await expect.poll(() => firstSystemHeight(page)).toBeGreaterThan(before)
  await page.getByRole('button', { name: 'Barras de ritmo' }).click()
  await expect.poll(() => firstSystemHeight(page)).toBe(before)
})

test('Diagramas do arquivo shows the file chord shapes and hides them when off', async ({ page }) => {
  await page.goto('/notation.html?file=chords.gp')
  const paper = page.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible()
  const before = await firstSystemHeight(page)
  const plain = await paper.innerHTML()
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Exibição' }).click()
  await page.getByRole('button', { name: 'Diagramas do arquivo' }).click()
  await expect(page.getByRole('button', { name: 'Diagramas do arquivo' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => firstSystemHeight(page)).toBeGreaterThan(before)
  expect(await paper.innerHTML()).not.toBe(plain)
  // Chord names alone also grow the system and change the HTML, so require the
  // chord-diagram fret glyphs the file's shapes draw (U+E858, absent without
  // diagrams; the DOM serializes the SMuFL entity as the literal character).
  const diagramFret = String.fromCharCode(59480)
  await expect.poll(() => paper.innerHTML()).toContain(diagramFret)
  await expect(paper).not.toContainText(/rendered by|Tuning|Copyright/)
  await page.getByRole('button', { name: 'Diagramas do arquivo' }).click()
  await expect.poll(() => firstSystemHeight(page)).toBe(before)
  await expect.poll(() => paper.innerHTML()).not.toContain(diagramFret)
  await expect.poll(() => paper.innerHTML()).toBe(plain)
})

test('hides TAB e Partitura juntas when the file has no TAB', async ({ page }) => {
  await page.goto('/notation.html?file=piano.musicxml')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Exibição' }).click()
  await expect(page.getByRole('button', { name: 'TAB e Partitura juntas' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Cancioneiro' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Barras de ritmo' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Diagramas do arquivo' })).toBeVisible()
})
