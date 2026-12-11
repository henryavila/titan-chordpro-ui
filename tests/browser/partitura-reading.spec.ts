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
  // The header keeps the key control in the Partitura reading: the musician
  // transposes the same chart, and the staff follows it.
  await expect(page.locator('[data-transpose-down]')).toBeVisible()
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
  // Prove the single-system maximum instead of assuming it.
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBe(1)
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

test('partitura highlights the bar being played while it rolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false })))
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count()).toBeGreaterThan(2)
  await expect
    .poll(async () => Number(await systems.first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  // Stopped at the top, there is no band.
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
  await page.clock.install()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  const position = () => page.locator('[data-score-band]').evaluate((el) => {
    const nodes = [...document.querySelectorAll('[data-score-system]')]
    const system = el.closest('[data-score-system]')
    return { system: system ? nodes.indexOf(system) : -1, left: parseFloat((el as HTMLElement).style.left) || 0 }
  })
  const before = await position()
  await page.clock.runFor(5000)
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  const after = await position()
  expect(after.system > before.system || (after.system === before.system && after.left > before.left)).toBe(true)
  // The band sits exactly on the drawn bar: its left edge meets a barline
  // of the same system's own SVG (overlay and drawing share the page origin).
  // alphaTab's bar box starts just after its left separator (one engraved
  // line), so allow that; the old system-origin shift (6-8px) still fails.
  const aligned = await page.locator('[data-score-band]').evaluate((el) => {
    const system = el.closest('[data-score-system]')!
    const left = parseFloat((el as HTMLElement).style.left) || 0
    const lines = [...system.querySelectorAll('svg rect')]
      .map((r) => ({ x: parseFloat(r.getAttribute('x') || 'NaN'), w: parseFloat(r.getAttribute('width') || '0'), h: parseFloat(r.getAttribute('height') || '0') }))
      .filter((r) => Number.isFinite(r.x) && r.h > 30 && r.w < 3)
      .map((r) => r.x)
    return Math.min(...lines.map((x) => Math.abs(x - left)))
  })
  expect(aligned).toBeLessThan(3)
  // The wash stays behind the staff: the drawing paints above the band.
  const stacking = await page.locator('[data-score-band]').evaluate((el) => {
    const drawing = el.parentElement!.querySelector('.titan-chordpro-notation-drawing') as HTMLElement | null
    if (!drawing) return null
    return {
      band: parseFloat(getComputedStyle(el).zIndex),
      drawing: parseFloat(getComputedStyle(drawing).zIndex),
      position: getComputedStyle(drawing).position,
    }
  })
  expect(stacking).not.toBeNull()
  expect(stacking!.position).not.toBe('static')
  expect(stacking!.drawing).toBeGreaterThan(stacking!.band)
})

test('stopping at the top removes the band and solo cards never show one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false })))
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count()).toBeGreaterThan(2)
  await expect
    .poll(async () => Number(await systems.first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  // Stopped at the top, there is no band.
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
  // Rolling raises exactly one band, so the removal below is meaningful.
  await page.clock.install()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  // Pausing mid-song keeps the band; back at the top it is gone.
  await page.getByRole('button', { name: 'Parar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  await page.reload()
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBeGreaterThan(2)
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
  // A solo card in Cifra reading renders the notation but never the band.
  await page.getByRole('group', { name: 'Cifra, letra ou partitura' }).getByRole('button', { name: 'Cifra', exact: true }).click()
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  await expect(page.locator('[data-external-score] .titan-chordpro-notation-system').first()).toBeVisible()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
})

test('partitura labels the file section markers above the staff', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const chorus = page.locator('.titan-chordpro-score-marker', { hasText: 'Chorus' }).first()
  await expect.poll(async () => chorus.count()).toBeGreaterThan(0)
  await expect(chorus).toBeVisible()
  await expect
    .poll(async () => chorus.evaluate((el) => getComputedStyle(el).fontSize))
    .toBe('11px')
  // The label sits above its own bar: its left edge meets a barline of the
  // same system's SVG (markers share the band's page origin; the bar box
  // starts one engraved line after its left separator, hence < 3, not 0).
  const markerAligned = await chorus.evaluate((el) => {
    const system = el.closest('[data-score-system]')!
    const left = parseFloat((el as HTMLElement).style.left) || 0
    const lines = [...system.querySelectorAll('svg rect')]
      .map((r) => ({ x: parseFloat(r.getAttribute('x') || 'NaN'), w: parseFloat(r.getAttribute('width') || '0'), h: parseFloat(r.getAttribute('height') || '0') }))
      .filter((r) => Number.isFinite(r.x) && r.h > 30 && r.w < 3)
      .map((r) => r.x)
    return Math.min(...lines.map((x) => Math.abs(x - left)))
  })
  expect(markerAligned).toBeLessThan(3)
})
