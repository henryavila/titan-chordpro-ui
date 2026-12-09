import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { importer, Settings } from '@coderline/alphatab'
import { timingFromScore } from '../../src/vue/chart/score-timing'
import { playOrder } from '../../src/vue/chart/notation-loader'

test.use({ viewport: { width: 390, height: 844 } })

async function openScoreOptions(page: Page, name: string) {
  const trigger = page.getByRole('button', { name: `Opções de ${name}` })
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
  await expect(page.getByRole('dialog', { name: `Opções de ${name}` })).toBeVisible()
}

function parseWav(bytes: Buffer) {
  const ascii = (offset: number, length: number) => bytes.subarray(offset, offset + length).toString('ascii')
  expect(ascii(0, 4)).toBe('RIFF')
  expect(ascii(8, 4)).toBe('WAVE')
  let offset = 12
  let fmt: { audioFormat: number; channels: number; sampleRate: number; byteRate: number } | null = null
  let dataSize = -1
  while (offset + 8 <= bytes.length) {
    const id = ascii(offset, 4)
    const size = bytes.readUInt32LE(offset + 4)
    if (id === 'fmt ') {
      fmt = {
        audioFormat: bytes.readUInt16LE(offset + 8),
        channels: bytes.readUInt16LE(offset + 10),
        sampleRate: bytes.readUInt32LE(offset + 12),
        byteRate: bytes.readUInt32LE(offset + 16),
      }
    } else if (id === 'data') {
      dataSize = size
      break
    }
    offset += 8 + size
  }
  expect(fmt, 'fmt chunk').not.toBeNull()
  expect(fmt!.audioFormat).toBe(1)
  expect(fmt!.channels).toBe(2)
  expect(dataSize).toBeGreaterThan(0)
  return { sampleRate: fmt!.sampleRate, duration: dataSize / fmt!.byteRate }
}

/** Excerpt seconds from the fixture's own tempo and bars — never a per-row estimate. */
async function excerptSeconds(): Promise<number> {
  const bytes = new Uint8Array(await readFile('fixtures/notation/full-song.gp'))
  const score = importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
  const order = await playOrder(score)
  const timing = timingFromScore(score, 'x', 46, 49, order)
  return timing.seconds.reduce((a, b) => a + b, 0)
}

async function downloadAtSpeed(page: Page, name: string, percent: 50 | 75 | 100) {
  await openScoreOptions(page, name)
  await expect(page.getByRole('button', { name: 'Baixar áudio do trecho' })).toBeVisible()
  await page.getByRole('button', { name: 'Baixar áudio do trecho' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 120000 }),
    page.getByRole('button', { name: `Baixar áudio a ${percent}%`, exact: true }).click(),
  ])
  expect(download.suggestedFilename().normalize('NFC')).toBe(`${name} (trecho, ${percent}%).wav`.normalize('NFC'))
  const path = await download.path()
  return parseWav(await readFile(path!))
}

test('excerpt audio downloads as stereo WAV near the fixture duration, slower when slower', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))

  const name = 'Solo do refrão'
  await page.goto(
    `/notation.html?file=full-song.gp&track=5&start=46&end=49&name=${encodeURIComponent(name)}&listen=1`,
  )
  await expect(page.locator('.titan-chordpro-notation-paper svg').first()).toBeVisible({
    timeout: 30000,
  })

  const expected = await excerptSeconds()
  expect(expected).toBeGreaterThan(1)

  const full = await downloadAtSpeed(page, name, 100)
  expect(full.sampleRate).toBe(44100)
  expect(full.duration).toBeGreaterThan(0)
  expect(Math.abs(full.duration - expected) / expected).toBeLessThan(0.15)

  const half = await downloadAtSpeed(page, name, 50)
  const ratio = half.duration / full.duration
  expect(ratio).toBeGreaterThan(1.7)
  expect(ratio).toBeLessThan(2.3)

  expect(errors).toEqual([])
})
