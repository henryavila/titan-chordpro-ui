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

type StoredStart = {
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
  wall: number
}

type PlaybackRecorderState = {
  firstPlaying: StoredStart | null
  firstAudio: { time: number; rate: number | null; wall: number; kind: string } | null
  pausedAfterPlaying: StoredStart | null
  wrap: ListenSnapshot | null
  sawNearEnd: boolean
  seenPlaying: boolean
} | null

/**
 * In-page start recorder: installed BEFORE ▶ so the first media time/tick is
 * sampled at the moment playback starts, not after an outer poll finds
 * `state === 'playing'`. A 15 ms interval samples the harness hook (which
 * reflects alphaTab `playerStateChanged`/`playerPositionChanged`) while
 * `playing`/`timeupdate` listeners on the backing-track `<audio>` capture the
 * first media time even if the Vue state flips late. MutationObserver hooks
 * audio elements created after install (the player builds them on ▶).
 */
async function installPlaybackRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __titanListenSnapshot?: (() => ListenSnapshot) | null
      __titanRec?: {
        firstPlaying: StoredStart | null
        firstAudio: { time: number; rate: number | null; wall: number; kind: string } | null
        pausedAfterPlaying: StoredStart | null
        wrap: ListenSnapshot | null
        sawNearEnd: boolean
        seenPlaying: boolean
      } | null
      __titanRecTimer?: ReturnType<typeof setInterval> | undefined
      __titanRecObserver?: MutationObserver | undefined
    }
    if (w.__titanRecTimer !== undefined) clearInterval(w.__titanRecTimer)
    w.__titanRecObserver?.disconnect()
    w.__titanRec = {
      firstPlaying: null,
      firstAudio: null,
      pausedAfterPlaying: null,
      wrap: null,
      sawNearEnd: false,
      seenPlaying: false,
    }
    const hookAudio = (audio: HTMLAudioElement): void => {
      const flagged = audio as unknown as { __titanRecHooked?: boolean }
      if (flagged.__titanRecHooked) return
      flagged.__titanRecHooked = true
      const record = (kind: string): void => {
        const rec = w.__titanRec
        if (!rec || rec.firstAudio) return
        try {
          rec.firstAudio = {
            time: audio.currentTime * 1000,
            rate: audio.playbackRate,
            wall: performance.now(),
            kind,
          }
        } catch {
          // Ignore teardown races while the player is destroyed.
        }
      }
      audio.addEventListener('playing', () => record('playing'))
      audio.addEventListener('timeupdate', () => record('timeupdate'))
      try {
        if (!audio.paused) record('already-playing')
      } catch {
        // Ignore teardown races.
      }
    }
    document.querySelectorAll('audio').forEach(hookAudio)
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        m.addedNodes.forEach((n) => {
          if (n instanceof HTMLAudioElement) hookAudio(n)
          else if (n instanceof Element) n.querySelectorAll('audio').forEach(hookAudio)
        })
      }
    })
    obs.observe(document.documentElement, { childList: true, subtree: true })
    w.__titanRecObserver = obs
    const sample = (): void => {
      const rec = w.__titanRec
      if (!rec) return
      const fn = w.__titanListenSnapshot
      if (typeof fn !== 'function') return
      let s: ListenSnapshot = null
      try {
        s = fn()
      } catch {
        return
      }
      if (!s) return
      const now = performance.now()
      if (s.state === 'playing') {
        rec.seenPlaying = true
        if (!rec.firstPlaying) rec.firstPlaying = { ...s, wall: now }
        if (s.rangeStart !== null && s.rangeEnd !== null) {
          if (s.tickPosition > s.rangeEnd - 1920) rec.sawNearEnd = true
          if (rec.sawNearEnd && s.tickPosition <= s.rangeStart + 960 && !rec.wrap) {
            rec.wrap = { ...s }
          }
        }
      } else if (s.state === 'paused' && rec.seenPlaying && !rec.pausedAfterPlaying) {
        rec.pausedAfterPlaying = { ...s, wall: now }
      }
    }
    w.__titanRecTimer = setInterval(sample, 15)
    sample()
  })
}

async function readPlaybackRecorder(page: Page): Promise<PlaybackRecorderState> {
  return page.evaluate(() => {
    const w = window as unknown as {
      __titanRec?: PlaybackRecorderState
    }
    return w.__titanRec ?? null
  })
}

async function clearPlaybackRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __titanRecTimer?: ReturnType<typeof setInterval> | undefined
      __titanRecObserver?: MutationObserver | undefined
    }
    if (w.__titanRecTimer !== undefined) clearInterval(w.__titanRecTimer)
    w.__titanRecTimer = undefined
    w.__titanRecObserver?.disconnect()
    w.__titanRecObserver = undefined
  })
}

/**
 * Media rate measured over a known wall-clock window with both timestamps
 * captured in the page (`performance.now` around the two `audioTime` reads),
 * not `Date.now` around arbitrary outer polls. Samples every 50 ms in-page
 * so a wrap/rewind or a pause in the middle invalidates the window instead of
 * silently skewing the ratio. Returns null for a dirty window; the caller
 * restarts playback and retries.
 */
async function tryMeasureAudioRate(
  page: Page,
  durationMs: number,
): Promise<{ rate: number; clean: boolean }> {
  const probe = await page.evaluate(async (ms: number) => {
    const w = window as unknown as { __titanListenSnapshot?: (() => ListenSnapshot) | null }
    const fn = w.__titanListenSnapshot
    const read = (): ListenSnapshot => {
      try {
        return typeof fn === 'function' ? fn() : null
      } catch {
        return null
      }
    }
    const states: Array<string | undefined> = []
    const audios: Array<number | null> = []
    const firstSnap = read()
    const firstAudio = firstSnap?.audioTime ?? null
    const t0 = performance.now()
    const start = performance.now()
    audios.push(firstAudio)
    states.push(firstSnap?.state)
    while (performance.now() - start < ms) {
      await new Promise((r) => setTimeout(r, 50))
      const s = read()
      states.push(s?.state)
      audios.push(s?.audioTime ?? null)
    }
    const lastSnap = read()
    const lastAudio = lastSnap?.audioTime ?? null
    const t1 = performance.now()
    const allPlaying = states.every((st) => st === 'playing')
    let wrapped = false
    for (let i = 1; i < audios.length; i++) {
      const a = audios[i - 1]
      const b = audios[i]
      if (a === null || a === undefined || b === null || b === undefined) {
        wrapped = true
        break
      }
      if (b < a - 1) {
        wrapped = true
        break
      }
    }
    return {
      firstAudio,
      lastAudio,
      t0,
      t1,
      allPlaying,
      wrapped,
    }
  }, durationMs)
  if (!probe.allPlaying || probe.wrapped) return { rate: NaN, clean: false }
  if (probe.firstAudio === null || probe.lastAudio === null) return { rate: NaN, clean: false }
  const deltaAudio = probe.lastAudio - probe.firstAudio
  const deltaWall = probe.t1 - probe.t0
  if (!(deltaWall > 0) || !(deltaAudio > 0)) return { rate: NaN, clean: false }
  return { rate: (deltaAudio / deltaWall) * 1000, clean: true }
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
  // Confirmed playback already means two advancing positions arrived; progress
  // from here is one more advancing tick, not a fixed sleep.
  const first = await tickOf()
  await expect.poll(tickOf, { timeout: 15000 }).toBeGreaterThan(first)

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

  // Sample the start at the moment it starts: the recorder runs in the page
  // from before ▶, so the first playing tick/media time cannot drift while an
  // outer poll waits for `state === 'playing'`.
  await installPlaybackRecorder(page)
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect
    .poll(async () => (await listenSnapshot(page))?.engine, { timeout: 30000 })
    .toBe('backing-track')
  await muteAllAudio(page)
  // It really started: the live state says playing before we wait for the end.
  await expect.poll(async () => (await listenSnapshot(page))?.state, { timeout: 15000 }).toBe('playing')

  // Playback starts inside the excerpt at the excerpt's mapped recording
  // time (bar 5 → 6000 ms of the file's own audio; ±1500 ms fits inside the
  // ±2000 ms half-spacing to the next sync point at 10002 ms). Assert on the
  // first playing sample stored in the page, not on a live read after the
  // polls above (the audio has already moved on by then).
  await expect
    .poll(async () => (await readPlaybackRecorder(page))?.firstPlaying, { timeout: 15000 })
    .not.toBeNull()
  const first = (await readPlaybackRecorder(page))?.firstPlaying
  expect(first).not.toBeNull()
  expect(first!.rangeStart).not.toBeNull()
  expect(first!.rangeEnd).not.toBeNull()
  expect(first!.rangeEnd!).toBeGreaterThan(first!.rangeStart!)
  expect(first!.tickPosition).toBeGreaterThanOrEqual(first!.rangeStart!)
  expect(first!.tickPosition).toBeLessThan(first!.rangeEnd!)
  expect(first!.audioTime).not.toBeNull()
  expect(first!.audioTime!).toBeGreaterThan(3000)
  expect(Math.abs(first!.audioTime! - 6000)).toBeLessThanOrEqual(1500)
  // The backing-track element agrees when it fired: the first
  // playing/timeupdate media time is also the excerpt start, not 0.
  const firstAudio = (await readPlaybackRecorder(page))?.firstAudio
  if (firstAudio) {
    expect(Math.abs(firstAudio.time - 6000)).toBeLessThanOrEqual(1500)
  }

  // Without Repetir the excerpt plays to its end, then pauses rewound to
  // the excerpt start (live tick and media time both back at the range start).
  // Assert on the first paused sample stored in the page at the transition,
  // not on a live read after the poll (the rewind lands with the pause).
  await expect
    .poll(async () => (await readPlaybackRecorder(page))?.pausedAfterPlaying, { timeout: 30000 })
    .not.toBeNull()
  const last = (await readPlaybackRecorder(page))?.pausedAfterPlaying
  expect(last).not.toBeNull()
  expect(last!.state).toBe('paused')
  expect(Math.abs(last!.tickPosition - last!.rangeStart!)).toBeLessThanOrEqual(960)
  expect(Math.abs(last!.audioTime! - 6000)).toBeLessThanOrEqual(1500)

  await clearPlaybackRecorder(page)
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

  await installPlaybackRecorder(page)
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect
    .poll(async () => (await listenSnapshot(page))?.engine, { timeout: 30000 })
    .toBe('backing-track')
  await muteAllAudio(page)
  await expect.poll(async () => (await listenSnapshot(page))?.state, { timeout: 15000 }).toBe('playing')

  const atHalf = await listenSnapshot(page)
  expect(atHalf).not.toBeNull()
  expect(atHalf!.playbackSpeed).toBe(0.5)
  expect(atHalf!.audioRate).toBe(0.5)

  // Media rate over a known in-page wall-clock window: both audioTime reads
  // share `performance.now` timestamps captured in the page, so Playwright
  // round-trips cannot skew the ratio. A window hit by the excerpt end (pause
  // or rewind) is dirty and retried from the excerpt start instead of being
  // averaged into the ratio.
  async function mediaRatePerSecond(): Promise<number> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const measured = await tryMeasureAudioRate(page, 1200)
      if (measured.clean) return measured.rate
      // Dirty window (hit the end): the player pauses rewound to the excerpt
      // start, so ▶ restarts with a full window ahead.
      await expect
        .poll(async () => (await listenSnapshot(page))?.state, { timeout: 30000 })
        .toBe('paused')
      await bar.getByRole('button', { name: 'Tocar' }).click()
      await expect
        .poll(async () => (await listenSnapshot(page))?.state, { timeout: 15000 })
        .toBe('playing')
    }
    throw new Error('could not measure a clean audio-rate window')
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

  await clearPlaybackRecorder(page)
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

  // The wrap is detected in the page at 15 ms resolution: the recorder sees
  // the tick travel near the range end and then jump back to the range start
  // while still playing, so a 400 ms outer poll cannot miss a short excerpt.
  await installPlaybackRecorder(page)
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect
    .poll(async () => (await listenSnapshot(page))?.engine, { timeout: 30000 })
    .toBe('backing-track')
  await muteAllAudio(page)
  await expect.poll(async () => (await listenSnapshot(page))?.state, { timeout: 15000 }).toBe('playing')
  expect((await listenSnapshot(page))?.isLooping).toBe(true)

  await expect.poll(async () => (await readPlaybackRecorder(page))?.sawNearEnd, { timeout: 25000 }).toBe(true)
  await expect
    .poll(async () => (await readPlaybackRecorder(page))?.wrap, { timeout: 25000 })
    .not.toBeNull()
  const looped = (await readPlaybackRecorder(page))?.wrap
  expect(looped).not.toBeNull()
  expect(looped!.state).toBe('playing')
  expect(Math.abs(looped!.audioTime! - 6000)).toBeLessThanOrEqual(1500)

  await clearPlaybackRecorder(page)
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})
