import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

test('ouvir bar plays a fixture solo only after ▶, then closes cleanly', async ({ page }) => {
  const playerRequests: string[] = []
  page.on('request', (req) => {
    const url = req.url()
    if (/sonivox|\.sf[23]|alphatab\.worker|alphatab\.worklet|alphatab_worker/i.test(url)) {
      playerRequests.push(url)
    }
  })

  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=full-song.gp&track=5&start=46&end=49&listen=1')
  const card = page.locator('.titan-chordpro-external-score')
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  const trigger = page.getByRole('button', { name: 'Opções de Solo' })
  await expect(trigger).toBeVisible()

  // Nothing related to SoundFont or player worker/worklet loads at page start.
  expect(playerRequests).toEqual([])

  await trigger.click()
  await expect(page.getByRole('dialog', { name: 'Opções de Solo' })).toBeVisible()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  // Opening the bar alone requests no audio: the first ▶ decides.
  expect(playerRequests).toEqual([])
  await expect(bar).toHaveAttribute('data-listen-state', 'paused')

  // The bar fits a 390px phone without sideways scrolling, on finger-sized rows.
  const box = await bar.boundingBox()
  expect(box!.width).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const heights = await bar.locator('button').evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().height),
  )
  expect(heights.length).toBeGreaterThan(0)
  for (const height of heights) expect(height).toBeGreaterThanOrEqual(44)

  await bar.getByRole('button', { name: 'Tocar' }).click()

  // SoundFont and worker requests happen on demand.
  await expect
    .poll(() => playerRequests.filter((u) => /sonivox|\.sf3/i.test(u)).length, { timeout: 30000 })
    .toBeGreaterThan(0)
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })

  const tickOf = () => bar.getAttribute('data-listen-tick').then((v) => Number(v))
  await expect.poll(tickOf, { timeout: 15000 }).toBeGreaterThan(0)
  // Playing is already the confirmed state (playing + advancing time), so
  // progress from here is one more advancing tick, not a fixed sleep.
  const first = await tickOf()
  // The tick advances with the sounding engine; under a parallel gate the
  // worker can stall, so poll instead of a fixed wait.
  await expect.poll(tickOf, { timeout: 15000 }).toBeGreaterThan(first)

  // ❚❚ pauses, ✕ stops and removes the bar and the hidden player host.
  // ALPHATAB-L4 fix 5: the sticky bar keeps ❚❚ under the finger, so the tap
  // must land on the button itself. Hit-test with elementFromPoint, then a
  // real pointer click (no evaluate(el.click()) bypass) proves it pauses.
  const pauseBtn = bar.getByRole('button', { name: 'Pausar' })
  await expect(pauseBtn).toBeVisible()
  const soloHit = await pauseBtn.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const t = document.elementFromPoint(x, y) as HTMLElement | null
    const btn = t?.closest?.('button')
    return {
      label: btn?.getAttribute('aria-label') ?? null,
      same: btn === el || (el as HTMLElement).contains(t),
      tag: t?.tagName ?? null,
      cls: String((t as HTMLElement | null)?.className ?? '').slice(0, 120),
    }
  })
  expect(soloHit.same, `❚❚ covered by ${soloHit.tag}.${soloHit.cls}`).toBe(true)
  expect(soloHit.label).toBe('Pausar')
  await pauseBtn.click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.locator('[data-titan-chordpro-score-player]')).toHaveCount(0)

  expect(errors).toEqual([])
})
