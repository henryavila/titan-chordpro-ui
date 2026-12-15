import { expect, test, type Page } from '@playwright/test'

async function openScoreOptions(page: Page, name = 'Solo') {
  const trigger = page.getByRole('button', { name: `Opções de ${name}` })
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
  await expect(page.getByRole('dialog', { name: `Opções de ${name}` })).toBeVisible()
  return trigger
}

test('shows letter notes above TAB and partitura, switches to solfege, and remembers visibility', async ({ page }, info) => {
  await page.goto('/notation.html?file=notes.gp')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page)
  const toggle = page.getByRole('button', { name: 'Notas', exact: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  const tabLane = page.getByLabel('Notas da TAB').first()
  await expect(tabLane.locator('.titan-chordpro-note-name').first()).toBeVisible()
  await expect(tabLane.locator('.titan-chordpro-note-name').first()).toHaveText('F')
  const overlaps = await tabLane.locator('.titan-chordpro-note-name').evaluateAll(nodes => nodes.some((node, i) => nodes.slice(i + 1).some(other => {
    const a = node.getBoundingClientRect(), b = other.getBoundingClientRect()
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  })))
  expect(overlaps).toBe(false)
  await page.screenshot({ path: info.outputPath('note-names-tab.png') })
  expect(await tabLane.evaluate(el => el.compareDocumentPosition(el.parentElement!.querySelector('svg')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy()
  const tabSvg = await page.locator('.titan-chordpro-notation-paper svg').first().innerHTML()
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Partitura', exact: true }).click()
  await expect.poll(() => page.locator('.titan-chordpro-notation-paper svg').first().innerHTML()).not.toBe(tabSvg)
  const scoreLane = page.getByLabel('Notas da partitura').first()
  await expect(scoreLane.locator('.titan-chordpro-note-name').first()).toBeVisible()
  await expect(scoreLane.locator('.titan-chordpro-note-name').first()).toHaveText('F')
  await page.screenshot({ path: info.outputPath('note-names-score.png') })
  expect(await scoreLane.evaluate(el => el.compareDocumentPosition(el.parentElement!.querySelector('svg')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy()
  await page.keyboard.press('Escape')
  await page.locator('#toggle-format').click()
  await expect(scoreLane.locator('.titan-chordpro-note-name').first()).toHaveText('Fá')
  await page.reload()
  await openScoreOptions(page)
  await expect(page.getByRole('button', { name: 'Notas', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Notas da TAB').locator('.titan-chordpro-note-name').first()).toHaveText('F')
  await page.setViewportSize({ width: 375, height: 850 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  const cardBox = (await page.locator('.titan-chordpro-external-score').boundingBox())!
  const moreBox = (await page.getByRole('button', { name: 'Opções de Solo' }).boundingBox())!
  expect(moreBox.x + moreBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
  await page.setViewportSize({ width: 320, height: 850 })
  const narrowCard = (await page.locator('.titan-chordpro-external-score').boundingBox())!
  const narrowMore = (await page.getByRole('button', { name: 'Opções de Solo' }).boundingBox())!
  expect(narrowMore.x + narrowMore.width).toBeLessThanOrEqual(narrowCard.x + narrowCard.width)
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Notas', exact: true }).click()
  await expect(page.locator('.titan-chordpro-note-names')).toHaveCount(0)
})
test('shows note names above MusicXML when the file has only a partitura', async ({ page }) => {
  await page.goto('/notation.html?file=piano.musicxml')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Notas', exact: true }).click()
  const scoreLane = page.getByLabel('Notas da partitura').first()
  await expect(scoreLane.locator('.titan-chordpro-note-name').first()).toBeVisible()
  expect(await scoreLane.evaluate(el => el.compareDocumentPosition(el.parentElement!.querySelector('svg')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy()
  await expect(page.getByLabel('Notas da TAB')).toHaveCount(0)
})
for (const file of ['notes.gp', 'notes.gp5', 'bends.musicxml', 'bends.gp', 'piano.musicxml']) {
  test(`renders ${file}, switches notation and fits a phone`, async ({ page }, info) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await page.setViewportSize({ width: 900, height: 900 })
    await page.goto(`/notation.html?file=${file}`)
    await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({ timeout: 30000 })
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await openScoreOptions(page)
    const partitura = page.getByRole('button', { name: 'Partitura', exact: true })
    await partitura.click()
    await expect(partitura).toHaveAttribute('aria-pressed', 'true')
    await page.setViewportSize({ width: 375, height: 850 })
    await openScoreOptions(page)
    await expect(page.getByRole('button', { name: /^Auto \(/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
    const tab = page.getByRole('button', { name: 'TAB', exact: true })
    if (file === 'piano.musicxml') {
      await expect(tab).toBeDisabled()
      await expect(page.getByText('Este arquivo não traz posições nas cordas para exibir TAB.')).toBeVisible()
    }
    if (file.endsWith('.gp') || file.endsWith('.gp5')) await expect(tab).toBeEnabled()
    if (await tab.isEnabled()) { await tab.click(); await expect(tab).toHaveAttribute('aria-pressed', 'true') }
    await page.getByRole('button', { name: '150%', exact: true }).click()
    await expect(page.getByRole('button', { name: '150%', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: info.outputPath(`${file}-phone.png`), fullPage: true })
    expect(errors).toEqual([])
  })
}
test('edits the selected excerpt and saves the reference', async ({ page }) => {
  await page.goto('/notation.html?edit=1&file=bends.musicxml')
  await expect(page.getByRole('button', { name: 'Faixa', exact: true })).toBeVisible()
  await page.getByLabel('Primeiro compasso').fill('2')
  await page.getByLabel('Último compasso').fill('2')
  await page.getByRole('button', { name: 'Salvar trecho na cifra' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-saved', /track=1 start=2 end=2/)
})

test('downloads the original file named after the Titan block', async ({ page }) => {
  await page.goto('/notation.html?file=notes.gp&name=Solo%20de%20entrada')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page, 'Solo de entrada')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar Solo de entrada' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('Solo de entrada.gp')
})

test('downloads MusicXML with the block name and the original extension', async ({ page }) => {
  await page.goto('/notation.html?file=piano.musicxml&name=Melodia')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page, 'Melodia')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar Melodia' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('Melodia.musicxml')
})

test('downloads only the excerpt as .gp and .mid with the block name', async ({ page }) => {
  await page.goto('/notation.html?file=notes.gp&name=Solo%20de%20entrada')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page, 'Solo de entrada')
  await expect(page.getByRole('button', { name: 'Baixar só o trecho (.gp)' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Baixar MIDI do trecho' })).toBeVisible()
  const [gp] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar só o trecho (.gp)' }).click(),
  ])
  expect(gp.suggestedFilename()).toBe('Solo de entrada.gp')
  await openScoreOptions(page, 'Solo de entrada')
  const [mid] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar MIDI do trecho' }).click(),
  ])
  expect(mid.suggestedFilename()).toBe('Solo de entrada.mid')
  await page.goto('/notation.html?file=notes.gp')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await openScoreOptions(page)
  const [nameless] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Baixar só o trecho (.gp)' }).click(),
  ])
  expect(nameless.suggestedFilename()).toBe('Solo.gp')
})

test('uploads an original Guitar Pro file and stores only its reference', async ({ page }) => {
  await page.goto('/notation.html?edit=1')
  await expect(page.getByRole('button', { name: 'Faixa', exact: true })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles('fixtures/notation/notes.gp')
  await expect(page.getByRole('button', { name: 'Salvar trecho na cifra' })).toBeEnabled()
  await page.getByRole('button', { name: 'Salvar trecho na cifra' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-saved', '{x_titan_score: src="stored/solo.gp" track=1 start=1 end=1 rhythm=extended name="Solo"}')
})

test('Titan renders only the selected bars, without file furniture, and follows theme changes', async ({ page }, info) => {
  await page.goto('/notation.html?file=chords.gp&start=2&end=2&dark=1')
  const system = page.locator('.titan-chordpro-notation-system')
  await expect(system.first()).toBeVisible()
  expect(await system.count()).toBe(1)
  await expect(system).toHaveAttribute('data-first-bar', '2')
  await expect(system).toHaveAttribute('data-last-bar', '2')
  await expect(page.locator('.titan-chordpro-notation-paper')).not.toContainText(/rendered by|Tuning|Copyright/)
  await expect(page.locator('.titan-chordpro-notation-paper .at-chord-diagram')).toHaveCount(0)
  const notation = page.locator('.titan-chordpro-notation-paper')
  await expect.poll(async () => (await notation.innerHTML()).toLowerCase()).toContain('#eaecf2')
  await page.screenshot({ path: info.outputPath('titan-solo-dark.png') })
  await page.locator('#toggle-theme').click()
  await expect.poll(async () => (await notation.innerHTML()).toLowerCase()).toContain('#13161d')
  await expect.poll(async () => (await notation.innerHTML()).toLowerCase()).not.toContain('#eaecf2')
  expect(await notation.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  await page.screenshot({ path: info.outputPath('titan-solo-light.png') })
})

test('Titan zoom menu follows both themes and supports keyboard and dismissal', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 850 })
  await page.goto('/notation.html?file=notes.gp&dark=1')
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  const trigger = page.getByRole('button', { name: 'Opções de Solo' })
  const menu = page.getByRole('dialog', { name: 'Opções de Solo' })
  await expect(page.locator('.titan-chordpro-external-score select')).toHaveCount(0)
  for (const theme of ['dark', 'light']) {
    await openScoreOptions(page)
    await expect(menu).toBeVisible()
    const card = page.locator('.titan-chordpro-score-more-card')
    await expect(card).toHaveCSS('background-color', theme === 'dark' ? 'rgb(23, 27, 36)' : 'rgb(255, 255, 255)')
    await expect(card).toHaveCSS('color', theme === 'dark' ? 'rgb(234, 236, 242)' : 'rgb(19, 22, 29)')
    await expect(page.getByRole('button', { name: /^Auto \(/ })).toHaveCSS('color', theme === 'dark' ? 'rgb(132, 223, 166)' : 'rgb(23, 113, 60)')
    const bounds = await menu.boundingBox()
    expect(bounds!.x).toBeGreaterThanOrEqual(0)
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(375)
    await page.screenshot({ path: info.outputPath(`zoom-${theme}.png`) })
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(trigger).toBeFocused()
    if (theme === 'dark') await page.locator('#toggle-theme').click()
  }
  await openScoreOptions(page)
  await page.getByRole('button', { name: '150%', exact: true }).click()
  await expect(page.getByRole('button', { name: '150%', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: /^Auto \(/ }).click()
  await expect(page.getByRole('button', { name: /^Auto \(/ })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await trigger.click()
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
})


test('three TAB rhythms render differently, persist and reset without editing the excerpt', async ({ page }, info) => {
  await page.goto('/notation.html?file=chords.gp')
  const paper = page.locator('.titan-chordpro-notation-paper')
  await expect(paper.locator('svg').first()).toBeVisible()
  const initial = await paper.innerHTML()
  await openScoreOptions(page)
  await page.getByRole('button', { name: 'Ritmo na base', exact: true }).click()
  await expect.poll(() => paper.innerHTML()).not.toBe(initial)
  const base = await paper.innerHTML()
  await page.screenshot({ path: info.outputPath('rhythm-base.png'), fullPage: true })
  await page.reload()
  await expect(paper.locator('svg').first()).toBeVisible()
  await openScoreOptions(page)
  await expect(page.getByRole('button', { name: 'Ritmo na base', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await paper.innerHTML()).toBe(base)
  await page.getByRole('button', { name: 'Sem ritmo', exact: true }).click()
  await expect.poll(() => paper.innerHTML()).not.toBe(base)
  expect(await paper.innerHTML()).not.toBe(initial)
  await page.screenshot({ path: info.outputPath('rhythm-none.png'), fullPage: true })
  await page.getByRole('button', { name: 'Padrão do trecho', exact: true }).click()
  await expect.poll(() => paper.innerHTML()).toBe(initial)
  await page.screenshot({ path: info.outputPath('rhythm-extended.png'), fullPage: true })
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('titan-chordpro:user-preferences') ?? '{}'))).not.toHaveProperty('tabRhythm')
})

test('author chooses the default independently of the saved reading preference', async ({ page }) => {
  await page.goto('/notation.html?edit=1&file=chords.gp')
  await page.evaluate(() => localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ tabRhythm: 'none' })))
  await page.reload()
  const rhythm = page.getByRole('button', { name: 'Ritmo padrão da TAB', exact: true })
  await expect(rhythm).toBeVisible()
  await rhythm.click()
  await page.getByRole('option', { name: 'Ritmo na base', exact: true }).click()
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ritmo da TAB', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Salvar trecho na cifra' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-saved', /rhythm=base name="Solo"}/)
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('titan-chordpro:user-preferences') ?? '{}')).tabRhythm).toBe('none')
})

for (const size of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
  for (const theme of ['light', 'dark']) {
    test(`import layout and interval ${size.width} ${theme}`, async ({ page }, info) => {
      await page.setViewportSize(size)
      await page.goto(`/notation.html?edit=1&file=chords.gp${theme === 'dark' ? '&dark=1' : ''}`)
      const dialog = page.getByRole('dialog')
      await expect(dialog.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
      await expect(dialog.locator('select')).toHaveCount(0)
      const first = page.getByRole('spinbutton', { name: 'Primeiro compasso' })
      const last = page.getByRole('spinbutton', { name: 'Último compasso' })
      await last.fill('9999')
      await last.press('Tab')
      await expect(last).toHaveValue('5')
      await first.fill('-3')
      await first.press('Tab')
      await expect(first).toHaveValue('1')
      const start = page.getByRole('slider', { name: 'Início do intervalo' })
      await start.focus()
      await start.press('ArrowRight')
      await expect(first).toHaveValue('2')
      const end = page.getByRole('slider', { name: 'Fim do intervalo' })
      await end.focus()
      await end.press('ArrowLeft')
      await expect(last).toHaveValue('4')
      await expect(dialog.locator('.titan-chordpro-import-score-actions')).toContainText('3 compassos selecionados')
      const rhythm = page.getByRole('button', { name: 'Ritmo padrão da TAB', exact: true })
      await rhythm.click()
      await expect(page.getByRole('listbox', { name: 'Ritmo padrão da TAB' })).toBeVisible()
      const menuBounds = await page.getByRole('listbox', { name: 'Ritmo padrão da TAB' }).boundingBox()
      const bodyBounds = await dialog.locator('.titan-chordpro-import-score-body').boundingBox()
      expect(menuBounds!.y).toBeGreaterThanOrEqual(bodyBounds!.y)
      expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(bodyBounds!.y + bodyBounds!.height)
      await page.screenshot({ path: info.outputPath(`import-${size.width}-${theme}-menu.png`) })
      await page.getByRole('option', { name: 'Ritmo na base', exact: true }).click()
      await expect(dialog).toBeVisible()
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width)
      await dialog.locator('.titan-chordpro-import-score-body').evaluate(el => { el.scrollTop = 0 })
      await page.screenshot({ path: info.outputPath(`import-${size.width}-${theme}.png`) })
      const save = page.getByRole('button', { name: 'Salvar trecho na cifra' })
      const box = await save.boundingBox()
      expect(box!.y + box!.height).toBeLessThanOrEqual(size.height)
      await save.click()
      await expect(page.locator('body')).toHaveAttribute('data-saved', /start=2 end=4 rhythm=base name="Solo"}/)
    })
  }
}

test('new upload and a single-bar file remain usable on a small phone', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/notation.html?edit=1&new=1')
  await expect(page.getByRole('button', { name: 'Escolher arquivo', exact: true })).toBeVisible()
  await page.getByRole('dialog').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  await page.screenshot({ path: info.outputPath('import-empty-phone.png') })
  await page.locator('input[type="file"]').setInputFiles('fixtures/notation/notes.gp')
  await expect(page.getByRole('spinbutton', { name: 'Último compasso' })).toHaveValue('1')
  await expect(page.getByRole('slider', { name: 'Início do intervalo' })).toBeDisabled()
  await expect(page.getByRole('slider', { name: 'Fim do intervalo' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Salvar trecho na cifra' })).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await expect(page.getByRole('button', { name: 'Ritmo padrão da TAB', exact: true })).toContainText('Ritmo na base')
  await page.getByRole('button', { name: 'Salvar trecho na cifra' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-saved', '{x_titan_score: src="stored/solo.gp" track=1 start=1 end=1 rhythm=base name="Solo"}')
})


test('range handles drag independently and cannot cross', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/notation.html?edit=1&file=chords.gp')
  const first = page.getByRole('spinbutton', { name: 'Primeiro compasso' })
  const last = page.getByRole('spinbutton', { name: 'Último compasso' })
  await expect(first).toHaveValue('1')
  const slider = page.getByRole('slider', { name: 'Início do intervalo' })
  const box = (await slider.boundingBox())!
  const at = (bar: number) => box.x + 12 + (box.width - 24) * (bar - 1) / 4
  await page.mouse.move(at(1), box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(at(3), box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(first).toHaveValue('3')
  await page.mouse.move(at(5), box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(at(1), box.y + box.height / 2, { steps: 12 })
  await page.mouse.up()
  await expect(last).toHaveValue('3')
  await first.fill('5')
  await first.press('Tab')
  await expect(first).toHaveValue('3')
  await page.getByRole('button', { name: 'Selecionar tudo' }).click()
  await expect(first).toHaveValue('1')
  await expect(last).toHaveValue('5')
})

for (const width of [375, 1280]) {
  test(`score options sit on the title row at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/notation.html?file=chords.gp')
    await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
    await expect(page.locator('.titan-chordpro-score-controls')).toHaveCount(0)
    const more = page.getByRole('button', { name: 'Opções de Solo' })
    const title = page.locator('.titan-chordpro-score-heading .titan-chordpro-figure-kind, .titan-chordpro-notation-title').first()
    const moreBox = (await more.boundingBox())!
    const titleBox = (await title.boundingBox())!
    expect(Math.abs(moreBox.y - titleBox.y)).toBeLessThan(24)
    expect(moreBox.x + moreBox.width).toBeLessThanOrEqual(width)
    await openScoreOptions(page)
    await expect(page.getByRole('button', { name: 'TAB', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Partitura', exact: true })).toBeVisible()
    const menu = (await page.getByRole('dialog', { name: 'Opções de Solo' }).boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(0)
    expect(menu.x + menu.width).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath(`compact-controls-${width}.png`) })
  })
}

for (const width of [375, 1280]) {
  test(`TAB and Partitura stay one equal switch at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?chart=song-score')
    const trigger = page.getByRole('button', { name: 'Opções de Pauta da música' })
    await expect(trigger).toBeVisible()
    const triggerHit = await trigger.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return top === el || (!!top && el.contains(top))
    })
    expect(triggerHit, 'the options button is covered').toBe(true)
    await trigger.click()
    const presentation = page.getByRole('group', { name: 'Apresentação' })
    const geometry = await presentation.evaluate((group) => {
      const buttons = [...group.querySelectorAll(':scope > button')].map((el) => {
        const r = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return {
          text: (el.textContent ?? '').trim(),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
          pressed: el.getAttribute('aria-pressed') === 'true',
          bg: cs.backgroundColor,
        }
      })
      const gr = group.getBoundingClientRect()
      return { buttons, groupH: Math.round(gr.height), groupW: Math.round(gr.width) }
    })
    expect(geometry.buttons.map((b) => b.text)).toEqual(['TAB', 'Partitura'])
    expect(geometry.groupH).toBe(40)
    const [tab, partitura] = geometry.buttons
    expect(tab!.y).toBe(partitura!.y)
    expect(tab!.h).toBe(partitura!.h)
    expect(tab!.h).toBeGreaterThanOrEqual(32)
    expect(Math.abs(tab!.w - partitura!.w)).toBeLessThanOrEqual(2)
    expect(tab!.w + partitura!.w).toBeGreaterThan(geometry.groupW - 16)
    const pressed = geometry.buttons.find((b) => b.pressed)
    expect(pressed?.bg, JSON.stringify(geometry)).not.toBe('rgba(0, 0, 0, 0)')
    const cardBg = await page.locator('.titan-chordpro-score-more-card').evaluate((el) => getComputedStyle(el).backgroundColor)
    const parts = cardBg.match(/[\d.]+/g)?.map(Number) ?? []
    const alpha = parts.length === 4 ? parts[3]! : 1
    expect(alpha, `menu must hide the chart behind TAB/Partitura, got ${cardBg}`).toBe(1)
    const tabHit = await page.getByRole('group', { name: 'Apresentação' }).getByRole('button', { name: 'TAB', exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return top === el
    })
    expect(tabHit, 'TAB is not the hit target inside the menu').toBe(true)
    await page.mouse.move(0, 0)
    const action = await page.getByRole('button', { name: 'Ler só a partitura' }).evaluate((el) => {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return {
        outside: !el.closest('.titan-chordpro-root'),
        pad: s.paddingLeft,
        minH: s.minHeight,
        h: Math.round(r.height),
        radius: s.borderTopLeftRadius,
        border: s.borderTopWidth,
        bg: s.backgroundColor,
        color: s.color,
      }
    })
    expect(action, 'action row fell back to the native white button').toEqual({
      outside: true,
      pad: '14px',
      minH: '44px',
      h: 44,
      radius: '13px',
      border: '1px',
      bg: 'rgba(19, 22, 29, 0.035)',
      color: 'rgb(19, 22, 29)',
    })
  })
}

test('stacked score actions keep a gap instead of one white block', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?chart=song-score')
  await page.getByRole('button', { name: 'Editar esta cifra' }).click()
  await page.getByRole('button', { name: 'Opções de Pauta da música' }).click()
  const gap = await page.locator('.titan-chordpro-score-sheet button.titan-chordpro-surface-btn').evaluateAll((els) => {
    const rows = els.map((el) => el.getBoundingClientRect())
    const download = rows.at(-2)!
    const adjust = rows.at(-1)!
    return Math.round(adjust.top - download.bottom)
  })
  expect(gap).toBe(6)
})
