import { expect, test } from '@playwright/test'

async function openCard(page: import('@playwright/test').Page) {
  const player = page.locator('[data-audio-ref]')
  await player.waitFor()
  await player.locator('[data-audio-open]').click()
  await expect(page.locator('[data-audio-tracks-open]')).toBeVisible()
}

async function fitWithoutScrolling(page: import('@playwright/test').Page) {
  const rows = page.locator('[data-audio-track-row]')
  await expect(rows).toHaveCount(10)
  const flat = await page
    .locator('[data-audio-tracks-body]')
    .evaluate((el) => el.scrollHeight <= el.clientHeight + 1)
  expect(flat, '10 rows in 3 groups must fit without scrolling the list').toBe(true)
}

async function pickPianoSolo(page: import('@playwright/test').Page) {
  await page
    .locator(
      '[data-audio-track-row][data-audio-track="Piano"][data-audio-group="Só instrumento"] button',
    )
    .click()
  await expect(page.locator('[data-audio-tracks]')).toHaveCount(0)
  await expect(page.locator('[data-audio-tracks-open]')).toContainText('Piano · Só instrumento')
}

test('phone: sheet lists 10 tracks without scrolling, pick closes it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await expect(page.locator('.titan-chordpro-scrim')).toBeVisible()
  await fitWithoutScrolling(page)
  await pickPianoSolo(page)
})

test('desktop: panel replaces the card, 10 tracks without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 })
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  const panel = page.locator('.titan-chordpro-audio-tracks-panel')
  await expect(panel).toBeVisible()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await expect(page.locator('.titan-chordpro-scrim')).toHaveCount(0)
  await fitWithoutScrolling(page)
  await pickPianoSolo(page)
})

test('phone and desktop open the list in the dark theme', async ({ page }) => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 1180, height: 720 },
  ]) {
    await page.setViewportSize(size)
    await page.goto('/?audio=faixas')
    await page.selectOption('#host-theme', 'dark')
    await openCard(page)
    await page.locator('[data-audio-tracks-open]').click()
    await expect(page.locator('[data-audio-tracks]')).toBeVisible()
    await expect(page.locator('[data-audio-track-row]')).toHaveCount(10)
  }
})
