import { expect, test } from '@playwright/test'

async function openImport(page: import('@playwright/test').Page, file: string) {
  await page.locator('[data-insert]').first().click()
  await page.getByRole('button', { name: 'Guitar Pro / MusicXML', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Solo de Guitar Pro ou MusicXML' })
  await expect(dialog).toBeVisible()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    dialog.getByRole('button', { name: 'Escolher arquivo', exact: true }).click(),
  ])
  await chooser.setFiles(`fixtures/notation/${file}`)
  await expect(dialog.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible()
  return dialog
}

async function readSource(page: import('@playwright/test').Page): Promise<string> {
  await page.locator('[data-source]').click()
  const value = await page.getByRole('textbox', { name: 'Fonte ChordPro' }).inputValue()
  await page.getByRole('button', { name: 'Fechar painel de source' }).click()
  return value
}

test('creates the chart from the file, asks before replacing, undo restores', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?chart=meta&gp=1')
  await page.locator('[data-edit]').click()
  // The source pane stays usable for the direct-fill step below.
  await page.locator('[data-source]').click()

  // Empty chart: the draft fills it in directly, no question. The chart is
  // emptied while the dialog is open (a comment alone already asks).
  const first = await openImport(page, 'beat-lyrics.gp')
  await page.getByRole('textbox', { name: 'Fonte ChordPro' }).fill('')
  await first.getByRole('button', { name: 'Criar cifra deste arquivo' }).click()
  await expect(first).toHaveCount(0)
  // The pane stayed open behind the dialog: close it now that the modal is gone.
  await page.getByRole('button', { name: 'Fechar painel de source' }).click()
  await expect(page.locator('.titan-chordpro-chart')).toContainText('This is a test file for lyrics')
  const draftLyrics = await readSource(page)
  expect(draftLyrics).toContain('{tempo:120}')
  expect(draftLyrics).toContain('This is a test file for lyrics')

  // Chart with content: Cancelar keeps the chart and the open dialog.
  const second = await openImport(page, 'chords.gp')
  await second.getByRole('button', { name: 'Criar cifra deste arquivo' }).click()
  const confirm = page.getByRole('dialog', { name: 'Substituir a cifra atual pelo rascunho do arquivo?' })
  await expect(confirm).toBeVisible()
  await expect(second).toBeVisible()
  await confirm.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(second).toBeVisible()
  await expect(page.locator('.titan-chordpro-chart')).toContainText('This is a test file for lyrics')

  // Substituir replaces in one undo step: undo brings the lyrics back.
  await second.getByRole('button', { name: 'Criar cifra deste arquivo' }).click()
  await expect(page.getByRole('dialog', { name: 'Substituir a cifra atual pelo rascunho do arquivo?' })).toBeVisible()
  await page.getByRole('dialog', { name: 'Substituir a cifra atual pelo rascunho do arquivo?' }).getByRole('button', { name: 'Substituir' }).click()
  await expect(second).toHaveCount(0)
  const draftChords = await readSource(page)
  expect(draftChords).toContain('[Cm]')
  expect(draftChords).not.toContain('This is a test file for lyrics')
  await page.locator('[data-undo]').click()
  expect(await readSource(page)).toBe(draftLyrics)
})
