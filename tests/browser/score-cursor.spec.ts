import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

type ListenBeat = { s: number; x: number; key: string }

/**
 * ALPHATAB-L3: cursor on the notes while Ouvir plays, tap a note to hear it.
 * Headless WebKit has no audio sink, so the SoundFont stays silent here.
 */
test('ouvir cursor sits on the first beat, follows playback, and taps seek', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=full-song.gp&track=5&start=46&end=49&listen=1')
  const card = page.locator('.titan-chordpro-external-score')
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('button', { name: 'Opções de Solo' }).click()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  const systems = card.locator('.titan-chordpro-notation-systems')
  const cursor = page.locator('[data-listen-cursor]')

  const beatsOf = (): Promise<ListenBeat[]> =>
    systems.getAttribute('data-listen-beats').then((raw) => JSON.parse(raw!))
  const cursorLeft = () =>
    cursor.evaluate((el) => parseFloat((el as HTMLElement).style.left || 'NaN'))
  const cursorKey = () => cursor.getAttribute('data-beat-key')

  // Before the first ▶ the cursor sits on the first beat of the excerpt.
  await expect(cursor).toHaveCount(1)
  const beats = await beatsOf()
  expect(beats.length).toBeGreaterThan(2)
  expect(await cursorKey()).toBe(beats[0]!.key)
  expect(Math.abs((await cursorLeft()) - beats[0]!.x)).toBeLessThanOrEqual(2)
  await expect(cursor).toHaveAttribute('aria-hidden', 'true')

  // ▶ moves the cursor to the right within 2 s.
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  const firstKey = beats[0]!.key
  const firstLeft = await cursorLeft()
  await expect
    .poll(async () => cursorKey(), { timeout: 2000 })
    .not.toBe(firstKey)
  expect(await cursorLeft()).toBeGreaterThan(firstLeft)

  // Paused, the cursor stays where it stopped.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  const stoppedKey = await cursorKey()
  await page.waitForTimeout(600)
  expect(await cursorKey()).toBe(stoppedKey)

  // Clicking a later beat previews it and moves the cursor there.
  const tapTarget = async (fromKey: string, ahead: number): Promise<ListenBeat> => {
    const all = await beatsOf()
    const current = all.find((b) => b.key === fromKey)!
    const sameSystem = all.filter((b) => b.s === current.s)
    const at = sameSystem.findIndex((b) => b.key === fromKey)
    const target = sameSystem[Math.min(sameSystem.length - 1, at + ahead)]!
    const point = await systems.evaluate(
      (el, target: { s: number; x: number }) => {
        const system = el.children[target.s] as HTMLElement
        system.scrollIntoView({ block: 'center' })
        const rect = system.getBoundingClientRect()
        return { x: rect.left + target.x, y: rect.top + Math.min(rect.height, 120) / 2 }
      },
      { s: target.s, x: target.x },
    )
    await page.mouse.click(point.x, point.y)
    return target
  }
  const previewed = await tapTarget(stoppedKey!, 3)
  await expect.poll(cursorKey, { timeout: 10000 }).toBe(previewed.key)
  expect(Math.abs((await cursorLeft()) - previewed.x)).toBeLessThanOrEqual(2)

  // ▶ starts AT the tapped beat, then keeps playing; tapping while playing seeks.
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  // F03: the next ▶ starts at the tapped beat. The cursor already shows the
  // tapped beat from the preview, so asserting it right after ▶ would also
  // pass when playback restarts at the excerpt start. Instead wait for
  // playback to advance and prove the next beat follows the tap.
  await expect.poll(cursorKey, { timeout: 10000 }).not.toBe(previewed.key)
  const afterTap = (await cursorKey())!
  const ordered = await beatsOf()
  const tappedAt = ordered.findIndex((b) => b.key === previewed.key)
  const resumedAt = ordered.findIndex((b) => b.key === afterTap)
  expect(tappedAt).toBeGreaterThanOrEqual(0)
  expect(resumedAt).toBeGreaterThan(tappedAt)
  const sought = await tapTarget((await cursorKey())!, 2)
  await expect.poll(cursorKey, { timeout: 10000 }).toBe(sought.key)
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 5000 })

  // ✕ removes the cursor.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(cursor).toHaveCount(0)
  await expect(systems).not.toHaveAttribute('data-listen-beats')

  expect(errors).toEqual([])
})
