import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

type ListenSnapshot = {
  source: string
  engine: string | null
  state: string
  timePosition: number
  tickPosition: number
  playbackSpeed: number
  isLooping: boolean
  rangeStart: number | null
  rangeEnd: number | null
  audioTime: number | null
  audioRate: number | null
} | null

/**
 * Beat keys are `${master}:${staff}:${voice}:${beat}` (see score-beat-map).
 * Same staff/voice and same bar: the trailing beat index must be within one.
 * Adjacent bars restart the beat counter, so any beat there still counts as
 * "within one beat" — the cursor only ever advances forward one beat at a time.
 */
function beatKeysWithinOneBeat(before: string | null, after: string | null): boolean {
  if (before === after) return true
  if (!before || !after) return false
  const b = before.split(':').map(Number)
  const a = after.split(':').map(Number)
  if (b.length !== 4 || a.length !== 4) return false
  const [bBar, bStaff, bVoice, bBeat] = b
  const [aBar, aStaff, aVoice, aBeat] = a
  if (
    bBar === undefined ||
    bStaff === undefined ||
    bVoice === undefined ||
    bBeat === undefined ||
    aBar === undefined ||
    aStaff === undefined ||
    aVoice === undefined ||
    aBeat === undefined
  ) {
    throw new Error(`beatKeysWithinOneBeat: expected 4 beat parts, got "${before}" -> "${after}"`)
  }
  if (
    [bBar, bStaff, bVoice, bBeat, aBar, aStaff, aVoice, aBeat].some(
      (n) => !Number.isInteger(n) || n < 0,
    )
  )
    return false
  if (bStaff === aStaff && bVoice === aVoice) {
    if (bBar === aBar) return Math.abs(bBeat - aBeat) <= 1
    if (Math.abs(bBar - aBar) === 1) return true
  }
  return false
}

/** Fresh live reading from the Ouvir player (time/tick from alphaTab, media time/rate from the backing-track audio). */
async function listenSnapshot(page: Page): Promise<ListenSnapshot> {
  return page.evaluate(() => {
    const fn = (window as unknown as { __titanListenSnapshot?: (() => ListenSnapshot) | null })
      .__titanListenSnapshot
    return typeof fn === 'function' ? fn() : null
  })
}

async function muteAllAudio(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll('audio').forEach((el) => {
      el.muted = true
    })
  })
}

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
  // Cursor baseline before ▶: while paused the cursor sits at the excerpt's
  // first beat, so any growth afterwards proves it follows the recording.
  // Reading the baseline after playback started races the excerpt end on a
  // slow machine (the cursor may already sit at the last beat).
  const cursor = page.locator('[data-listen-cursor]')
  await expect(cursor).toHaveCount(1)
  const cursorLeft = () =>
    cursor.evaluate((el) => parseFloat((el as HTMLElement).style.left || 'NaN'))
  const firstX = await cursorLeft()
  expect(firstX).not.toBeNaN()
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
  await expect.poll(cursorLeft, { timeout: 15000 }).toBeGreaterThan(firstX)

  // Back to Sintetizador stops playback and keeps the cursor position.
  // Pause first so the cursor is frozen: reading data-beat-key while still
  // playing races one beat of advance before the source switch stops
  // playback (seen: expected "0:0:0:1", received "0:0:0:2").
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  const key = await cursor.getAttribute('data-beat-key')
  await source.getByRole('radio', { name: 'Fonte Sintetizador' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await expect(bar).toHaveAttribute('data-listen-source', 'sintetizador')
  // Destroying the player drops the live engine again (not a sticky prop).
  await expect(bar).toHaveAttribute('data-listen-engine', 'none')
  await expect(cursor).toHaveCount(1)
  expect(await cursor.getAttribute('data-beat-key')).toBe(key)
  // The paused switch is stable: no drift after the switch.
  await page.waitForTimeout(500)
  expect(await cursor.getAttribute('data-beat-key')).toBe(key)
  await expect(bar).toHaveAttribute('data-listen-state', 'paused')

  // Switching while playing also stops playback, with the cursor staying
  // within one beat of where it was at the click.
  await source.getByRole('radio', { name: 'Fonte Gravação' }).click()
  await expect(bar).toHaveAttribute('data-listen-source', 'gravacao')
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  await expect(bar).toHaveAttribute('data-listen-engine', 'backing-track', { timeout: 30000 })
  const keyBeforeSwitch = await cursor.getAttribute('data-beat-key')
  await source.getByRole('radio', { name: 'Fonte Sintetizador' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await expect(bar).toHaveAttribute('data-listen-source', 'sintetizador')
  await expect(bar).toHaveAttribute('data-listen-engine', 'none')
  const keyAfterSwitch = await cursor.getAttribute('data-beat-key')
  expect(
    beatKeysWithinOneBeat(keyBeforeSwitch, keyAfterSwitch),
    `switch while playing: ${keyBeforeSwitch} -> ${keyAfterSwitch}`,
  ).toBe(true)

  // Sintetizador replays on the synthesizer engine.
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  await expect(bar).toHaveAttribute('data-listen-engine', 'synthesizer', { timeout: 30000 })

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})

/**
 * ALPHATAB-L6 (F03): a mid-file excerpt starts at its own mapped recording
 * time and stops at its end. syncpoints.gp flat sync points put bar 5 at
 * 6000 ms of the embedded audio (next sync at 10002 ms), so an excerpt
 * start=5/end=6 must sound audioTime ≈ 6000 — well after 0 — and rewind to
 * the excerpt start when it finishes without Repetir.
 */
test('gravação starts a mid-file excerpt at its mapped sync time and stops at its end', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=syncpoints.gp&track=1&start=5&end=6&listen=1')
  const card = page.locator('.titan-chordpro-external-score')
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('button', { name: 'Opções de Solo' }).click()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  await bar.getByRole('radio', { name: 'Fonte Gravação' }).click()
  await expect(bar).toHaveAttribute('data-listen-source', 'gravacao')

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect
    .poll(async () => (await listenSnapshot(page))?.engine, { timeout: 30000 })
    .toBe('backing-track')
  await muteAllAudio(page)
  // It really started: the live state says playing before we wait for the end.
  await expect.poll(async () => (await listenSnapshot(page))?.state, { timeout: 15000 }).toBe('playing')

  // Playback starts inside the excerpt at the excerpt's mapped recording
  // time (bar 5 → 6000 ms of the file's own audio; ±1500 ms fits inside the
  // ±2000 ms half-spacing to the next sync point at 10002 ms).
  const first = await listenSnapshot(page)
  expect(first).not.toBeNull()
  expect(first!.rangeStart).not.toBeNull()
  expect(first!.rangeEnd).not.toBeNull()
  expect(first!.rangeEnd!).toBeGreaterThan(first!.rangeStart!)
  expect(first!.tickPosition).toBeGreaterThanOrEqual(first!.rangeStart!)
  expect(first!.tickPosition).toBeLessThan(first!.rangeEnd!)
  expect(first!.audioTime).not.toBeNull()
  expect(first!.audioTime!).toBeGreaterThan(3000)
  expect(Math.abs(first!.audioTime! - 6000)).toBeLessThanOrEqual(1500)

  // Without Repetir the excerpt plays to its end, then pauses rewound to
  // the excerpt start (live tick and media time both back at the range start).
  await expect
    .poll(async () => (await listenSnapshot(page))?.state, { timeout: 30000 })
    .toBe('paused')
  const last = await listenSnapshot(page)
  expect(last).not.toBeNull()
  expect(last!.state).toBe('paused')
  expect(Math.abs(last!.tickPosition - last!.rangeStart!)).toBeLessThanOrEqual(960)
  expect(Math.abs(last!.audioTime! - 6000)).toBeLessThanOrEqual(1500)

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})

/**
 * ALPHATAB-L6 (F04, speed): Velocidade 50% really slows the recording — the
 * live playbackSpeed and the backing-track audio rate both read 0.5 and the
 * media time advances about half as fast as at 100%.
 */
test('gravação at 50% plays the recording slower', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=syncpoints.gp&track=1&start=5&end=6&listen=1')
  const card = page.locator('.titan-chordpro-external-score')
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('button', { name: 'Opções de Solo' }).click()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  await bar.getByRole('radio', { name: 'Fonte Gravação' }).click()
  await bar.getByRole('radio', { name: 'Velocidade 50%' }).click()

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect
    .poll(async () => (await listenSnapshot(page))?.engine, { timeout: 30000 })
    .toBe('backing-track')
  await muteAllAudio(page)

  const atHalf = await listenSnapshot(page)
  expect(atHalf).not.toBeNull()
  expect(atHalf!.playbackSpeed).toBe(0.5)
  expect(atHalf!.audioRate).toBe(0.5)

  async function mediaRatePerSecond(): Promise<number> {
    const before = await listenSnapshot(page)
    const wallStart = Date.now()
    await page.waitForTimeout(1200)
    const after = await listenSnapshot(page)
    expect(before?.state).toBe('playing')
    expect(after?.state).toBe('playing')
    return ((after!.audioTime! - before!.audioTime!) / (Date.now() - wallStart)) * 1000
  }

  const slowRate = await mediaRatePerSecond()
  expect(slowRate).toBeGreaterThan(250)
  expect(slowRate).toBeLessThan(750)

  await bar.getByRole('radio', { name: 'Velocidade 100%' }).click()
  const atFull = await listenSnapshot(page)
  expect(atFull!.playbackSpeed).toBe(1)
  expect(atFull!.audioRate).toBe(1)
  const fullRate = await mediaRatePerSecond()
  expect(fullRate).toBeGreaterThan(700)
  expect(fullRate).toBeLessThan(1300)
  expect(fullRate).toBeGreaterThan(slowRate * 1.4)

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})

/**
 * ALPHATAB-L6 (F04, loop): with Repetir the recording wraps back to the
 * excerpt start instead of stopping — the live tick jumps from near the
 * range end back to the range start (audio ≈ 6000 ms again) while playing.
 */
test('gravação with Repetir loops back to the excerpt start', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/notation.html?file=syncpoints.gp&track=1&start=5&end=6&listen=1')
  const card = page.locator('.titan-chordpro-external-score')
  await expect(card.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('button', { name: 'Opções de Solo' }).click()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  await bar.getByRole('radio', { name: 'Fonte Gravação' }).click()
  await bar.getByRole('button', { name: 'Repetir' }).click()
  await expect(bar.getByRole('button', { name: 'Repetir' })).toHaveAttribute('aria-pressed', 'true')

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect
    .poll(async () => (await listenSnapshot(page))?.engine, { timeout: 30000 })
    .toBe('backing-track')
  await muteAllAudio(page)
  await expect.poll(async () => (await listenSnapshot(page))?.state, { timeout: 15000 }).toBe('playing')
  expect((await listenSnapshot(page))?.isLooping).toBe(true)

  let sawNearEnd = false
  let wrapped: ListenSnapshot = null
  const deadline = Date.now() + 25000
  while (Date.now() < deadline) {
    const snap = await listenSnapshot(page)
    if (snap?.state === 'playing' && snap.rangeStart !== null && snap.rangeEnd !== null) {
      if (snap.tickPosition > snap.rangeEnd - 1920) sawNearEnd = true
      if (sawNearEnd && snap.tickPosition <= snap.rangeStart + 960) {
        wrapped = snap
        break
      }
    }
    await page.waitForTimeout(400)
  }
  expect(sawNearEnd).toBe(true)
  expect(wrapped).not.toBeNull()
  expect(wrapped!.state).toBe('playing')
  expect(Math.abs(wrapped!.audioTime! - 6000)).toBeLessThanOrEqual(1500)

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})
