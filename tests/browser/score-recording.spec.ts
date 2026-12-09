import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

/**
 * ALPHATAB-L6: the Ouvir bar follows the Guitar Pro 8 file's own recording.
 * Headless WebKit has no audio sink: the spec mutes the file's audio element
 * and only asserts state, position and cursor progress.
 */
test('ouvir follows the embedded recording through its sync points', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=syncpoints.gp&track=1&start=1&end=4&listen=1')
  const card = page.locator('.titan-chordpro-external-score')
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('button', { name: 'Opções de Solo' }).click()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused')
  await expect(bar).toHaveAttribute('data-listen-source', 'sintetizador')

  // Files with an embedded recording offer Sintetizador · Gravação.
  const source = bar.getByRole('radiogroup', { name: 'Fonte do som' })
  await expect(source).toBeVisible()
  await expect(source.getByRole('radio', { name: 'Fonte Sintetizador' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  const recording = source.getByRole('radio', { name: 'Fonte Gravação' })
  await expect(recording).toHaveAttribute('aria-checked', 'false')

  await recording.click()
  await expect(bar).toHaveAttribute('data-listen-source', 'gravacao')
  await expect(recording).toHaveAttribute('aria-checked', 'true')
  // No player yet: the engine reports none until the real player is ready.
  await expect(bar).toHaveAttribute('data-listen-engine', 'none')
  // Contagem is off in Gravação, with the reason in its accessible name.
  await expect(bar.getByRole('button', { name: 'Contagem indisponível na gravação' })).toBeDisabled()
  // Speed keeps working on the recording; loop loops the excerpt range.
  await expect(bar.getByRole('radio', { name: 'Velocidade 50%' })).toBeEnabled()
  await expect(bar.getByRole('button', { name: 'Repetir' })).toBeEnabled()

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  // The engine comes from the live alphaTab player (actualPlayerMode), not
  // the requested source: forcing the player to EnabledSynthesizer fails here.
  await expect(bar).toHaveAttribute('data-listen-engine', 'backing-track', { timeout: 30000 })
  // Mute the file's own audio; only the cursor and the position matter here.
  await page.evaluate(() => {
    document.querySelectorAll('audio').forEach((el) => {
      el.muted = true
    })
  })

  const tickOf = () => bar.getAttribute('data-listen-tick').then((v) => Number(v))
  await expect.poll(tickOf, { timeout: 15000 }).toBeGreaterThan(0)
  const first = await tickOf()
  await page.waitForTimeout(750)
  const second = await tickOf()
  expect(second).toBeGreaterThan(first)

  // The cursor follows the recording: its x grows while it plays.
  const cursor = page.locator('[data-listen-cursor]')
  await expect(cursor).toHaveCount(1)
  const cursorLeft = () =>
    cursor.evaluate((el) => parseFloat((el as HTMLElement).style.left || 'NaN'))
  const firstX = await cursorLeft()
  expect(firstX).not.toBeNaN()
  await expect.poll(cursorLeft, { timeout: 15000 }).toBeGreaterThan(firstX)

  // Back to Sintetizador stops playback and keeps the cursor position.
  const key = await cursor.getAttribute('data-beat-key')
  await source.getByRole('radio', { name: 'Fonte Sintetizador' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await expect(bar).toHaveAttribute('data-listen-source', 'sintetizador')
  // Destroying the player drops the live engine again (not a sticky prop).
  await expect(bar).toHaveAttribute('data-listen-engine', 'none')
  await expect(cursor).toHaveCount(1)
  expect(await cursor.getAttribute('data-beat-key')).toBe(key)

  // Sintetizador replays on the synthesizer engine.
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  await expect(bar).toHaveAttribute('data-listen-engine', 'synthesizer', { timeout: 30000 })

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})
