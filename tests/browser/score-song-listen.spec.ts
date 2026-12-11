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
  // (`api.score.tracks` alone is void: the full score is always there, even
  // when the player isolated one track — `api.tracks` is what rendered.)
  const engineSetup = () =>
    page.locator('[data-titan-chordpro-score-player]').evaluate((host) => {
      const api = (host as unknown as Record<string, unknown>).__titanScoreApi as
        | { score?: { tracks?: unknown[] }; tracks?: unknown[]; settings?: { notation?: { transpositionPitches?: unknown } } }
        | undefined
      if (!api?.score || !api?.tracks || !api?.settings) return null
      const tracks = Array.isArray(api.score.tracks) ? api.score.tracks.length : -1
      const rendered = Array.isArray(api.tracks) ? api.tracks.length : -1
      const pitches = Array.isArray(api.settings?.notation?.transpositionPitches)
        ? (api.settings.notation.transpositionPitches as number[])
        : null
      return { tracks, rendered, pitches }
    })
  await expect.poll(engineSetup, { timeout: 15000 }).not.toBeNull()
  const setup = (await engineSetup())!
  expect(setup.tracks).toBeGreaterThan(1)
  expect(setup.rendered).toBe(setup.tracks)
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
  // Partitura has no batida controls; a real finger must still hit ❚❚.
  await expect(page.locator('[data-strum-btn], [data-strum-more], [data-strum-dock]')).toHaveCount(0)
  const pauseBtn = bar.getByRole('button', { name: 'Pausar' })
  await expect(pauseBtn).toBeVisible()
  await expect
    .poll(async () => bar.getAttribute('data-listen-state'), { timeout: 5000 })
    .toBe('playing')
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

/**
 * ALPHATAB-L4 fix 7 F01: the song score as the chart's first block. Entering
 * the Partitura reading patches `lockScore` on the same mounted card (same
 * v-for index) instead of remounting it — Ouvir must still render the whole
 * band. An isolated-track player renders 1 track here and fails.
 */
test('score-first chart: entering Partitura keeps Ouvir on the whole band', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    ;(window as unknown as Record<string, unknown>).__TITAN_SCORE_ENGINE_HOOK__ = true
  })

  await page.goto('/?chart=vazio&gp=1')
  await expect(page.getByRole('button', { name: 'Guitar Pro / MusicXML' })).toBeVisible()
  await page.getByRole('button', { name: 'Guitar Pro / MusicXML' }).click()
  const dialog = page.getByRole('dialog', { name: 'Solo de Guitar Pro ou MusicXML' })
  await expect(dialog).toBeVisible()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    dialog.getByRole('button', { name: 'Escolher arquivo', exact: true }).click(),
  ])
  await chooser.setFiles('fixtures/notation/full-song.gp')
  await expect(dialog.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({ timeout: 30000 })
  await dialog.getByRole('button', { name: 'Salvar trecho na cifra' }).click()
  await expect(dialog).toHaveCount(0)
  // One block only, the score: the reading below reuses this mounted card.
  await expect(page.locator('[data-external-score]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Só partitura' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute(
    'data-titan-chordpro-reading',
    'partitura',
  )

  await page.getByRole('button', { name: /Opções de/ }).click()
  await expect(page.getByRole('dialog', { name: /Opções de/ })).toBeVisible()
  await page.locator('[data-listen]').click()
  const bar = page.getByRole('toolbar', { name: 'Ouvir a partitura' })
  await expect(bar).toBeVisible()

  const spyReady = installEngineSpy(page)
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await spyReady
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })

  const engineSetup = () =>
    page.locator('[data-titan-chordpro-score-player]').evaluate((host) => {
      const api = (host as unknown as Record<string, unknown>).__titanScoreApi as
        | { score?: { tracks?: unknown[] }; tracks?: unknown[] }
        | undefined
      if (!api?.score || !api?.tracks) return null
      return {
        score: Array.isArray(api.score.tracks) ? api.score.tracks.length : -1,
        rendered: Array.isArray(api.tracks) ? api.tracks.length : -1,
      }
    })
  await expect.poll(engineSetup, { timeout: 15000 }).not.toBeNull()
  const setup = (await engineSetup())!
  expect(setup.score).toBeGreaterThan(1)
  expect(setup.rendered).toBe(setup.score)

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})

/**
 * ALPHATAB-L4 fix 7 F02: the Faixas panel lives inside the sticky Ouvir bar,
 * so opening it after the page followed the cursor keeps every row in view —
 * clicked with real pointer clicks that need no auto-scroll rescue.
 */
test('faixas opens in view after the page has followed the cursor', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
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

  await page.getByRole('button', { name: 'Opções de Pauta da música' }).click()
  await expect(page.getByRole('dialog', { name: 'Opções de Pauta da música' })).toBeVisible()
  await page.locator('[data-listen]').click()
  const bar = page.getByRole('toolbar', { name: 'Ouvir a partitura' })
  await expect(bar).toBeVisible()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  // Hold the page still: pause, then scroll far down by hand.
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })

  const scroller = page.locator('[data-titan-chordpro-scroll]')
  await scroller.evaluate((el) => {
    el.scrollTop = 1200
  })
  const before = await scroller.evaluate((el) => el.scrollTop)
  expect(before).toBeGreaterThan(500)

  // The Faixas button sits on the sticky bar, already in view. Opening the
  // panel grows the sticky box (layout shifts below it); what matters is
  // that every row lands in view — a sibling panel parks above the viewport
  // and only Playwright's auto-scroll rescue would reach it.
  await bar.getByRole('button', { name: 'Faixas' }).click()
  const faixas = page.getByRole('group', { name: 'Faixas' })
  await expect(faixas).toBeVisible()

  const vh = await page.evaluate(() => window.innerHeight)
  const rows = faixas.locator('.titan-chordpro-listen-tracks-row')
  expect(await rows.count()).toBeGreaterThan(2)
  for (let i = 0; i < (await rows.count()); i++) {
    const box = await rows.nth(i).boundingBox()
    expect(box, `faixas row ${i} has a box`).not.toBeNull()
    expect(box!.y, `faixas row ${i} top`).toBeGreaterThanOrEqual(-1)
    expect(box!.y + box!.height, `faixas row ${i} bottom within ${vh}`).toBeLessThanOrEqual(vh + 1)
  }

  // Real pointer clicks on the panel rows need no scroll rescue either.
  const settled = await scroller.evaluate((el) => el.scrollTop)
  await faixas.getByRole('button', { name: 'Só esta faixa' }).click()
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(settled)
  await expect(bar).toHaveAttribute('data-listen-muted', '', { timeout: 5000 })

  await bar.getByRole('button', { name: 'Fechar' }).click()
  await expect(bar).toHaveCount(0)

  expect(errors).toEqual([])
})

/**
 * ALPHATAB-L4 fix 7 F03: on a narrow phone the sticky Ouvir bar is tall, so
 * the follow parks the cursor's system below the bar's live bottom — the
 * sounding notes are never left behind the bar.
 */
test('the follow parks the cursor below the sticky Ouvir bar on phones', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    ;(window as unknown as Record<string, unknown>).__TITAN_SCORE_ENGINE_HOOK__ = true
  })

  for (const size of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size)
    await page.goto('/?chart=song-full')
    await page.getByRole('button', { name: 'Partitura da música' }).click()
    await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute(
      'data-titan-chordpro-reading',
      'partitura',
    )
    const systems = page.locator('[data-score-system]')
    await expect.poll(async () => systems.count(), { timeout: 30000 }).toBeGreaterThan(2)

    await page.getByRole('button', { name: 'Opções de Pauta da música' }).click()
    await expect(page.getByRole('dialog', { name: 'Opções de Pauta da música' })).toBeVisible()
    await page.locator('[data-listen]').click()
    const bar = page.getByRole('toolbar', { name: 'Ouvir a partitura' })
    await expect(bar).toBeVisible()
    await bar.getByRole('button', { name: 'Tocar' }).click()
    await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })

    // Seek two thirds in while paused, resume, and let the follow settle.
    const beats = (await page
      .locator('.titan-chordpro-notation-systems')
      .getAttribute('data-listen-beats')
      .then((raw) => JSON.parse(raw!))) as ListenBeat[]
    const later = beats[Math.floor(beats.length * 0.66)]!
    await bar.getByRole('button', { name: 'Pausar' }).click()
    await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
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
    const scroller = page.locator('[data-titan-chordpro-scroll]')
    const scrollTop = () => scroller.evaluate((el) => el.scrollTop)
    const before = await scrollTop()
    await bar.getByRole('button', { name: 'Tocar' }).click()
    await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 10000 })
    await expect.poll(scrollTop, { timeout: 10000 }).toBeGreaterThan(before)
    await expect
      .poll(async () => {
        const first = await scrollTop()
        await page.waitForTimeout(500)
        return Math.abs((await scrollTop()) - first)
      }, { timeout: 15000 })
      .toBeLessThanOrEqual(2)

    // Hold the cursor still, then prove it sounds below the bar: the point
    // at the cursor's centre hits the notation, never the toolbar.
    await bar.getByRole('button', { name: 'Pausar' }).click()
    await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
    // ❚❚ stops the follow, not the browser: let an in-flight smooth scroll
    // land before measuring, or the point below can miss the viewport.
    await expect
      .poll(async () => {
        const first = await scrollTop()
        await page.waitForTimeout(800)
        return Math.abs((await scrollTop()) - first)
      }, { timeout: 15000 })
      .toBeLessThanOrEqual(2)
    const hit = await page.evaluate(() => {
      const cursor = document.querySelector('[data-listen-cursor]') as HTMLElement | null
      const barEl = document.querySelector('[role="toolbar"][aria-label="Ouvir a partitura"]') as HTMLElement | null
      if (!cursor || !barEl) return null
      const r = cursor.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      const t = document.elementFromPoint(x, y) as HTMLElement | null
      return {
        y,
        cursorTop: r.top,
        cursorHeight: r.height,
        vh: window.innerHeight,
        barBottom: barEl.getBoundingClientRect().bottom,
        hit: t ? `${t.tagName.toLowerCase()}.${String(t.className ?? '').slice(0, 80)}` : 'null',
        inBar: !!t?.closest?.('[role="toolbar"]'),
        inSystem: !!t?.closest?.('[data-score-system]'),
      }
    })
    expect(hit, `no cursor at ${size.width}x${size.height}`).not.toBeNull()
    expect(hit!.inBar, `cursor behind the Ouvir bar at ${size.width}x${size.height}`).toBe(false)
    expect(hit!.inSystem, `cursor off the notation at ${size.width}x${size.height}`).toBe(true)
    expect(hit!.y, `cursor above the bar bottom at ${size.width}x${size.height}`).toBeGreaterThan(hit!.barBottom)

    await bar.getByRole('button', { name: 'Fechar' }).click()
    await expect(bar).toHaveCount(0)
  }

  expect(errors).toEqual([])
})

// The strip still exists in Cifra. Keep its stacking contract on a solo card.
test('Cifra solo Ouvir bar parks below the open batida strip and pause receives a real click', async ({ page }) => {
  await page.goto('/?chart=song-excerpt&strum=1')
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'cifra')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Opções de Solo do refrão' }).click()
  await page.locator('[data-listen]').click()
  const bar = page.getByRole('toolbar', { name: 'Ouvir o solo' })
  await expect(bar).toBeVisible()
  await page.locator('[data-strum-btn]').click()
  await expect(page.locator('[data-strum-dock]')).toBeVisible()
  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })
  await bar.scrollIntoViewIfNeeded()
  const stack = await page.evaluate(() => {
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Ouvir o solo"]') as HTMLElement | null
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
  const pause = bar.getByRole('button', { name: 'Pausar' })
  const hitsPause = await pause.evaluate(el => {
    const r = el.getBoundingClientRect()
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === el
  })
  expect(hitsPause).toBe(true)
  await pause.click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 15000 })
})
