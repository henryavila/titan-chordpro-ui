import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

for (const file of ['gp', 'xml']) {
  for (const mode of ['TAB', 'Partitura', 'Nenhum']) {
    test(`PDF ${file}: ${mode}`, async ({ page }, info) => {
      await page.goto(`/notation.html?pdf=1&file=${file}`)
      await page.getByRole('button', { name: 'Exportar', exact: true }).click({ force: true })
      await page.locator('[data-export="pdf"]').click()
      await expect(page.locator('[data-pdf-confirm]')).toBeVisible()
      await page.getByRole('radio', { name: mode, exact: true }).check()
      const downloaded = page.waitForEvent('download')
      await page.locator('[data-pdf-download]').click()
      const download = await downloaded
      const path = info.outputPath(`${file}-${mode}.pdf`)
      await download.saveAs(path)
      const pdf = await readFile(path)
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
      expect(pdf.includes(Buffer.from('/Subtype /Image'))).toBe(mode !== 'Nenhum')
      await expect(page.locator('[data-pdf-notation]')).toHaveCount(0)
    })
  }
}
test('a missing TAB keeps the choice open and allows retry with Partitura', async ({ page }) => {
  await page.goto('/notation.html?pdf=1&file=piano')
  await page.getByRole('button', { name: 'Exportar', exact: true }).click({ force: true })
  await page.locator('[data-export="pdf"]').click()
  await page.getByRole('radio', { name: 'TAB', exact: true }).check()
  await page.locator('[data-pdf-download]').click()
  await expect(page.getByRole('dialog', { name: 'Exportar', exact: true }).getByRole('alert')).toContainText('Escolha Partitura ou Nenhum')
  await page.getByRole('radio', { name: 'Partitura', exact: true }).check()
  const downloaded = page.waitForEvent('download')
  await page.locator('[data-pdf-download]').click()
  await downloaded
})

test('a long MusicXML excerpt continues on multiple PDF pages', async ({ page }, info) => {
  await page.goto('/notation.html?pdf=1&file=piano-long')
  await page.getByRole('button', { name: 'Exportar', exact: true }).click({ force: true })
  await page.locator('[data-export="pdf"]').click()
  await page.getByRole('radio', { name: 'Partitura', exact: true }).check()
  const downloaded = page.waitForEvent('download')
  await page.locator('[data-pdf-download]').click()
  const file = await downloaded
  const path = info.outputPath('long-partitura.pdf')
  await file.saveAs(path)
  const data = (await readFile(path)).toString('latin1')
  expect((data.match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(2)
  expect((data.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThan(3)
})

for (const rhythm of ['base', 'none']) {
  test(`PDF renders personal TAB rhythm ${rhythm}`, async ({ page }, info) => {
    await page.goto('/notation.html?pdf=1&file=gp')
    await page.evaluate(value => localStorage.setItem('titan-chordpro:user-preferences', JSON.stringify({ tabRhythm: value })), rhythm)
    await page.reload()
    await page.getByRole('button', { name: 'Exportar', exact: true }).click({ force: true })
    await page.locator('[data-export="pdf"]').click()
    await page.getByRole('radio', { name: 'TAB', exact: true }).check()
    const downloaded = page.waitForEvent('download')
    await page.locator('[data-pdf-download]').click()
    const download = await downloaded
    const path = info.outputPath(`tab-${rhythm}.pdf`)
    await download.saveAs(path)
    expect((await readFile(path)).includes(Buffer.from('/Subtype /Image'))).toBe(true)
  })
}

test('PDF notation follows transposition in Partitura and keeps TAB frets', async ({ page }) => {
  await page.goto('/notation.html')
  const drawn = await page.evaluate(async ({ root }) => {
    const { renderPdfNotation } = await import(`${root}/src/vue/chart/pdf-notation.ts`)
    const { writeScoreReference } = await import(`${root}/src/core/index.ts`)
    const url = (await import(`${root}/fixtures/notation/notes.gp?url`)).default
    const text = writeScoreReference({ src: url, track: 1, start: 1 })
    const images = async (mode: 'tab' | 'score', transpose: number) =>
      (await renderPdfNotation(text, mode, undefined, undefined, transpose, false)).map((image: { data: unknown }) => image.data)
    return {
      tab0: await images('tab', 0),
      tab2: await images('tab', 2),
      score0: await images('score', 0),
      score2: await images('score', 2),
    }
  }, { root: `/@fs${process.cwd()}` })
  expect(drawn.score0.length).toBeGreaterThan(0)
  expect(drawn.score2).toHaveLength(drawn.score0.length)
  expect(drawn.score2).not.toEqual(drawn.score0)
  expect(drawn.tab2).toEqual(drawn.tab0)
})
