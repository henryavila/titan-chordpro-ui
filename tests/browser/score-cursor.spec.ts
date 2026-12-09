import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

type ListenBeat = { s: number; x: number; key: string }
type TrailEntry = { key: string | null; x: number }

/**
 * ALPHATAB-L3: cursor on the notes while Ouvir plays, tap a note to hear it.
 * Headless WebKit has no audio sink, so the SoundFont stays silent here.
 *
 * Slow-marked: under parallel load every wait below keys off real playback
 * signals (state + advancing position time + beat events), which can take a
 * while when five browser contexts warm up their synth workers at once.
 */
test.slow()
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

  // ▶ moves the cursor to the right once the worklet really sounds. The bar
  // only reports playing after the playing state AND advancing position
  // time, so this poll covers beat advance — fixture: 95 bpm eighth-note
  // steps ≈ 0.3 s each — not engine warm-up (which the state wait absorbs).
  // Both sides come from one DOM read: sister voices share the onset x
  // (a rest can sit a hair left of the notes), and later systems restart x,
  // so only "a new beat further right in the same render" counts.
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  const firstKey = beats[0]!.key
  await expect
    .poll(
      () =>
        systems.evaluate((el, first: string) => {
          const raw = el.getAttribute('data-listen-beats')
          const cur = el.querySelector('[data-listen-cursor]')
          if (!raw || !cur) return null
          const list = JSON.parse(raw) as Array<{ key: string; x: number }>
          const at = list.find((b) => b.key === cur.getAttribute('data-beat-key'))
          const start = list[0]
          if (!at || !start || at.key === first) return null
          return at.x > start.x ? at.key : null
        }, firstKey),
      { timeout: 10000 },
    )
    .not.toBeNull()
  expect(await cursorKey()).not.toBe(firstKey)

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

  // ▶ starts AT the tapped beat: the bar only reports playing after real
  // playback is confirmed, so by the time it flips the cursor may already
  // have left the tap. The trail (recorded from before ▶) proves the start
  // position instead of a racy immediate sample: its first entry is the
  // tapped beat, the excerpt start never appears, and playback advances in
  // excerpt order past the tap.
  await startTrail()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  // Excerpt-order progress (not raw x: later systems restart x at the left
  // padding, and the beats snapshot rounds x — both can fake a same-beat
  // re-read). Rightward movement itself is proved at the top, where the
  // first beats share one system.
  const tappedAt = ordered.findIndex((b) => b.key === tapped.key)
  await expect
    .poll(
      async () => {
        const key = await cursorKey()
        return ordered.findIndex((b) => b.key === key)
      },
      { timeout: 10000 },
    )
    .toBeGreaterThan(tappedAt)
  const trail = await trailOf()
  await stopTrail()
  expect(trail.length).toBeGreaterThan(0)
  expect(trail[0]!.key).toBe(tapped.key)
  expect(Math.abs(trail[0]!.x - tapped.x)).toBeLessThanOrEqual(2)
  // Only the key proves "no rewind": later systems restart x at the same
  // left padding, so an x-proximity check false-positives on their downbeats.
  expect(
    trail.some((entry) => entry.key === firstBeat.key),
    `tap-play trail rewound to the excerpt start: ${JSON.stringify(trail.slice(0, 12))}`,
  ).toBe(false)
  // Playback moved forward in excerpt order, past the tap.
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
  // (lastIndexOf anchors at the landing: the playhead passed sought before,
  // but that older occurrence's successors predate the seek.)
  await startTrail()
  await tapBeat(sought)
  await expect.poll(cursorKey, { timeout: 10000 }).toBe(sought.key)
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 5000 })
  // Playback continues from the sought beat. The trail (complete record, no
  // sampling gaps) must contain a beat just past the landing: a no-op seek
  // would show sought briefly (optimistic cursor) then continue at pos + 1,
  // and stale beats in flight from the old playhead can only show indices
  // past pos — neither can produce the sought successor behind them. A
  // two-beat window tolerates one swallowed observer record under load.
  await expect
    .poll(
      async () => {
        const entries = await trailOf()
        const atSeek = entries.map((entry) => entry.key).lastIndexOf(sought.key)
        if (atSeek < 0) return false
        const after = entries.slice(atSeek + 1).map((entry) => entry.key)
        return [soughtPos + 1, soughtPos + 2].some((want) => after.includes(all[want]!.key))
      },
      { timeout: 15000 },
    )
    .toBe(true)
  await stopTrail()

  // Pause → ▶ resumes where it paused: the trail (recorded from before ▶)
  // proves the resume starts at the paused position and the excerpt start
  // never appears. No immediate sample: the confirmation can land up to a
  // beat after the state flips, so the cursor may already have moved.
  // Progress is measured in excerpt order (robust to system breaks).
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  const pausedKey = (await cursorKey())!
  const pausedX = await cursorLeft()
  const pausedAt = all.findIndex((b) => b.key === pausedKey)
  await startTrail()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  await expect
    .poll(
      async () => {
        const key = await cursorKey()
        return all.findIndex((b) => b.key === key)
      },
      { timeout: 10000 },
    )
    .toBeGreaterThan(pausedAt)
  const resumeTrail = await trailOf()
  await stopTrail()
  expect(resumeTrail.length).toBeGreaterThan(0)
  expect(resumeTrail[0]!.key).toBe(pausedKey)
  expect(Math.abs(resumeTrail[0]!.x - pausedX)).toBeLessThanOrEqual(2)
  expect(
    resumeTrail.some((entry) => entry.key === firstBeat.key),
    `resume trail rewound to the excerpt start: ${JSON.stringify(resumeTrail.slice(0, 12))}`,
  ).toBe(false)

  // ✕ removes the cursor.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(cursor).toHaveCount(0)
  await expect(systems).not.toHaveAttribute('data-listen-beats')

  expect(errors).toEqual([])
})
