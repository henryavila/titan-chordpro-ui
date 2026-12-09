import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1280, height: 900 } })

type ListenBeat = { s: number; x: number; key: string }

/**
 * ALPHATAB-L4: Ouvir in the whole-song Partitura reading — Faixas (solo/mute)
 * and the page following the cursor, with Rolar parked while it sounds.
 * Headless WebKit has no audio sink, so the SoundFont stays silent here.
 */
test('ouvir the whole song: faixas mute the reading track and the page follows the cursor', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  await page.goto('/?chart=song-full')
  await expect(page.getByText('Linha da cifra com acordes')).toBeVisible()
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

  // No isolation: the bar offers Faixas with Solo/Mudo per file track.
  await bar.getByRole('button', { name: 'Faixas' }).click()
  const faixas = page.getByRole('group', { name: 'Faixas' })
  await expect(faixas).toBeVisible()
  await expect(faixas.getByRole('button', { name: 'Só esta faixa' })).toBeVisible()
  await expect(faixas.getByRole('button', { name: 'Tudo menos esta faixa' })).toBeVisible()
  const leitura = faixas.locator('.titan-chordpro-listen-tracks-row', { hasText: '(leitura)' })
  await expect(leitura).toHaveCount(1)

  await bar.getByRole('button', { name: 'Tocar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 30000 })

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
      const system = el.closest('[data-score-system]') as HTMLElement
      return system.getBoundingClientRect().top
    })

  // Seek two thirds into the song with a synthetic tap (no hand scroll, so
  // only the follow moves the page): the cursor jumps there and the page
  // scrolls the system into the upper third, measured from the DOM.
  const beats = (await page
    .locator('.titan-chordpro-notation-systems')
    .getAttribute('data-listen-beats')
    .then((raw) => JSON.parse(raw!))) as ListenBeat[]
  const later = beats[Math.floor(beats.length * 0.66)]!
  const before = await scrollTop()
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
  await expect.poll(scrollTop, { timeout: 10000 }).toBeGreaterThan(before)
  const viewportH = await page.evaluate(() => window.innerHeight)
  await expect.poll(cursorSystemTop, { timeout: 10000 }).toBeLessThan(viewportH / 2)

  // Mute the visible track via Faixas: the player engine itself reports it muted
  // (its hidden host publishes the mix only after alphaTab was told).
  await expect(bar).toHaveAttribute('data-listen-state', 'playing', { timeout: 5000 })
  await leitura.getByRole('button', { name: /Mudo / }).click()
  await expect
    .poll(
      () =>
        page
          .locator('[data-titan-chordpro-score-player]')
          .evaluate((el) => (el as HTMLElement).dataset.engineMuted ?? ''),
      { timeout: 5000 },
    )
    .toBe('5')

  // ❚❚ pauses: Rolar comes back exactly as it was (enabled, not started).
  await bar.getByRole('button', { name: 'Pausar' }).click()
  await expect(bar).toHaveAttribute('data-listen-state', 'paused', { timeout: 5000 })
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
