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

test('the selector reads chord-coloured next to a plain pill', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 720 })
  for (const theme of ['light', 'dark']) {
    await page.goto('/?audio=faixas')
    await page.selectOption('#host-theme', theme)
    await openCard(page)
    const sel = page.locator('[data-audio-tracks-open]')
    await expect(sel).toBeVisible()
    const got = await sel.evaluate((el) => {
      const cs = getComputedStyle(el)
      const root = el.closest('.titan-chordpro-root')!
      const probe = (prop: 'color' | 'borderColor', token: string) => {
        const span = document.createElement('span')
        span.style.setProperty(prop === 'color' ? 'color' : 'border-color', token)
        root.appendChild(span)
        const out = getComputedStyle(span)[prop]
        span.remove()
        return out
      }
      return {
        color: cs.color,
        border: cs.borderColor,
        chord: probe('color', 'var(--chord)'),
        edge: probe('borderColor', 'var(--chord-edge)'),
      }
    })
    expect(got.color, `selector text is the chord colour (${theme})`).toBe(got.chord)
    expect(got.border, `selector border is the chord edge (${theme})`).toBe(got.edge)

    await page.goto('/?audio=ambos')
    await page.selectOption('#host-theme', theme)
    await page.waitForSelector('[data-audio-ref]')
    await page.locator('[data-audio-open]').click()
    await expect(page.locator('[data-audio-kind] button').first()).toBeVisible()
    const pillBorder = await page
      .locator('[data-audio-kind] button:not(.is-on)')
      .first()
      .evaluate((el) => getComputedStyle(el).borderColor)
    expect(got.border, `selector border differs from a plain pill (${theme})`).not.toBe(
      pillBorder,
    )
  }
})

async function viewerBox(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const r = document.querySelector('[data-titan-chordpro-root]')!.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom }
  })
}

async function listBox(page: import('@playwright/test').Page, sel: string) {
  // The sheets rise in; measure once they land.
  await page.waitForTimeout(300)
  return page.locator(sel).evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom }
  })
}

async function listStaysInside(page: import('@playwright/test').Page, sel: string) {
  const v = await viewerBox(page)
  const b = await listBox(page, sel)
  expect(b.top, `${sel} top stays inside the viewer`).toBeGreaterThanOrEqual(v.top - 1)
  expect(b.bottom, `${sel} bottom stays inside the viewer`).toBeLessThanOrEqual(v.bottom + 1)
}

async function lastRowReachable(page: import('@playwright/test').Page) {
  await page.locator('[data-audio-tracks-body]').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  const ok = await page.evaluate(() => {
    const body = document.querySelector('[data-audio-tracks-body]')!
    const rows = [...document.querySelectorAll('[data-audio-track-row]')]
    const last = rows[rows.length - 1]!
    const bb = body.getBoundingClientRect()
    const lb = last.getBoundingClientRect()
    return lb.top >= bb.top - 1 && lb.bottom <= bb.bottom + 1
  })
  expect(ok, 'last row reachable by scrolling the list').toBe(true)
}

/** A short viewer in a taller window, like an embedded ficha. */
async function embedViewer(page: import('@playwright/test').Page, height: number) {
  await page.evaluate((h) => {
    const f = document.getElementById('host-frame')
    if (f) {
      f.style.flex = 'none'
      f.style.height = `${h}px`
    }
  }, height)
}

test('short viewers keep the list inside; the list scrolls within itself', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await listStaysInside(page, '.titan-chordpro-audio-tracks-panel')
  await lastRowReachable(page)

  for (const [width, height, viewer] of [
    [1180, 900, 500],
    [844, 800, 390],
  ] as const) {
    await page.setViewportSize({ width, height })
    await page.goto('/?audio=faixas')
    await embedViewer(page, viewer)
    await openCard(page)
    await page.locator('[data-audio-tracks-open]').click()
    await expect(page.locator('[data-audio-tracks]')).toBeVisible()
    await listStaysInside(page, '.titan-chordpro-audio-tracks-panel')
    await lastRowReachable(page)
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await listStaysInside(page, '.titan-chordpro-bottom-sheet')
  await lastRowReachable(page)
})
