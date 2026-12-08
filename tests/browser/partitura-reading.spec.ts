import { expect, test } from '@playwright/test'

test('partitura reading drops the chord chart and keeps the staff in musical time', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-score')
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  const partitura = page.getByRole('button', { name: 'Partitura da música' })
  await expect(partitura).toBeVisible()
  await partitura.click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect(page.getByText('Linha da cifra com acordes')).toHaveCount(0)
  await expect(page.locator('[data-transpose-down]')).toHaveCount(0)
  await expect(page.locator('[data-fit]')).toHaveCount(0)
  const system = page.locator('[data-score-system]').first()
  await expect(system).toBeVisible()
  await expect.poll(async () => Number(await system.getAttribute('data-score-seconds'))).toBeGreaterThan(0)
  await expect(page.getByRole('button', { name: 'Diminuir a partitura' })).toBeVisible()
  await page.getByRole('group', { name: 'Cifra, letra ou partitura' }).getByRole('button', { name: 'Cifra', exact: true }).click()
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  await expect(page.locator('[data-score-system]')).toHaveCount(0)
})

test('partitura reading holds repeated bars and labels the repeated line', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-repeat')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const system = page.locator('[data-score-system]').first()
  await expect(system).toBeVisible()
  // The fixture's repeat close asks for 4 passes: alphaTab plays the opening
  // bar 4 times and the whole excerpt fits one system, so the line reads 4×.
  await expect(system).toHaveAttribute('data-score-plays', '4')
  await expect(system.locator('.titan-chordpro-score-plays')).toHaveText('Toca 4×')
  await expect
    .poll(async () => system.locator('.titan-chordpro-score-plays').evaluate((el) => getComputedStyle(el).fontSize))
    .toBe('11px')
  await expect
    .poll(async () => Number(await system.getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
})

test('partitura reading without repeats shows no play caption', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-score')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count()).toBeGreaterThan(0)
  await expect(page.locator('.titan-chordpro-score-plays')).toHaveCount(0)
  await expect(page.locator('[data-score-plays]')).toHaveCount(0)
})
