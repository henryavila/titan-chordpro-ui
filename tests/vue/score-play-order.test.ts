import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { model } from '@coderline/alphatab'
import { model as alphaModel } from '@coderline/alphatab'
import { loadNotation, playOrder } from '../../src/vue/chart/notation-loader'
import { timingFromScore } from '../../src/vue/chart/score-timing'

async function load(name: string): Promise<model.Score> {
  return loadNotation(new Uint8Array(readFileSync(`fixtures/notation/${name}`)))
}

function counts(order: number[], bars: number): number[] {
  const plays = new Array<number>(bars).fill(0)
  for (const index of order) plays[index]! += 1
  return plays
}

describe('score play order', () => {
  it('expands the repeat with alternate endings into playback order', async () => {
    const score = await load('repeat-alternate-endings.gp')
    expect(score.masterBars.length).toBe(5)
    const order = await playOrder(score)
    expect(order.length).toBeGreaterThan(score.masterBars.length)
    // The repeat section replays its opening bars; the second ending, the
    // repeat close and the outro play once.
    const plays = counts(order, score.masterBars.length)
    expect(plays[0]).toBeGreaterThan(1)
    expect(plays[1]).toBeGreaterThan(1)
    expect(plays.slice(2)).toEqual([1, 1, 1])
    const timing = timingFromScore(score, 'trecho', 1, undefined, order)
    expect(timing.plays).toEqual([4, 2, 1, 1, 1])
    // 1/4 bars at a steady 120: half a second per play.
    timing.seconds.forEach((sec, i) => {
      expect(sec).toBeCloseTo([2, 1, 0.5, 0.5, 0.5][i]!, 6)
    })
  })

  it('keeps only the excerpt bars when mapping the order to a slice', async () => {
    const score = await load('repeat-alternate-endings.gp')
    const order = await playOrder(score)
    const timing = timingFromScore(score, 'trecho', 2, 4, order)
    expect(timing.seconds).toHaveLength(3)
    expect(timing.plays).toEqual([2, 1, 1])
    timing.seconds.forEach((sec, i) => {
      expect(sec).toBeCloseTo([1, 0.5, 0.5][i]!, 6)
    })
  })

  it('follows D.S./Coda directions past the last master bar', async () => {
    const score = await load('directions.gp')
    expect(score.masterBars.length).toBe(6)
    const order = await playOrder(score)
    expect(order.length).toBeGreaterThan(score.masterBars.length)
    const timing = timingFromScore(score, 'trecho', 1, undefined, order)
    expect(timing.plays).toEqual([2, 2, 1, 1, 1, 1])
    // 4/4 bars at a steady 120: two seconds per play.
    timing.seconds.forEach((sec, i) => {
      expect(sec).toBeCloseTo([4, 4, 2, 2, 2, 2][i]!, 6)
    })
  })

  it('leaves a song without repeats on its file-order seconds', async () => {
    const score = await load('full-song.gp')
    const order = await playOrder(score)
    expect(order).toHaveLength(score.masterBars.length)
    const plain = timingFromScore(score, 'trecho', 1)
    const repeated = timingFromScore(score, 'trecho', 1, undefined, order)
    expect(repeated.plays).toEqual(new Array(score.masterBars.length).fill(1))
    expect(repeated.seconds).toHaveLength(plain.seconds.length)
    repeated.seconds.forEach((sec, i) => {
      expect(sec).toBeCloseTo(plain.seconds[i]!, 9)
    })
    expect(repeated.moments).toEqual(plain.moments)
  })

  it('does not change the score that will be rendered', async () => {
    const score = await load('repeat-alternate-endings.gp')
    const before = alphaModel.JsonConverter.scoreToJson(score)
    await playOrder(score)
    expect(alphaModel.JsonConverter.scoreToJson(score)).toBe(before)
  })
})
