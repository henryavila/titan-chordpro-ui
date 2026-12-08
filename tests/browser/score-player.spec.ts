import { expect, test } from '@playwright/test'

test('loads player only on demand, plays excerpt after user click, pauses, and cleans up on destroy', async ({
  page,
}) => {
  const playerRequests: string[] = []
  page.on('request', (req) => {
    const url = req.url()
    if (/sonivox|\.sf[23]|alphatab\.worker|alphatab\.worklet|alphatab_worker/i.test(url)) {
      playerRequests.push(url)
    }
  })

  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=notes.gp&player=1')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  await expect(page.locator('#player-start')).toBeVisible()

  // Nothing related to SoundFont or player worker/worklet loads at page start.
  expect(playerRequests).toEqual([])

  await page.locator('#player-start').click()
  await expect(page.locator('#player-status')).toHaveAttribute('data-available', 'true', {
    timeout: 15000,
  })
  await expect(page.locator('#player-status')).toHaveAttribute('data-ready', 'true', {
    timeout: 15000,
  })
  await expect(page.locator('#player-status')).toHaveAttribute('data-tick-cache', 'true')

  // SoundFont and worker requests must have happened on demand.
  expect(playerRequests.some((u) => /sonivox|\.sf3/i.test(u))).toBe(true)

  // Observe playing state and advancing position.
  await expect(page.locator('#player-status')).toHaveAttribute('data-state', 'playing', {
    timeout: 10000,
  })
  await expect
    .poll(
      async () => Number(await page.locator('#player-status').getAttribute('data-tick')),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0)
  await expect
    .poll(
      async () => Number(await page.locator('#player-status').getAttribute('data-ms')),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0)

  // Pause stops playback.
  await page.locator('#player-pause').click()
  await expect(page.locator('#player-status')).toHaveAttribute('data-state', 'paused', {
    timeout: 5000,
  })

  // Hidden container exists while active, and destroy removes it.
  await expect(page.locator('[data-titan-score-player]')).toHaveCount(1)
  await page.locator('#player-destroy').click()
  await expect(page.locator('[data-titan-score-player]')).toHaveCount(0)

  expect(errors).toEqual([])
})

test('limits playback to excerpt range, fires beats, supports speed/loop/stop, and never mutates score', async ({
  page,
}) => {
  const playerRequests: string[] = []
  page.on('request', (req) => {
    const url = req.url()
    if (/sonivox|\.sf[23]|alphatab\.worker|alphatab\.worklet|alphatab_worker/i.test(url)) {
      playerRequests.push(url)
    }
  })
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=full-song.gp&player=1&start=2&end=3&transpose=2&speed=0.75&loop=1')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  expect(playerRequests).toEqual([])

  await page.locator('#player-start').click()
  await expect(page.locator('#player-status')).toHaveAttribute('data-ready', 'true', {
    timeout: 15000,
  })
  await expect(page.locator('#player-status')).toHaveAttribute('data-mutated', 'false')

  const rangeStart = Number(await page.locator('#player-status').getAttribute('data-range-start'))
  const rangeEnd = Number(await page.locator('#player-status').getAttribute('data-range-end'))
  expect(rangeStart).toBeGreaterThan(0)
  expect(rangeEnd).toBeGreaterThan(rangeStart)

  await expect(page.locator('#player-status')).toHaveAttribute('data-state', 'playing', {
    timeout: 10000,
  })
  await expect
    .poll(
      async () => Number(await page.locator('#player-status').getAttribute('data-tick')),
      { timeout: 10000 },
    )
    .toBeGreaterThanOrEqual(rangeStart)
  await expect
    .poll(
      async () => Number(await page.locator('#player-status').getAttribute('data-beats')),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0)

  const currentTick = Number(await page.locator('#player-status').getAttribute('data-tick'))
  expect(currentTick).toBeLessThanOrEqual(rangeEnd)

  await page.locator('#player-stop').click()
  await expect(page.locator('#player-status')).toHaveAttribute('data-state', 'paused', {
    timeout: 5000,
  })
  await page.locator('#player-destroy').click()
  await expect(page.locator('[data-titan-score-player]')).toHaveCount(0)

  expect(errors).toEqual([])
})
