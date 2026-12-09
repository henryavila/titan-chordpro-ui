import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

type ListenBeat = { s: number; x: number; key: string }
type TrailEntry = { key: string | null; x: number }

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
  const trailOf = (): Promise<TrailEntry[]> =>
    page.evaluate(() => (window as unknown as { __trail?: TrailEntry[] }).__trail ?? [])
  const startTrail = (): Promise<void> =>
    page.evaluate(() => {
      const w = window as unknown as { __trail?: TrailEntry[]; __obs?: MutationObserver }
      w.__trail = []
      const read = (): void => {
        const el = document.querySelector('[data-listen-cursor]') as HTMLElement | null
        if (!el) return
        w.__trail!.push({
          key: el.getAttribute('data-beat-key'),
          x: parseFloat(el.style.left || 'NaN'),
        })
      }
      read()
      w.__obs?.disconnect()
      const host = document.querySelector('.titan-chordpro-notation-systems')!
      w.__obs = new MutationObserver(read)
      w.__obs.observe(host, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'data-beat-key'],
      })
    })
  const stopTrail = (): Promise<void> =>
    page.evaluate(() => {
      const w = window as unknown as { __obs?: MutationObserver }
      w.__obs?.disconnect()
    })
  const tapBeat = async (target: ListenBeat): Promise<void> => {
    const point = await systems.evaluate(
      (el, t: { s: number; x: number }) => {
        const system = el.children[t.s] as HTMLElement
        system.scrollIntoView({ block: 'center' })
        const rect = system.getBoundingClientRect()
        return { x: rect.left + t.x, y: rect.top + Math.min(rect.height, 120) / 2 }
      },
      { s: target.s, x: target.x },
    )
    await page.mouse.click(point.x, point.y)
  }

  // Before the first ▶ the cursor sits on the first beat of the excerpt.
  await expect(cursor).toHaveCount(1)
  const beats = await beatsOf()
  expect(beats.length).toBeGreaterThan(6)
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

  // Tap a beat that is not the first one (the 5th visible beat): preview moves there.
  const ordered = await beatsOf()
  const firstBeat = ordered[0]!
  const tapped = ordered[4]!
  expect(tapped.key).not.toBe(firstBeat.key)
  await tapBeat(tapped)
  await expect.poll(cursorKey, { timeout: 10000 }).toBe(tapped.key)
  expect(Math.abs((await cursorLeft()) - tapped.x)).toBeLessThanOrEqual(2)

  // ▶ starts AT the tapped beat: the first cursor position observed after
  // playing is the tapped beat, and the excerpt start never appears.
  await startTrail()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  // Sample immediately: still on the tapped beat, not rewound to the start.
  expect(await cursorKey()).toBe(tapped.key)
  expect(Math.abs((await cursorLeft()) - tapped.x)).toBeLessThanOrEqual(2)
  // Then playback advances past the tap.
  await expect.poll(cursorKey, { timeout: 10000 }).not.toBe(tapped.key)
  const trail = await trailOf()
  await stopTrail()
  expect(trail.length).toBeGreaterThan(0)
  expect(trail[0]!.key).toBe(tapped.key)
  expect(Math.abs(trail[0]!.x - tapped.x)).toBeLessThanOrEqual(2)
  expect(trail.some((entry) => entry.key === firstBeat.key)).toBe(false)
  expect(trail.some((entry) => Math.abs(entry.x - firstBeat.x) <= 2)).toBe(false)
  // Playback moved forward in excerpt order, past the tap.
  const tappedAt = ordered.findIndex((b) => b.key === tapped.key)
  const afterTapKey = await cursorKey()
  const resumedAt = ordered.findIndex((b) => b.key === afterTapKey)
  expect(tappedAt).toBeGreaterThanOrEqual(0)
  expect(resumedAt).toBeGreaterThan(tappedAt)

  // Tapping while playing seeks there and keeps playing. Seek backward so
  // natural forward progress cannot satisfy the poll: a no-op seek would keep
  // advancing forward and never land back on the earlier beat.
  const current = (await cursorKey())!
  const all = await beatsOf()
  const pos = all.findIndex((b) => b.key === current)
  expect(pos).toBeGreaterThan(0)
  const soughtPos = Math.max(0, pos - 3)
  const sought = all[soughtPos]!
  expect(sought.key).not.toBe(current)
  await tapBeat(sought)
  await expect.poll(cursorKey, { timeout: 10000 }).toBe(sought.key)
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 5000 })
  // Playback continues from the sought beat: the next beat is its successor,
  // not the successor of where it was. A no-op seek would show sought briefly
  // (optimistic cursor) then advance to pos + 1.
  await expect.poll(cursorKey, { timeout: 10000 }).not.toBe(sought.key)
  const afterSeek = (await cursorKey())!
  const afterSeekPos = all.findIndex((b) => b.key === afterSeek)
  expect(afterSeekPos).toBeGreaterThan(soughtPos)
  expect(afterSeekPos).toBeLessThanOrEqual(pos)

  // Pause → ▶ resumes where it paused: the first x after resuming equals
  // the paused x, and the excerpt start never appears.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  const pausedKey = (await cursorKey())!
  const pausedX = await cursorLeft()
  await startTrail()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  expect(await cursorKey()).toBe(pausedKey)
  expect(Math.abs((await cursorLeft()) - pausedX)).toBeLessThanOrEqual(2)
  await expect
    .poll(async () => cursorKey(), { timeout: 10000 })
    .not.toBe(pausedKey)
  const resumeTrail = await trailOf()
  await stopTrail()
  expect(resumeTrail.length).toBeGreaterThan(0)
  expect(resumeTrail[0]!.key).toBe(pausedKey)
  expect(Math.abs(resumeTrail[0]!.x - pausedX)).toBeLessThanOrEqual(2)
  expect(resumeTrail.some((entry) => entry.key === firstBeat.key)).toBe(false)

  // ✕ removes the cursor.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(cursor).toHaveCount(0)
  await expect(systems).not.toHaveAttribute('data-listen-beats')

  expect(errors).toEqual([])
})
