import { expect, test, type Page } from '@playwright/test'

const CARD = 'Solo do refrão'

async function openScoreOptions(page: Page, name = CARD) {
  const trigger = page.getByRole('button', { name: `Opções de ${name}` })
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
  await expect(page.getByRole('dialog', { name: `Opções de ${name}` })).toBeVisible()
}

async function openDisplay(page: Page) {
  const group = page.getByRole('button', { name: 'Exibição' })
  if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click()
  await expect(page.getByRole('group', { name: 'Mais faixas' })).toBeVisible()
}

/** Distinct staff-line rows of the first system (5 per partitura staff). */
async function staffRows(page: Page): Promise<number> {
  return page.locator('.titan-chordpro-notation-system').first().evaluate((el) => {
    const svg = el.querySelector('svg')!
    const ys = [...svg.querySelectorAll('rect')]
      .filter((r) => r.getAttribute('x') === '8' && Math.abs(Number(r.getAttribute('height')) - 1.755) < 0.01)
      .map((r) => Number(r.getAttribute('y')).toFixed(1))
    return [...new Set(ys)].length
  })
}

function firstSystemNames(page: Page) {
  return page.locator('.titan-chordpro-notation-system').first()
    .getByLabel('Notas da partitura').locator('.titan-chordpro-note-name')
}

test('Mais faixas draws a second staff per system and unchecking restores it', async ({ page }) => {
  await page.goto('/?chart=song-excerpt')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: CARD })
  const paper = card.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible({ timeout: 30000 })
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Partitura', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect.poll(() => staffRows(page), { timeout: 15000 }).toBe(5)
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Notas', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(firstSystemNames(page).first()).toBeVisible({ timeout: 15000 })
  const namesBefore = await firstSystemNames(page).count()
  expect(namesBefore).toBeGreaterThan(0)
  const before = await paper.innerHTML()
  await openScoreOptions(page)
  await openDisplay(page)
  const tracks = page.getByRole('group', { name: 'Mais faixas' })
  await expect(tracks.getByRole('button', { name: /referência/ })).toBeDisabled()
  await tracks.getByRole('button', { name: 'Tuomas' }).click()
  await expect.poll(() => staffRows(page), { timeout: 15000 }).toBe(10)
  // Note names still label only the reference track.
  await expect.poll(() => firstSystemNames(page).count()).toBe(namesBefore)
  expect(await paper.innerHTML()).not.toBe(before)
  await tracks.getByRole('button', { name: 'Tuomas' }).click()
  await expect.poll(() => staffRows(page), { timeout: 15000 }).toBe(5)
  await expect.poll(() => paper.innerHTML(), { timeout: 15000 }).toBe(before)
})

test('Uma linha só is one sideways-scrolling system and restores the rows', async ({ page }) => {
  await page.goto('/?chart=song-excerpt')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: CARD })
  const paper = card.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible({ timeout: 30000 })
  const systemsBefore = await page.locator('.titan-chordpro-notation-system').count()
  expect(systemsBefore).toBeGreaterThan(1)
  await openScoreOptions(page)
  await openDisplay(page)
  await page.getByRole('button', { name: 'Uma linha só' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.locator('.titan-chordpro-notation-system').count(), { timeout: 15000 }).toBe(1)
  const geom = await page.evaluate(() => {
    const system = document.querySelector('.titan-chordpro-notation-card .titan-chordpro-notation-system') as HTMLElement
    const paperEl = document.querySelector('.titan-chordpro-notation-card .titan-chordpro-notation-paper') as HTMLElement
    const cardEl = document.querySelector('.titan-chordpro-notation-card') as HTMLElement
    return {
      systemWidth: system?.getBoundingClientRect().width ?? 0,
      cardWidth: cardEl?.getBoundingClientRect().width ?? 0,
      scrollWidth: paperEl?.scrollWidth ?? 0,
      clientWidth: paperEl?.clientWidth ?? 0,
      layout: (document.querySelector('.titan-chordpro-notation-systems') as HTMLElement)?.dataset.layout,
    }
  })
  expect(geom.layout).toBe('single-line')
  expect(geom.systemWidth).toBeGreaterThan(geom.cardWidth)
  expect(geom.scrollWidth).toBeGreaterThan(geom.clientWidth)
  await openScoreOptions(page)
  await openDisplay(page)
  await page.getByRole('button', { name: 'Uma linha só' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.locator('.titan-chordpro-notation-system').count(), { timeout: 15000 }).toBe(systemsBefore)
})

test('Quebra do arquivo follows the file bars per system and trades with Uma linha só', async ({ page }) => {
  await page.goto('/?chart=song-excerpt')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: CARD })
  const paper = card.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible({ timeout: 30000 })
  await openScoreOptions(page)
  await openDisplay(page)
  await page.getByRole('button', { name: 'Quebra do arquivo' }).click()
  await expect(page.getByRole('button', { name: 'Quebra do arquivo' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Uma linha só' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Uma linha só' }).click()
  await expect(page.getByRole('button', { name: 'Uma linha só' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Quebra do arquivo' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Quebra do arquivo' }).click()
  await expect(page.getByRole('button', { name: 'Uma linha só' })).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')
  // With Mais faixas the file break still follows the reference track, not
  // the score-level default (4): track 5 defaults to 3 per line.
  await openScoreOptions(page)
  await openDisplay(page)
  await page.getByRole('group', { name: 'Mais faixas' }).getByRole('button', { name: 'Tuomas' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(async () => page.locator('.titan-chordpro-notation-system').count(), { timeout: 15000 }).toBe(3)
  expect(await page.locator('.titan-chordpro-notation-system').evaluateAll((els) =>
    els.map((el) => [el.getAttribute('data-first-bar'), el.getAttribute('data-last-bar')])))
    .toEqual([['46', '48'], ['49', '51'], ['52', '53']])
})

test('Quebra do arquivo keeps the file position of the stored breaks', async ({ page }) => {
  // Track 1 stores breaks in the file (7 5 5 …); bars 42-46 close a system,
  // so the 46-53 excerpt must open with a single-bar tail, not restart at 7.
  await page.goto('/?chart=song-excerpt-t1')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: CARD })
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({ timeout: 30000 })
  const model = await page.evaluate(async ({ root }: { root: string }) => {
    const { loadNotation } = await import(`${root}/src/vue/chart/notation-loader.ts`)
    const url = (await import(`${root}/fixtures/notation/full-song.gp?url`)).default
    const score = await loadNotation(new Uint8Array(await (await fetch(url)).arrayBuffer()))
    return {
      trackLayout: [...score.tracks[0].systemsLayout] as number[],
      trackDefault: score.tracks[0].defaultSystemsLayout as number,
    }
  }, { root: `/@fs${process.cwd()}` })
  // The test is void unless the file really stores bar counts for this track.
  expect(model.trackLayout.length).toBeGreaterThan(0)
  expect(model.trackLayout.slice(0, 3)).toEqual([7, 5, 5])
  // Systems from the file start at bar 1: [1-7],[8-12],…,[42-46],[47-51],[52-58].
  const expected: Array<[string, string]> = [['46', '46'], ['47', '51'], ['52', '53']]
  // The test is only meaningful when the file really breaks at bar 46:
  // a restart at the excerpt would draw [46-52],[53-53] instead.
  const breaks: number[] = []
  {
    let acc = 0
    for (const n of model.trackLayout) {
      acc += n
      breaks.push(acc)
    }
  }
  expect(breaks).toContain(46)
  await openScoreOptions(page)
  await openDisplay(page)
  await page.getByRole('button', { name: 'Quebra do arquivo' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(async () => page.locator('.titan-chordpro-notation-system').count(), { timeout: 15000 }).toBe(expected.length)
  const bars = await page.locator('.titan-chordpro-notation-system').evaluateAll((els) =>
    els.map((el) => [el.getAttribute('data-first-bar'), el.getAttribute('data-last-bar')]))
  expect(bars).toEqual(expected)
})

test('default drawing leaves the systems element without a layout flag', async ({ page }) => {
  await page.goto('/?chart=song-excerpt')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: CARD })
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({ timeout: 30000 })
  const hasLayout = await page.locator('.titan-chordpro-notation-systems').evaluate((el) => el.hasAttribute('data-layout'))
  expect(hasLayout).toBe(false)
})

test('excerpt layouts survive a reload', async ({ page }) => {
  await page.goto('/?chart=song-excerpt')
  const card = page.locator('.titan-chordpro-notation-card', { hasText: CARD })
  const paper = card.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible({ timeout: 30000 })
  await openScoreOptions(page)
  await openDisplay(page)
  await page.getByRole('group', { name: 'Mais faixas' }).getByRole('button', { name: 'Tuomas' }).click()
  await page.getByRole('button', { name: 'Uma linha só' }).click()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.locator('.titan-chordpro-notation-system').count(), { timeout: 15000 }).toBe(1)
  await page.reload()
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({ timeout: 30000 })
  await expect.poll(() => page.locator('.titan-chordpro-notation-system').count(), { timeout: 15000 }).toBe(1)
  await openScoreOptions(page)
  await openDisplay(page)
  await expect(page.getByRole('group', { name: 'Mais faixas' }).getByRole('button', { name: 'Tuomas' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Uma linha só' })).toHaveAttribute('aria-pressed', 'true')
})
