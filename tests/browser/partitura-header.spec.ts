import { expect, test, type Page } from '@playwright/test'

const SHARP = 57954

/** Sharps of the first system's key signature, from the drawn Bravura glyphs. */
function keySignatureSharps(page: Page) {
  return page.locator('[data-score-system] svg').first().evaluate((svg, sharp) =>
    [...(svg.textContent ?? '')].filter((ch) => ch.codePointAt(0) === sharp).length, SHARP)
}

for (const width of [390, 1280]) {
  test(`Só partitura and the card menu sit on the title's centre line at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/?chart=song-excerpt')
    const fold = page.locator('.titan-chordpro-notation-fold.has-more').first()
    await expect(fold.locator('.titan-chordpro-notation-title')).toHaveText('Solo do refrão')
    await expect(fold.locator('[data-read-song]')).toBeVisible()
    await expect(fold.locator('.titan-chordpro-score-more-trigger')).toBeVisible()
    const centres = await fold.evaluate((el) => {
      const centre = (node: Element | null) => {
        const box = node!.getBoundingClientRect()
        return box.top + box.height / 2
      }
      return {
        title: centre(el.querySelector('.titan-chordpro-notation-title')),
        read: centre(el.querySelector('[data-read-song]')),
        menu: centre(el.querySelector('.titan-chordpro-score-more-trigger')),
      }
    })
    expect(Math.abs(centres.read - centres.title), 'Só partitura left the title line').toBeLessThanOrEqual(2)
    expect(Math.abs(centres.menu - centres.title), 'card menu left the title line').toBeLessThanOrEqual(2)
  })

  test(`the staff head Cifra button passes under the sticky header at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/?chart=song-full')
    await page.getByRole('button', { name: 'Partitura da música' }).click()
    await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
    await expect(page.locator('[data-score-system]').first()).toBeVisible()
    const button = page.locator('.titan-chordpro-song-read')
    await expect(button).toBeVisible()
    // Scroll until the button's centre meets the sticky header's centre band.
    await button.evaluate((el) => {
      const head = document.querySelector('[data-titan-chordpro-head]')!
      const scroll = el.closest('.titan-chordpro-scroll') as HTMLElement
      const hr = head.getBoundingClientRect()
      const br = el.getBoundingClientRect()
      scroll.scrollTop += br.top + br.height / 2 - (hr.top + hr.height / 2)
    })
    await page.waitForTimeout(100)
    const hit = await page.evaluate(() => {
      const head = document.querySelector('[data-titan-chordpro-head]')!
      const button = document.querySelector('.titan-chordpro-song-read') as HTMLElement
      const br = button.getBoundingClientRect()
      const hr = head.getBoundingClientRect()
      const under = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
      const title = document.querySelector('.titan-chordpro-head-title')!
      const tr = title.getBoundingClientRect()
      const onTitle = document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2)
      return {
        buttonOverHeader:
          br.top + br.height / 2 > hr.top + 0.5 && br.top + br.height / 2 < hr.bottom - 0.5,
        buttonHit: !!under && (under === button || button.contains(under)),
        headerHit: !!under && head.contains(under),
        titleHitHeader: !!onTitle && head.contains(onTitle),
      }
    })
    expect(hit.buttonOverHeader, 'the button never reached the header band').toBe(true)
    expect(hit.buttonHit, 'the Cifra button stayed above the header').toBe(false)
    expect(hit.headerHit, 'the header did not take the tap over the button').toBe(true)
    expect(hit.titleHitHeader, 'the header title lost the tap to the button').toBe(true)
  })
}

test('the Partitura reading keeps the key control and transposes the drawn score', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const up = page.locator('[data-transpose-up]')
  const down = page.locator('[data-transpose-down]')
  await expect(up).toBeVisible()
  await expect(down).toBeVisible()
  const displayKey = page.locator('[data-display-key]')
  await expect(displayKey).toBeVisible()
  const beforeKey = await displayKey.textContent()
  const before = await keySignatureSharps(page)
  await up.click()
  await expect(page.locator('[data-tone-shift]')).toHaveText('tocando em C#')
  await expect.poll(() => keySignatureSharps(page), {
    message: 'the drawn key signature did not follow the header transposition',
  }).toBeGreaterThan(before)
  await expect(displayKey).toHaveText(beforeKey ?? '')
  await down.click()
  await expect(page.locator('[data-tone-shift]')).toHaveCount(0)
  await expect.poll(() => keySignatureSharps(page)).toBe(before)
})

test('the phone Partitura reading offers the same Tom control in its header', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?chart=song-full')
  await page.getByRole('button', { name: 'Partitura da música' }).click()
  await expect(page.locator('[data-titan-chordpro-reading]')).toHaveAttribute('data-titan-chordpro-reading', 'partitura')
  const tone = page.locator('[data-tone]')
  await expect(tone).toBeVisible()
  await expect(tone).toContainText('Tom')
  const before = await keySignatureSharps(page)
  await tone.click()
  const sheet = page.getByRole('dialog', { name: 'Tom e capotraste' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Subir meio tom' }).click()
  await expect.poll(() => keySignatureSharps(page)).toBeGreaterThan(before)
})
