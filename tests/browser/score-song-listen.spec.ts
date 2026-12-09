import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 900 } })

// Two engine loads, a full-song render and a follow: under a parallel gate
// this needs more than the 30 s default. The polls inside still bound every
// step; this is only the harness budget, it proves nothing by itself.
test.setTimeout(90_000)

type ListenBeat = { s: number; x: number; key: string }

async function installEngineSpy(page: import('@playwright/test').Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.locator('[data-titan-chordpro-score-player]').evaluate((host) => {
          const api = (host as unknown as Record<string, unknown>).__titanScoreApi as
            | {
                changeTrackMute: (tracks: Array<{ index: number }>, mute: boolean) => void
                changeTrackSolo: (tracks: Array<{ index: number }>, solo: boolean) => void
              }
            | undefined
          if (!api) return false
          const hostRec = host as unknown as Record<string, unknown>
          if (hostRec.__titanSpyInstalled === true) return true
          const w = window as unknown as Record<string, unknown>
          w.__titanMuteCalls = []
          w.__titanSoloCalls = []
          const origMute = api.changeTrackMute.bind(api)
          const origSolo = api.changeTrackSolo.bind(api)
          api.changeTrackMute = (tracks, mute) => {
            try {
              ;(w.__titanMuteCalls as Array<{ tracks: number[]; mute: boolean }>).push({
                tracks: tracks.map((t) => t.index + 1),
                mute: !!mute,
              })
            } catch {
              // Never break playback for the spy.
            }
            return origMute(tracks as never, mute)
          }
          api.changeTrackSolo = (tracks, solo) => {
            try {
              ;(w.__titanSoloCalls as Array<{ tracks: number[]; solo: boolean }>).push({
                tracks: tracks.map((t) => t.index + 1),
                solo: !!solo,
              })
            } catch {
              // Never break playback for the spy.
            }
            return origSolo(tracks as never, solo)
          }
          hostRec.__titanSpyInstalled = true
          return true
        }),
      { timeout: 15000 },
    )
    .toBe(true)
}

function muteCalls(page: import('@playwright/test').Page) {
  return page.evaluate(() => (window as unknown as { __titanMuteCalls?: Array<{ tracks: number[]; mute: boolean }> }).__titanMuteCalls ?? [])
}

function soloCalls(page: import('@playwright/test').Page) {
  return page.evaluate(() => (window as unknown as { __titanSoloCalls?: Array<{ tracks: number[]; solo: boolean }> }).__titanSoloCalls ?? [])
}

/**
 * ALPHATAB-L4: Ouvir in the whole-song Partitura reading — Faixas (solo/mute)
 * and the page following the cursor, with Rolar parked while it sounds.
 * Headless WebKit has no audio sink, so the SoundFont stays silent here.
 *
 * The Faixas assertions below read alphaTab's own live instance (spied
 * `changeTrackMute`/`changeTrackSolo` calls on the engine the harness opted
 * into exposing): alphaTab 1.8.4 posts channel mute/solo to the synth worker
 * and leaves `playbackInfo.isMute/isSolo` untouched, so reading the track
 * objects would never move. Removing the engine call leaves the spy empty
 * and these polls fail, while the old dataset serialisation is gone.
 */
test('ouvir the whole song: faixas mute the reading track and the page follows the cursor', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    ;(window as unknown as Record<string, unknown>).__TITAN_SCORE_ENGINE_HOOK__ = true
  })

  await page.goto('/?chart=song-full&strum=1')
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
  // Chart transposition the whole-song engine must carry to every track.
  await page.locator('[data-transpose-up]').click()
  await page.locator('[data-transpose-up]').click()
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute(
    'data-titan-chordpro-reading',
    'partitura',
  )
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count(), { timeout: 30000 }).toBeGreaterThan(2)

  // The score's ⋯ menu offers Ouvir in the whole-song reading.
  await page.getByRole('button', { name: 'Opções de Pauta da música' }).click()
  await expect(page.getByRole('dialog', { name: 'Opções de Pauta da música' })).toBeVisible()
  await page.locator('[data-listen]').click()

  const bar = page.getByRole('toolbar', { name: 'Ouvir a partitura' })
  await expect(bar).toBeVisible()

  // Spy on the live alphaTab instance from here on — before ▶, so the
  // initial whole-song setup (every track rendered, no solo isolation) is
  // captured too: installing only after playback would hide an
  // isolated-track regression. The install polls for the engine the first ▶
  // creates, so start it now and await it after ▶. Deleting the
  // `changeTrackMute`/`changeTrackSolo` call in `applyTrackMixToEngine` (or
  // its call site) leaves these empty.
  const spyReady = installEngineSpy(page)

  // No isolation: the bar offers Faixas with Solo/Mudo per file track.
  await bar.getByRole('button', { name: 'Faixas' }).click()
  const faixas = page.getByRole('group', { name: 'Faixas' })
  await expect(faixas).toBeVisible()
  await expect(faixas.getByRole('button', { name: 'Só esta faixa' })).toBeVisible()
  await expect(faixas.getByRole('button', { name: 'Tudo menos esta faixa' })).toBeVisible()
  const leitura = faixas.locator('.titan-chordpro-listen-tracks-row', { hasText: '(leitura)' })
  await expect(leitura).toHaveCount(1)

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await spyReady
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })

  // Whole-song engine, proven on the live instance: every track renders and
  // the chart transposition (+2 above) reaches every one of them. Rendering
  // only the reading track, or moving only its pitch, fails these polls.
  const engineSetup = () =>
    page.locator('[data-titan-chordpro-score-player]').evaluate((host) => {
      const api = (host as unknown as Record<string, unknown>).__titanScoreApi as
        | { score?: { tracks?: unknown[] }; settings?: { notation?: { transpositionPitches?: unknown } } }
        | undefined
      if (!api?.score || !api?.settings) return null
      const tracks = Array.isArray(api.score.tracks) ? api.score.tracks.length : -1
      const pitches = Array.isArray(api.settings?.notation?.transpositionPitches)
        ? (api.settings.notation.transpositionPitches as number[])
        : null
      return { tracks, pitches }
    })
  await expect.poll(engineSetup, { timeout: 15000 }).not.toBeNull()
  const setup = (await engineSetup())!
  expect(setup.tracks).toBeGreaterThan(1)
  expect(setup.pitches).not.toBeNull()
  expect(setup.pitches).toHaveLength(setup.tracks)
  for (const pitch of setup.pitches!) expect(pitch).toBe(2)

  // While Ouvir plays, Rolar is parked with the reason in its accessible label.
  const parkedOff = () =>
    page.locator('[data-scroll][aria-label="Desligado enquanto Ouvir toca"]').evaluateAll((els) =>
      els.map((el) => (el as HTMLButtonElement).disabled),
    )
  await expect.poll(parkedOff, { timeout: 5000 }).toEqual([true])
  await expect(page.locator('[data-scroll][aria-label="Rolar"]')).toHaveCount(0)

  const scroller = page.locator('[data-titan-chordpro-scroll]')
  const scrollTop = () => scroller.evaluate((el) => el.scrollTop)
  const cursorSystemTop = () =>
    page.locator('[data-listen-cursor]').evaluate((el) => {
      // A redraw can swap the cursor node mid-poll: no system means retry,
      // not a top of zero (which would pass the upper-third assertion).
      const system = el.closest('[data-score-system]') as HTMLElement | null
      return system ? system.getBoundingClientRect().top : 1e9
    })

  // Seek two thirds into the song with a synthetic tap (no hand scroll, so
  // only the follow moves the page). The tap lands while paused so the cursor
  // holds still for the exact-beat assertion: while playing it keeps advancing
  // and the poll can miss its window. Resuming then proves the follow, which
  // only runs while Ouvir sounds.
  const beats = (await page
    .locator('.titan-chordpro-notation-systems')
    .getAttribute('data-listen-beats')
    .then((raw) => JSON.parse(raw!))) as ListenBeat[]
  const later = beats[Math.floor(beats.length * 0.66)]!
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  // The tap indexes a drawn system: wait for it so a redraw under a parallel
  // gate cannot hand the evaluate a missing node.
  await expect
    .poll(async () => page.locator('.titan-chordpro-notation-system').count(), { timeout: 10000 })
    .toBeGreaterThan(later.s)
  await page.locator('.titan-chordpro-notation-systems').evaluate((el, t: { s: number; x: number }) => {
    const system = el.children[t.s] as HTMLElement
    const rect = system.getBoundingClientRect()
    system.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + t.x,
        clientY: rect.top + 60,
      }),
    )
  }, { s: later.s, x: later.x })
  await expect
    .poll(async () => page.locator('[data-listen-cursor]').getAttribute('data-beat-key'), {
      timeout: 10000,
    })
    .toBe(later.key)
  // The paused tap armed the next play from the tapped beat: resume and the
  // cursor starts there, so the page scrolls the system into the upper third,
  // measured from the DOM.
  const before = await scrollTop()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  await expect.poll(scrollTop, { timeout: 10000 }).toBeGreaterThan(before)
  const viewportH = await page.evaluate(() => window.innerHeight)
  await expect.poll(cursorSystemTop, { timeout: 10000 }).toBeLessThan(viewportH / 2)

  // The follow keeps scrolling while Ouvir sounds: let the page settle before
  // the Faixas taps, so a tap cannot land mid-scroll on the wrong target and
  // the engine sees nothing.
  await expect
    .poll(async () => {
      const first = await scrollTop()
      await page.waitForTimeout(500)
      return Math.abs((await scrollTop()) - first)
    }, { timeout: 15000 })
    .toBeLessThanOrEqual(2)

  // "Tudo menos esta faixa" mutes the reading track (file track 5) on the
  // engine itself, and unmutes the rest so the band is really heard again.
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 5000 })
  await faixas.getByRole('button', { name: 'Tudo menos esta faixa' }).click()
  await expect
    .poll(async () => (await muteCalls(page)).filter((c) => c.tracks.includes(5) && c.mute === true).length, { timeout: 5000 })
    .toBeGreaterThan(0)
  await expect
    .poll(async () => (await muteCalls(page)).filter((c) => c.tracks.includes(1) && c.mute === false).length, { timeout: 5000 })
    .toBeGreaterThan(0)

  // "Só esta faixa" solos the reading track on the engine itself.
  await faixas.getByRole('button', { name: 'Só esta faixa' }).click()
  await expect
    .poll(async () => (await soloCalls(page)).filter((c) => c.tracks.includes(5) && c.solo === true).length, { timeout: 5000 })
    .toBeGreaterThan(0)
  await expect
    .poll(async () => (await soloCalls(page)).filter((c) => c.tracks.includes(1) && c.solo === false).length, { timeout: 5000 })
    .toBeGreaterThan(0)

  // ❚❚ pauses: Rolar comes back exactly as it was (enabled, not started).
  // The pause travels to the synth worker and back; under a parallel gate
  // that round trip can take seconds, so the budget is generous — the state
  // itself is still what the poll waits for.
  // ALPHATAB-L4 fix 6: with the batida strip open the sticky bar parks below
  // it, so the tap must land on ❚❚ itself — never on the strip covering it.
  // Hit-test with elementFromPoint, then a real pointer click (no
  // evaluate(el.click()) bypass) proves a finger pauses with a batida visible.
  await page.locator('[data-strum-btn]').click()
  await expect(page.locator('[data-strum-dock]')).toBeVisible()
  const pauseBtn = bar.getByRole('button', { name: 'Pausar' })
  await expect(pauseBtn).toBeVisible()
  await expect
    .poll(async () => bar.getAttribute('data-listen-state'), { timeout: 5000 })
    .toBe('playing')
  const stack = await page.evaluate(() => {
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Ouvir a partitura"]') as HTMLElement | null
    const chrome = document.querySelector('.titan-chordpro-chrome') as HTMLElement | null
    const dock = document.querySelector('[data-strum-dock]') as HTMLElement | null
    const barRect = toolbar?.getBoundingClientRect()
    const chromeRect = chrome?.getBoundingClientRect()
    const dockRect = dock?.getBoundingClientRect()
    return { barTop: barRect?.top ?? -1, chromeBottom: chromeRect?.bottom ?? -1, dockBottom: dockRect?.bottom ?? -1 }
  })
  expect(stack.barTop, `bar top ${stack.barTop} must clear the chrome bottom ${stack.chromeBottom}`).toBeGreaterThanOrEqual(
    stack.chromeBottom - 2,
  )
  expect(stack.barTop, `bar top ${stack.barTop} must clear the batida dock bottom ${stack.dockBottom}`).toBeGreaterThanOrEqual(
    stack.dockBottom - 2,
  )
  const hit = await pauseBtn.evaluate((el) => {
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
  expect(hit.same, `❚❚ covered by ${hit.tag}.${hit.cls}`).toBe(true)
  expect(hit.label).toBe('Pausar')
  await pauseBtn.click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 15000 })
  await expect
    .poll(
      () =>
        page.locator('[data-scroll][aria-label="Rolar"]').evaluateAll((els) =>
          els.map((el) => (el as HTMLButtonElement).disabled),
        ),
      { timeout: 5000 },
    )
    .toEqual([false])

  // ✕ closes everything: the bar leaves and the reading is as before.
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute(
    'data-titan-chordpro-reading',
    'partitura',
  )
  await expect.poll(async () => systems.count()).toBeGreaterThan(2)

  expect(errors).toEqual([])
})

/**
 * F03: a running Rolar stops the moment Ouvir starts and its button parks
 * with the reason; ❚❚ hands it back enabled without restarting it.
 * Deleting the `songListenPlaying` watch in TitanChordpro.vue leaves Rolar
 * running (Parar stays, the parked button never disables) so this fails.
 */
test('ouvir stops a running Rolar and parks its button until pause', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    try {
      localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false }))
    } catch {
      // Storage denied — the harness default still rolls.
    }
    ;(window as unknown as Record<string, unknown>).__TITAN_SCORE_ENGINE_HOOK__ = true
  })

  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute(
    'data-titan-chordpro-reading',
    'partitura',
  )
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count(), { timeout: 30000 }).toBeGreaterThan(2)
  await expect
    .poll(async () => Number(await systems.first().getAttribute('data-score-seconds')), { timeout: 30000 })
    .toBeGreaterThan(0)

  // Start Rolar first: the dock reads Parar and the band marks the playhead.
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible({ timeout: 10000 })
  await expect(page.locator('[data-score-band]')).toHaveCount(1)

  // Opening the bar alone parks nothing: Rolar keeps rolling until ▶.
  // The page is moving under Rolar, so bypass Playwright's stability check.
  await page.getByRole('button', { name: 'Opções de Pauta da música' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(page.getByRole('dialog', { name: 'Opções de Pauta da música' })).toBeVisible()
  await page.locator('[data-listen]').evaluate((el: HTMLElement) => el.click())
  const bar = page.getByRole('toolbar', { name: 'Ouvir a partitura' })
  await expect(bar).toBeVisible()
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible()

  // ▶ starts Ouvir: the running Rolar stops and its button parks disabled.
  await bar.getByRole('button', { name: 'Tocar' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  await expect(page.getByRole('button', { name: 'Parar', exact: true })).toHaveCount(0)
  await expect
    .poll(
      () => page.locator('[data-scroll][aria-label="Desligado enquanto Ouvir toca"]').evaluateAll((els) => els.map((el) => (el as HTMLButtonElement).disabled)),
      { timeout: 5000 },
    )
    .toEqual([true])
  await expect(page.locator('[data-scroll][aria-label="Rolar"]')).toHaveCount(0)

  // ❚❚ re-enables Rolar without restarting it: Rolar is back, Parar is not.
  await bar.getByRole('button', { name: 'Pausar' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  await expect
    .poll(
      () => page.locator('[data-scroll][aria-label="Rolar"]').evaluateAll((els) => els.map((el) => (el as HTMLButtonElement).disabled)),
      { timeout: 5000 },
    )
    .toEqual([false])
  await expect(page.getByRole('button', { name: 'Parar', exact: true })).toHaveCount(0)

  await bar.getByRole('button', { name: 'Fechar' }).evaluate((el: HTMLButtonElement) => el.click())
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})

/**
 * F04: while Ouvir is open the Partitura band follows the player cursor, not
 * the Rolar playhead; ✕ hands it back to Rolar. Deleting the
 * `playback.barOpen && cursorBar` rule in ExternalScore.vue leaves no band
 * while Ouvir sounds at the top, so the open-bar assertions fail.
 */
test('ouvir cursor drives the partitura band and close hands it back to Rolar', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    try {
      localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ metFollow: false }))
    } catch {
      // Storage denied — the harness default still works.
    }
    ;(window as unknown as Record<string, unknown>).__TITAN_SCORE_ENGINE_HOOK__ = true
  })

  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute(
    'data-titan-chordpro-reading',
    'partitura',
  )
  const systems = page.locator('[data-score-system]')
  await expect.poll(async () => systems.count(), { timeout: 30000 }).toBeGreaterThan(2)

  // Stopped at the top, there is no band.
  await expect(page.locator('[data-score-band]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Opções de Pauta da música' }).click()
  await expect(page.getByRole('dialog', { name: 'Opções de Pauta da música' })).toBeVisible()
  await page.locator('[data-listen]').click()
  const bar = page.getByRole('toolbar', { name: 'Ouvir a partitura' })
  await expect(bar).toBeVisible()

  // Opening the bar already moves the band to the cursor (first bar), even
  // though Rolar never started: without the Ouvir rule there is no band.
  await expect(page.locator('[data-listen-cursor]')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('[data-score-band]')).toHaveCount(1)
  const systemOf = (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const nodes = [...document.querySelectorAll('[data-score-system]')]
      const system = el.closest('[data-score-system]')
      return system ? nodes.indexOf(system) : -1
    })
  await expect.poll(() => systemOf('[data-listen-cursor]'), { timeout: 10000 }).toBeGreaterThanOrEqual(0)
  expect(await systemOf('[data-score-band]')).toBe(await systemOf('[data-listen-cursor]'))

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  const live = () => bar.locator('.titan-chordpro-live').innerText()
  await expect.poll(live, { timeout: 15000 }).toMatch(/Compasso \d+/)

  // Seek deep into the song while paused, so the cursor holds still for the
  // exact-beat assertion: while playing it keeps advancing and the poll can
  // miss its window. The band marks the cursor's system and the live region
  // names the tapped bar; resuming then proves the bar keeps reporting.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
  const beats = (await page
    .locator('.titan-chordpro-notation-systems')
    .getAttribute('data-listen-beats')
    .then((raw) => JSON.parse(raw!))) as ListenBeat[]
  const later = beats[Math.floor(beats.length * 0.66)]!
  // The tap indexes a drawn system: wait for it so a redraw under a parallel
  // gate cannot hand the evaluate a missing node.
  await expect
    .poll(async () => page.locator('.titan-chordpro-notation-system').count(), { timeout: 10000 })
    .toBeGreaterThan(later.s)
  await page.locator('.titan-chordpro-notation-systems').evaluate((el, t: { s: number; x: number }) => {
    const system = el.children[t.s] as HTMLElement
    const rect = system.getBoundingClientRect()
    system.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: rect.left + t.x,
        clientY: rect.top + 60,
      }),
    )
  }, { s: later.s, x: later.x })
  await expect
    .poll(async () => page.locator('[data-listen-cursor]').getAttribute('data-beat-key'), { timeout: 10000 })
    .toBe(later.key)
  await expect.poll(live, { timeout: 10000 }).toMatch(/Compasso \d+/)
  expect(await systemOf('[data-score-band]')).toBe(await systemOf('[data-listen-cursor]'))
  // The paused tap armed the next play from the tapped beat: resume and the
  // bar keeps naming bars while it sounds.
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
  await expect.poll(live, { timeout: 10000 }).toMatch(/Compasso \d+/)

  // ✕ drops the cursor and hands the band back to Rolar (stopped: no band).
  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.locator('[data-listen-cursor]')).toHaveCount(0)
  await expect(page.locator('[data-score-band]')).toHaveCount(0)

  // Rolar raises the band again from its own playhead, proving the handoff.
  // ALPHATAB-L4 fix 6: the Rolar clock runs on timers the harness fakes, so
  // the band can land after the fixed 2.5 s under a parallel gate — poll for
  // it (1 failure in 54 runs) instead of asserting it right after the run.
  await page.clock.install()
  await page.getByRole('button', { name: 'Rolar', exact: true }).first().evaluate((el: HTMLButtonElement) => el.click())
  await page.clock.runFor(2500)
  await expect(page.getByRole('button', { name: 'Parar', exact: true }).first()).toBeVisible({ timeout: 10000 })
  await expect.poll(async () => page.locator('[data-score-band]').count(), { timeout: 15000 }).toBe(1)

  expect(errors).toEqual([])
})
