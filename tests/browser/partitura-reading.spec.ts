import { expect, test } from '@playwright/test'

test('partitura reading drops the chord chart and keeps the staff in musical time', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-score')
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  const partitura = page.getByRole('button', { name: 'Partitura da música' })
  await expect(partitura).toBeVisible()
  await partitura.click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect(page.getByText('Linha da cifra com acordes')).toHaveCount(0)
  // The header keeps the key control in the Partitura reading: the musician
  // transposes the same chart, and the staff follows it.
  await expect(page.locator('[data-transpose-down]')).toBeVisible()
  await expect(page.locator('[data-fit]')).toHaveCount(0)
  const system = page.locator('[data-score-system]').first()
  await expect(system).toBeVisible()
  await expect.poll(async () => Number(await system.getAttribute('data-score-seconds'))).toBeGreaterThan(0)
  await expect(page.getByRole('button', { name: 'Diminuir a partitura' })).toBeVisible()
  await page.getByRole('group', { name: 'Cifra, letra ou partitura' }).getByRole('button', { name: 'Cifra', exact: true }).click()
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  await expect(page.locator('[data-score-system]')).toHaveCount(0)
})

test('partitura reading holds repeated bars and labels the repeated line', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-repeat')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const system = page.locator('[data-score-system]').first()
  await expect(system).toBeVisible()
  // The fixture's repeat close asks for 4 passes: alphaTab plays the opening
  // bar 4 times and the whole excerpt fits one system, so the line reads 4×.
  // Prove the single-system maximum instead of assuming it.
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBe(1)
  await expect(system).toHaveAttribute('data-score-plays', '4')
  await expect(system.locator('.titan-chordpro-score-plays')).toHaveText('Toca 4×')
  await expect
    .poll(async () => system.locator('.titan-chordpro-score-plays').evaluate((el) => getComputedStyle(el).fontSize))
    .toBe('11px')
  await expect
    .poll(async () => Number(await system.getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
})

test('Rolar stays live on a score that fits and walks the bar band', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() =>
    localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metCountIn: false })),
  )
  // Five 1/4 bars in one system: the score fits the screen, so the old gate
  // greyed Rolar out even though the Partitura reading still has a playhead.
  await page.goto('/?chart=song-repeat')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBe(1)
  await expect
    .poll(async () => Number(await page.locator('[data-score-system]').first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  const roll = page.getByRole('button', { name: 'Rolar', exact: true }).first()
  await expect(roll).toBeEnabled()
  await expect(roll).not.toHaveAttribute('title', /cabe na tela/)

  await roll.evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect.poll(async () => page.locator('[data-score-band]').count(), { timeout: 6000 }).toBe(1)

  // The band is the playhead here: even without paper to scroll, it must walk
  // the bars (this fixture is 1/4 at 120 BPM, so each bar is half a second).
  const positions = new Set<number>()
  await expect
    .poll(
      async () => {
        positions.add(
          await page.locator('[data-score-band]').evaluate((el) => parseFloat((el as HTMLElement).style.left) || 0),
        )
        return positions.size
      },
      { timeout: 8000 },
    )
    .toBeGreaterThan(1)
})

test('Rolar resumes from the pause on a score that fits the screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() =>
    localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metCountIn: false })),
  )
  // Five 1/4 bars in one system: no paper to scroll, so the band is the only
  // place the paused position can live. Parar → Rolar must continue it.
  await page.goto('/?chart=song-repeat')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBe(1)
  await expect
    .poll(async () => Number(await page.locator('[data-score-system]').first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  // The drawn bar holds still while a repeat cycles, so the beat ordinal on
  // the band is what proves where the roll is — not the bar's x.
  const beat = () =>
    page.locator('[data-score-band]').evaluate((el) => Number(el.getAttribute('data-score-beat') || -1))
  const roll = page.getByRole('button', { name: 'Rolar', exact: true }).first()
  await roll.evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect.poll(async () => page.locator('[data-score-band]').count(), { timeout: 6000 }).toBe(1)
  // Let it walk a good part of a second, then pause.
  await page.waitForTimeout(1100)
  await page.getByRole('button', { name: 'Parar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Rolar', exact: true }).first()).toBeVisible()
  await page.waitForTimeout(200)
  // Pausing keeps the band where it was; it must not fall back to the top.
  const before = await beat()
  expect(before).toBeGreaterThan(0)
  // Resuming picks the song up there instead of starting from beat 1 again.
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  // Give the resumed roll a second, never more: a restart from the top cannot
  // cover the paused beat in that time, so it cannot fake a resume.
  await expect
    .poll(async () => beat(), { timeout: 1000, intervals: [50, 100, 150] })
    .toBeGreaterThan(before)
})

test('partitura rail counts every beat of the current bar in order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() =>
    localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metCountIn: false })),
  )
  // full-song.gp: 95 BPM in 4/4, so a bar is 4 × 60 / 95 ≈ 2.526s.
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBeGreaterThan(2)
  await expect
    .poll(async () => Number(await page.locator('[data-score-system]').first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-met-count]')).toBeVisible()
  await expect(page.locator('[data-met-bpm]')).toHaveText('95')
  await expect.poll(async () => page.locator('[data-score-band]').count(), { timeout: 6000 }).toBe(1)

  const barSec = (4 * 60) / 95
  // Sample on every animation frame from inside the page: a 120ms poll can
  // miss a beat, and the point here is that NO beat is skipped. Each sample
  // pairs the counter with the band's own bar, so the run is proven against
  // the score, not against the click's free-running cycle.
  const seen = await page.evaluate(async (timeoutMs: number) => {
    const beats: number[] = []
    const bars: number[] = []
    const read = () => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-met-count] .titan-chordpro-met-beat')]
      const band = document.querySelector('[data-score-band]')
      return {
        beat: cells.findIndex((cell) => cell.classList.contains('is-now')),
        bar: band ? Number(band.getAttribute('data-score-bar')) : -1,
      }
    }
    const completeBar = (list: number[]) => {
      for (let i = 0; i + 4 < list.length; i++) {
        if (list[i] === 0 && list[i + 1] === 1 && list[i + 2] === 2 && list[i + 3] === 3 && list[i + 4] === 0) return true
      }
      return false
    }
    return await new Promise<{ beats: number[]; bars: number[] }>((resolve) => {
      const start = performance.now()
      const step = () => {
        const now = read()
        if (now.beat >= 0 && (beats[beats.length - 1] !== now.beat || bars[bars.length - 1] !== now.bar)) {
          beats.push(now.beat)
          bars.push(now.bar)
        }
        if (completeBar(beats) || performance.now() - start > timeoutMs) {
          resolve({ beats, bars })
          return
        }
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
  }, barSec * 2000)

  // Every beat 1..4 in order inside a bar, then back to 1 on the barline. A
  // counter stuck on 1 or 2, or one that skips a beat, has no such run.
  const { beats, bars } = seen
  expect(beats.length, `beats seen: ${beats.join(',')}`).toBeGreaterThanOrEqual(5)
  let run = -1
  for (let i = 0; i + 4 < beats.length; i++) {
    if (beats[i] === 0 && beats[i + 1] === 1 && beats[i + 2] === 2 && beats[i + 3] === 3 && beats[i + 4] === 0) {
      run = i
      break
    }
  }
  expect(run, `no complete 1-2-3-4-1 run in ${beats.join(',')}`).toBeGreaterThanOrEqual(0)

  // The counter belongs to the band: no cell turns over on its own. Each time
  // the band moves to the next bar the counter is on beat 1, and the bar it
  // left had exactly the beats the score says (4 here).
  let barChanges = 0
  for (let i = 1; i < bars.length; i++) {
    if (bars[i] === bars[i - 1]) continue
    barChanges += 1
    expect(bars[i], `bar change at sample ${i} (${bars[i - 1]} → ${bars[i]})`).toBe((bars[i - 1] ?? 0) + 1)
    expect(beats[i], `beat at bar change ${bars[i - 1]} → ${bars[i]}`).toBe(0)
  }
  expect(barChanges, `bar changes seen: ${bars.join(',')}`).toBeGreaterThanOrEqual(1)

  // Pause after the roll has entered beat 2 and resume: the counter must show
  // the sounding beat of the score, not the click's fresh beat 1. The click
  // restarts its cycle on resume; the score clock does not. A one-bar 4/4
  // score fits the screen, so Parar → Rolar keeps the paused score position.
  await page.goto('/?chart=song-score')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBeGreaterThan(0)
  await expect
    .poll(async () => Number(await page.locator('[data-score-system]').first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect.poll(async () => page.locator('[data-score-band]').count(), { timeout: 6000 }).toBe(1)
  await expect
    .poll(async () => Number(await page.locator('[data-score-band]').getAttribute('data-score-beat')))
    .toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Parar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Rolar', exact: true }).first()).toBeVisible()
  const firstAfterResume = await page.evaluate(async () => {
    const read = () => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-met-count] .titan-chordpro-met-beat')]
      return cells.findIndex((cell) => cell.classList.contains('is-now'))
    }
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find((el) => (el.textContent ?? '').trim() === 'Rolar' && el.offsetParent !== null)
    if (!button) return -2
    button.click()
    const start = performance.now()
    return await new Promise<number>((resolve) => {
      const step = () => {
        const beat = read()
        if (beat >= 0) {
          resolve(beat)
          return
        }
        if (performance.now() - start > 2000) {
          resolve(-1)
          return
        }
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
  })
  expect(firstAfterResume, 'counter restarted on beat 1 instead of the score position').toBeGreaterThan(0)
})

test('partitura reading without repeats shows no play caption', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-score')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count()).toBeGreaterThan(0)
  await expect(page.locator('.titan-chordpro-score-plays')).toHaveCount(0)
  await expect(page.locator('[data-score-plays]')).toHaveCount(0)
})

test('partitura highlights the bar being played while it rolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false })))
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count()).toBeGreaterThan(2)
  await expect
    .poll(async () => Number(await systems.first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  // Stopped at the top, there is no band.
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
  await page.clock.install()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  const position = () => page.locator('[data-score-band]').evaluate((el) => {
    const nodes = [...document.querySelectorAll('[data-score-system]')]
    const system = el.closest('[data-score-system]')
    return { system: system ? nodes.indexOf(system) : -1, left: parseFloat((el as HTMLElement).style.left) || 0 }
  })
  const before = await position()
  await page.clock.runFor(5000)
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  const after = await position()
  expect(after.system > before.system || (after.system === before.system && after.left > before.left)).toBe(true)
  // The band sits exactly on the drawn bar: its left edge meets a barline
  // of the same system's own SVG (overlay and drawing share the page origin).
  // alphaTab's bar box starts just after its left separator (one engraved
  // line), so allow that; the old system-origin shift (6-8px) still fails.
  const aligned = await page.locator('[data-score-band]').evaluate((el) => {
    const system = el.closest('[data-score-system]')!
    const left = parseFloat((el as HTMLElement).style.left) || 0
    const lines = [...system.querySelectorAll('svg rect')]
      .map((r) => ({ x: parseFloat(r.getAttribute('x') || 'NaN'), w: parseFloat(r.getAttribute('width') || '0'), h: parseFloat(r.getAttribute('height') || '0') }))
      .filter((r) => Number.isFinite(r.x) && r.h > 30 && r.w < 3)
      .map((r) => r.x)
    return Math.min(...lines.map((x) => Math.abs(x - left)))
  })
  expect(aligned).toBeLessThan(3)
  // The wash stays behind the staff: the drawing paints above the band.
  const stacking = await page.locator('[data-score-band]').evaluate((el) => {
    const drawing = el.parentElement!.querySelector('.titan-chordpro-notation-drawing') as HTMLElement | null
    if (!drawing) return null
    return {
      band: parseFloat(getComputedStyle(el).zIndex),
      drawing: parseFloat(getComputedStyle(drawing).zIndex),
      position: getComputedStyle(drawing).position,
    }
  })
  expect(stacking).not.toBeNull()
  expect(stacking!.position).not.toBe('static')
  expect(stacking!.drawing).toBeGreaterThan(stacking!.band)
})

test('stopping at the top removes the band and solo cards never show one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false })))
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count()).toBeGreaterThan(2)
  await expect
    .poll(async () => Number(await systems.first().getAttribute('data-score-seconds')))
    .toBeGreaterThan(0)
  // Stopped at the top, there is no band.
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
  // Rolling raises exactly one band, so the removal below is meaningful.
  await page.clock.install()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  // Pausing mid-song keeps the band; back at the top it is gone.
  await page.getByRole('button', { name: 'Parar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  await page.reload()
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  await expect.poll(async () => page.locator('[data-score-system]').count()).toBeGreaterThan(2)
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
  // A solo card in Cifra reading renders the notation but never the band.
  await page.getByRole('group', { name: 'Cifra, letra ou partitura' }).getByRole('button', { name: 'Cifra', exact: true }).click()
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  await expect(page.locator('[data-external-score] .titan-chordpro-notation-system').first()).toBeVisible()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  await expect(page.locator('[data-score-band]')).toHaveCount(0)
})

test('partitura labels the file section markers above the staff', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const chorus = page.locator('.titan-chordpro-score-marker', { hasText: 'Chorus' }).first()
  await expect.poll(async () => chorus.count()).toBeGreaterThan(0)
  await expect(chorus).toBeVisible()
  await expect
    .poll(async () => chorus.evaluate((el) => getComputedStyle(el).fontSize))
    .toBe('11px')
  // The label sits above its own bar: its left edge meets a barline of the
  // same system's SVG (markers share the band's page origin; the bar box
  // starts one engraved line after its left separator, hence < 3, not 0).
  const markerAligned = await chorus.evaluate((el) => {
    const system = el.closest('[data-score-system]')!
    const left = parseFloat((el as HTMLElement).style.left) || 0
    const lines = [...system.querySelectorAll('svg rect')]
      .map((r) => ({ x: parseFloat(r.getAttribute('x') || 'NaN'), w: parseFloat(r.getAttribute('width') || '0'), h: parseFloat(r.getAttribute('height') || '0') }))
      .filter((r) => Number.isFinite(r.x) && r.h > 30 && r.w < 3)
      .map((r) => r.x)
    return Math.min(...lines.map((x) => Math.abs(x - left)))
  })
  expect(markerAligned).toBeLessThan(3)
})

test('Partitura clicks and screen accents follow the pickup and 3/4 bar band', async ({ page }) => {
  // Derive a meter variant from the existing GP fixture; preserve its notes
  // and repeat structure. The first quarter is an anacrusis in written 3/4.
  const { importer, exporter, Settings } = await import('@coderline/alphatab')
  const { readFileSync } = await import('node:fs')
  const score = importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(readFileSync('fixtures/notation/repeat-alternate-endings.gp')))
  score.masterBars.forEach(bar => { bar.timeSignatureNumerator = 3 })
  score.masterBars[0]!.isAnacrusis = true
  score.finish(new Settings())
  const bytes = new exporter.Gp7Exporter().export(score, new Settings())
  await page.route('**/repeat-alternate-endings.gp*', route => {
    // Vite also requests a JS ?url module at this path; only replace the
    // notation loader's binary fetch, preserving the harness module import.
    if (route.request().resourceType() === 'script') return route.continue()
    return route.fulfill({ body: Buffer.from(bytes), contentType: 'application/octet-stream' })
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.addInitScript(() => {
    const preferences = JSON.parse(localStorage.getItem('titan-chordpro:user-preferences') || '{}')
    localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ ...preferences, metCountIn: false, metSound: true, metStrumSound: true, metPulseHead: true }))
    type Event = { accent: boolean; beat: number; bar: number; ordinal: number; pulse: boolean }
    const events: Event[] = []
    ;(window as unknown as { clickEvents: Event[] }).clickEvents = events
    const strums: number[] = []
    ;(window as unknown as { strumStarts: number[] }).strumStarts = strums
    // Capture the actual oscillator pitch, then read Vue's committed DOM.
    class ClockAudio {
      state = 'running'; currentTime = 0; destination = {}
      resume() {} close() {}
      async decodeAudioData() { return { duration: 0.2 } }
      createBufferSource() {
        return { buffer: null, connect() {}, disconnect() {}, stop() {}, start() { strums.push(performance.now()) } }
      }
      createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} } }
      createOscillator() {
        return {
          type: '', connect() {}, start() {}, stop() {},
          frequency: { setValueAtTime(hz: number) {
            setTimeout(() => {
              const band = document.querySelector('[data-score-band]')
              const cells = [...document.querySelectorAll('[data-met-count] .titan-chordpro-met-beat')]
              events.push({
                accent: hz === 1568,
                beat: cells.findIndex(cell => cell.classList.contains('is-now')),
                bar: Number(band?.getAttribute('data-score-bar') ?? -1),
                ordinal: Number(band?.getAttribute('data-score-beat') ?? -1),
                pulse: !!document.querySelector(hz === 1568 ? '.titan-chordpro-head-hit-1' : '.titan-chordpro-head-hit-n'),
              })
            }, 0)
          } },
        }
      }
    }
    window.AudioContext = ClockAudio as unknown as typeof AudioContext
  })
  await page.goto('/?chart=song-repeat&strum=1')
  // The chart opens in Cifra; dismiss the onboarding hint before switching.
  const hint = page.getByRole('button', { name: 'Entendi', exact: true })
  if (await hint.isVisible()) await hint.evaluate((el: HTMLButtonElement) => el.click())
  await page.getByRole('group', { name: 'Cifra, letra ou partitura' })
    .getByRole('button', { name: 'Partitura da música', exact: true })
    .evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.locator('[data-titan-chordpro-reading="partitura"]')).toBeVisible()
  await expect.poll(async () => Number(await page.locator('[data-score-system]').first().getAttribute('data-score-seconds'))).toBeGreaterThan(0)
  await page.locator('[data-met-btn]').first().click()
  // The linked metronome panel starts Rolar with audible clicks.
  const start = page.locator('[data-met-run]')
  await expect(start).toHaveAccessibleName('Iniciar com a rolagem')
  await start.click()
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()
  const events = await page.evaluate(async () => {
    const read = () => (window as unknown as { clickEvents: { accent: boolean; beat: number; bar: number; ordinal: number; pulse: boolean }[] }).clickEvents
    return await new Promise<ReturnType<typeof read>>(resolve => {
      const start = performance.now()
      const sample = () => {
        if (read().some(e => e.bar >= 2) || performance.now() - start > 12000) resolve(read())
        else requestAnimationFrame(sample)
      }
      sample()
    })
  })
  expect(await page.evaluate(() => (window as unknown as { strumStarts: number[] }).strumStarts)).toEqual([])
  expect(events.length).toBeGreaterThan(5)
  expect(events.some(e => !e.accent)).toBe(true)
  expect(events.every(e => e.accent === (e.beat === 0)), JSON.stringify(events)).toBe(true)
  expect(events.every(e => e.pulse), JSON.stringify(events)).toBe(true)
  // Each pass of the one-beat pickup accents, including while its band stays
  // on the same bar. Every later band change lands on an accented beat 1.
  expect(events.filter(e => e.bar === 0 && e.accent).length).toBeGreaterThan(1)
  let changes = 0
  for (let i = 1; i < events.length; i++) {
    expect(events[i]!.ordinal).toBeGreaterThan(events[i - 1]!.ordinal)
    if (events[i]!.bar !== events[i - 1]!.bar) {
      changes++
      expect(events[i]!.accent).toBe(true)
      expect(events[i]!.beat).toBe(0)
    }
  }
  expect(changes).toBeGreaterThanOrEqual(2)
  await page.getByRole('button', { name: 'Parar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.getByRole('group', { name: 'Cifra, letra ou partitura' })
    .getByRole('button', { name: 'Cifra', exact: true }).evaluate((el: HTMLButtonElement) => el.click())
  await page.locator('[data-met-btn]').first().click()
  await page.locator('[data-met-run]').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { strumStarts: number[] }).strumStarts.length)).toBeGreaterThan(0)
  await page.locator('[data-met-btn]').first().click()
  await page.locator('[data-met-run]').click()
})
