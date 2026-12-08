import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('renders alphaTex block as TAB with expected frets, switches to Partitura, and transposes only Partitura', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=alphatex')

  const card = page.locator('.titan-chordpro-notation-card', { hasText: 'Riff alphaTex' })
  await expect(card).toBeVisible()
  const svg = card.locator('.titan-chordpro-notation-paper svg').first()
  await expect(svg).toBeVisible({ timeout: 30000 })

  const tabFrets = await card.locator('.titan-chordpro-notation-paper svg text').allTextContents()
  expect(tabFrets).toEqual(expect.arrayContaining(['5', '7', '3']))

  const options = card.getByRole('button', { name: 'Opções de Riff alphaTex' })
  await options.click()
  const dialog = page.getByRole('dialog', { name: 'Opções de Riff alphaTex' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-download-score]')).toHaveCount(0)
  await expect(dialog.locator('[data-download-excerpt-gp]')).toHaveCount(0)
  await expect(dialog.locator('[data-download-excerpt-midi]')).toHaveCount(0)
  await expect(dialog.locator('[data-read-song]')).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Notas', exact: true }).click()
  await page.keyboard.press('Escape')

  await expect(card.getByLabel('Notas da TAB').locator('.titan-chordpro-note-name').first()).toHaveText('C')
  await page.locator('[data-transpose-up]').click()
  await page.locator('[data-transpose-up]').click()
  await expect(card.getByText('TAB no tom original')).toBeVisible()
  // TAB keeps the original frets (5 on G string = C).
  await expect(card.getByLabel('Notas da TAB').locator('.titan-chordpro-note-name').first()).toHaveText('C')

  await options.click()
  await dialog.getByRole('button', { name: 'Partitura', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(card.getByText('TAB no tom original')).toHaveCount(0)
  // Partitura transposes +2 semitones: C -> D.
  await expect(card.getByLabel('Notas da partitura').locator('.titan-chordpro-note-name').first()).toHaveText('D')
})

test('shows Portuguese error with line and column for invalid alphaTex while chart still renders', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=alphatex-erro')

  await expect(page.locator('.titan-chordpro-row').first()).toBeVisible()
  const card = page.locator('.titan-chordpro-notation-card', { hasText: 'Riff quebrado' })
  await expect(card).toBeVisible()
  const alert = card.getByRole('alert')
  await expect(alert).toBeVisible({ timeout: 30000 })
  await expect(alert).toContainText('Não foi possível ler a notação alphaTex:')
  await expect(alert).toContainText('(linha 2, coluna 2)')
})

test('PDF export with TAB includes alphaTex notation image', async ({ page }, info) => {
  await page.goto('/notation.html?pdf=1&file=alphatex')
  await page.getByRole('button', { name: 'Exportar', exact: true }).click({ force: true })
  await page.locator('[data-export="pdf"]').click()
  await expect(page.locator('[data-pdf-confirm]')).toBeVisible()
  await page.getByRole('radio', { name: 'TAB', exact: true }).check()
  const downloaded = page.waitForEvent('download')
  await page.locator('[data-pdf-download]').click()
  const download = await downloaded
  const path = info.outputPath('alphatex-tab.pdf')
  await download.saveAs(path)
  const pdf = await readFile(path)
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(pdf.includes(Buffer.from('/Subtype /Image'))).toBe(true)
})
