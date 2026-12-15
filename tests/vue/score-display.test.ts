import { describe, expect, it } from 'vitest'
import { memoryStore, STORE_KEYS } from '../../src/core'
import { createScoreDisplayPreference } from '../../src/vue/use/useScoreDisplay'

describe('personal score display preference', () => {
  it('starts with every switch off and persists without changing the song', () => {
    const store = memoryStore({ 'titan-chordpro:my:song': 'unchanged source', [STORE_KEYS.prefs]: JSON.stringify({ tabRhythm: 'base' }) })
    const preference = createScoreDisplayPreference(store)
    expect(preference.value.value).toEqual({ combined: false, songBook: false, slash: false, chordDiagrams: false })
    preference.set({ combined: true })
    expect(createScoreDisplayPreference(store).value.value).toEqual({ combined: true, songBook: false, slash: false, chordDiagrams: false })
    preference.set({ songBook: true, slash: true, chordDiagrams: true })
    expect(createScoreDisplayPreference(store).value.value).toEqual({ combined: true, songBook: true, slash: true, chordDiagrams: true })
    expect(JSON.parse(store.get(STORE_KEYS.prefs)!)).toMatchObject({ tabRhythm: 'base', scoreCombined: true, scoreSongBook: true, scoreSlash: true, scoreChordDiagrams: true })
    expect(store.get('titan-chordpro:my:song')).toBe('unchanged source')
    preference.set({ combined: false, songBook: false, slash: false, chordDiagrams: false })
    expect(createScoreDisplayPreference(store).value.value).toEqual({ combined: false, songBook: false, slash: false, chordDiagrams: false })
  })
})
