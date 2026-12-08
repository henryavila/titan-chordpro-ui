import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importer, Settings } from '@coderline/alphatab'

function loadScore(name: string) {
  const bytes = new Uint8Array(readFileSync(`fixtures/notation/${name}`))
  return importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings())
}

function allBeats(score: ReturnType<typeof loadScore>) {
  return score.tracks.flatMap((track) =>
    track.staves.flatMap((staff) =>
      staff.bars.flatMap((bar) => bar.voices.flatMap((voice) => voice.beats)),
    ),
  )
}

describe('notation fixtures (alphaTab 9dc087c)', () => {
  it('repeat-alternate-endings.gp has a repeated close and alternate endings', () => {
    const score = loadScore('repeat-alternate-endings.gp')
    expect(score.masterBars.some((bar) => bar.repeatCount > 0)).toBe(true)
    expect(score.masterBars.some((bar) => bar.alternateEndings > 0)).toBe(true)
  })

  it('directions.gp has D.S./Coda/Fine directions on master bars', () => {
    const score = loadScore('directions.gp')
    expect(score.masterBars.some((bar) => bar.directions != null && bar.directions.size > 0)).toBe(true)
  })

  it('beat-lyrics.gp carries beat lyrics; lyrics.gp loads but carries none', () => {
    const withLyrics = allBeats(loadScore('beat-lyrics.gp')).filter((beat) =>
      beat.lyrics?.some((line) => line !== ''),
    )
    expect(withLyrics.length).toBeGreaterThan(0)

    const template = loadScore('lyrics.gp')
    expect(template.tracks).toHaveLength(2)
    expect(
      allBeats(template).filter((beat) => beat.lyrics?.some((line) => line !== '')),
    ).toHaveLength(0)
  })

  it('syncpoints.gp loads with a backing track and bar sync points', () => {
    const score = loadScore('syncpoints.gp')
    expect(score.backingTrack).toBeDefined()
    expect(score.backingTrack?.rawAudioFile).toBeInstanceOf(Uint8Array)
    expect(score.backingTrack?.rawAudioFile?.length).toBeGreaterThan(0)
    const bars = score.masterBars.filter((bar) => bar.syncPoints && bar.syncPoints.length > 0)
    expect(bars.length).toBe(7)
    expect(bars.reduce((sum, bar) => sum + (bar.syncPoints?.length ?? 0), 0)).toBe(9)
  })
})
