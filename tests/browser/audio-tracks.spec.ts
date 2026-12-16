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
      '[data-audio-track-row][data-audio-track="Piano"][data-audio-group="Só instrumento"] button.titan-chordpro-audio-tracks-main',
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
  // The viewer root keeps a 460px min-height for real pages; drop it here so
  // the viewer under test is exactly the short frame, not the minimum.
  await page.addStyleTag({ content: '.titan-chordpro-root{min-height:0 !important}' })
  await page.evaluate((h) => {
    const f = document.getElementById('host-frame')
    if (f) {
      f.style.flex = 'none'
      f.style.height = `${h}px`
    }
  }, height)
}

async function viewerHeight(page: import('@playwright/test').Page) {
  const v = await viewerBox(page)
  return v.bottom - v.top
}

/** The viewer under test must really be the short frame in a taller window. */
async function expectShortViewer(page: import('@playwright/test').Page, viewer: number) {
  const h = await viewerHeight(page)
  expect(h, `viewer is the ${viewer}px frame, not the 460px minimum`).toBeGreaterThan(
    viewer - 8,
  )
  expect(h, `viewer is the ${viewer}px frame, not the 460px minimum`).toBeLessThan(
    viewer + 8,
  )
  const win = await page.evaluate(() => window.innerHeight)
  expect(h, 'viewer is shorter than the window, so a window-only cap would overflow').toBeLessThan(
    win - 50,
  )
}

async function bodyScrollsWithinItself(page: import('@playwright/test').Page) {
  const state = await page.locator('[data-audio-tracks-body]').evaluate((el) => ({
    scrollable: el.scrollHeight > el.clientHeight + 2,
  }))
  expect(state.scrollable, 'short viewer: the list itself scrolls').toBe(true)
}

/**
 * The list cap must track the viewer, not the window: with only a `vh` cap a
 * tall window lets the cap grow past a short viewer, and deleting the
 * viewer-relative rule below must fail this check.
 */
async function bodyCapWithinViewer(page: import('@playwright/test').Page, frac: number, sub: number) {
  const cap = await page
    .locator('[data-audio-tracks-body]')
    .evaluate((el) => parseFloat(getComputedStyle(el).maxHeight))
  const h = await viewerHeight(page)
  expect(cap, `list cap tracks the ${Math.round(h)}px viewer, not the window`).toBeLessThanOrEqual(
    frac * h - sub + 4,
  )
}

test('short viewers keep the list inside; the list scrolls within itself', async ({
  page,
}) => {
  // Desktop panel in a short viewer inside a taller window (phone landscape
  // width): the window-only cap would let the panel run past the viewer.
  await page.setViewportSize({ width: 844, height: 800 })
  await page.goto('/?audio=faixas')
  await embedViewer(page, 390)
  await expectShortViewer(page, 390)
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await listStaysInside(page, '.titan-chordpro-audio-tracks-panel')
  await bodyCapWithinViewer(page, 1, 250)
  await bodyScrollsWithinItself(page)
  await lastRowReachable(page)

  // Desktop panel in a short embedded viewer (1180 wide, 500 viewer).
  await page.setViewportSize({ width: 1180, height: 900 })
  await page.goto('/?audio=faixas')
  await embedViewer(page, 500)
  await expectShortViewer(page, 500)
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await listStaysInside(page, '.titan-chordpro-audio-tracks-panel')
  await bodyCapWithinViewer(page, 1, 210)
  await bodyScrollsWithinItself(page)
  await lastRowReachable(page)

  // Phone sheet in a short viewer inside a taller window: the window-only
  // sheet cap grows past the short viewer, so the cap must track the viewer.
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?audio=faixas')
  await embedViewer(page, 390)
  await expectShortViewer(page, 390)
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  await listStaysInside(page, '.titan-chordpro-bottom-sheet')
  await bodyCapWithinViewer(page, 0.8, 100)
  await bodyScrollsWithinItself(page)
  const sheetScrolls = await page.locator('.titan-chordpro-bottom-sheet').evaluate(
    (el) => el.scrollHeight > el.clientHeight + 2,
  )
  expect(sheetScrolls, 'the sheet itself stays put; only the list scrolls').toBe(false)
  await lastRowReachable(page)
})

/** Deterministic download: small bytes with Content-Length, delayed so the ring shows. */
async function stubPinDownload(page: import('@playwright/test').Page, delayMs = 500) {
  await page.route(/ref-audio.*?\.wav\?t=/, async (route) => {
    await new Promise((r) => setTimeout(r, delayMs))
    const body = Buffer.alloc(8192)
    await route.fulfill({
      status: 200,
      contentType: 'audio/wav',
      headers: { 'Content-Length': String(body.length) },
      body,
    })
  })
}

function pinOf(page: import('@playwright/test').Page, name: string, group: string) {
  return page.locator(
    `[data-audio-track-row][data-audio-track="${name}"][data-audio-group="${group}"] [data-audio-pin]`,
  )
}

test('keeps a track on the device, swaps with a toast, and removes it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 720 })
  await stubPinDownload(page)
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()

  const pinA = pinOf(page, 'Piano', 'Com guia')
  await pinA.click()
  await expect(pinA).toHaveAttribute('data-pin-state', 'busy')
  expect(await pinA.getAttribute('aria-label')).toContain('Guardando Piano · Com guia')
  await expect(pinA).toHaveAttribute('data-pin-state', 'saved', { timeout: 10000 })
  await page.locator('.titan-chordpro-audio-tracks-close').click()
  const kept = page.locator('[data-audio-kept]')
  await expect(kept).toContainText('No aparelho: Piano · Com guia')

  // Swap: while the new download runs, the previous kept track stays.
  await page.locator('[data-audio-tracks-open]').click()
  const pinB = pinOf(page, 'Piano', 'Só instrumento')
  await pinB.click()
  await expect(pinB).toHaveAttribute('data-pin-state', 'busy')
  await expect(pinA).toHaveAttribute('data-pin-state', 'saved')
  await expect(pinB).toHaveAttribute('data-pin-state', 'saved', { timeout: 10000 })
  await expect(pinA).toHaveAttribute('data-pin-state', 'none')
  await expect(page.locator('[data-titan-chordpro-toast]')).toContainText(
    'No aparelho: Piano · Só instrumento · Saiu Piano · Com guia',
  )
  await page.locator('.titan-chordpro-audio-tracks-close').click()
  await expect(kept).toContainText('No aparelho: Piano · Só instrumento')

  // Remove the kept track.
  await page.locator('[data-audio-tracks-open]').click()
  await pinOf(page, 'Piano', 'Só instrumento').click()
  await expect(pinOf(page, 'Piano', 'Só instrumento')).toHaveAttribute(
    'data-pin-state',
    'none',
  )
  await page.locator('.titan-chordpro-audio-tracks-close').click()
  await expect(kept).toHaveCount(0)
})

test('phone: keeps a track from the sheet and the card names it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stubPinDownload(page, 200)
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  const pin = pinOf(page, 'Piano', 'Com guia')
  await pin.click()
  await expect(pin).toHaveAttribute('data-pin-state', 'saved', { timeout: 10000 })
  await page.locator('.titan-chordpro-audio-tracks-close').click()
  await expect(page.locator('[data-audio-kept]')).toContainText('No aparelho: Piano')
})

test('phone: footer rule wraps instead of truncating', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?audio=faixas')
  await openCard(page)
  await page.locator('[data-audio-tracks-open]').click()
  await expect(page.locator('[data-audio-tracks]')).toBeVisible()
  const foot = page.locator(
    '[data-audio-tracks-foot] .titan-chordpro-audio-tracks-rule span',
  )
  await expect(foot).toBeVisible()
  await expect(foot).toContainText('Uma faixa por música fica no aparelho e toca sem rede.')
  const state = await foot.evaluate((el) => ({
    truncated: el.scrollWidth > el.clientWidth + 1,
    ellipsis: getComputedStyle(el).textOverflow,
    whiteSpace: getComputedStyle(el).whiteSpace,
    overflow: getComputedStyle(el).overflow,
  }))
  expect(state.truncated, 'footer text must wrap, never be cut').toBe(false)
  expect(state.ellipsis, 'footer must not use ellipsis').not.toBe('ellipsis')
  expect(state.whiteSpace, 'footer must wrap').not.toBe('nowrap')
})
