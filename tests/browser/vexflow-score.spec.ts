import { expect, test } from '@playwright/test'

// No fixture has a ~l tie. A whole note in 3/4 crosses the barline and must
// be drawn as tied fragments by the same renderer used for fixture scores.
const source = `{title: Ligadura em 3/4}
{x_titan_start_of_score: time=3/4 key=C tempo=90 tuning=EADGBE}
| c4:h~l c4:q~l | c4:q d4:h |
{x_titan_end_of_score}`

test('VexFlow draws an inline score with a tie instead of falling back to text', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('titan-chordpro:editSeen', '1'))
  await page.goto('/demo-insertion.html?editMode=persisted')
  await page.locator('[data-edit]').click()
  await page.locator('[data-source]').click()
  await page.getByRole('textbox', { name: 'Fonte ChordPro' }).fill(source)
  await page.getByRole('button', { name: 'Fechar painel de source' }).click()
  await page.locator('[data-save]').click()
  await page.locator('[data-read]').click()
  const score = page.locator('figure[data-score]')
  await expect(score.locator('svg')).toBeVisible()
  await expect(score.locator('.titan-chordpro-score-body')).toHaveCount(0)
  await expect(score.locator('svg text[font-family*="Space Mono"]').first()).toBeVisible()
  const tie = score.locator('svg .vf-stavetie path')
  await expect(tie).toHaveCount(2)
  for (const path of await tie.all()) await expect(path).toHaveAttribute('d', /[CQ]/i)
})
