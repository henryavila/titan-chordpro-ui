import { describe, expect, it } from 'vitest'
import {
  AUDIO_PIN_CACHE_NAME,
  AUDIO_TRACK_CHOICE_KEY,
  audioPinStorageKey,
  audioTrackKey,
  isAudioPinStale,
  readAudioPinRecord,
  readTrackChoice,
  type AudioPinRecord,
} from '../../src/core/index'

function record(over: Partial<AudioPinRecord> = {}): AudioPinRecord {
  return {
    key: audioTrackKey({ group: 'Referência', name: 'Cantado' }),
    group: 'Referência',
    name: 'Cantado',
    url: 'https://cdn.example/cantado.m4a?h=1',
    bytes: 12,
    at: 123,
    ...over,
  }
}

describe('audio pin pura', () => {
  it('usa o balde próprio, fora do cache automático', () => {
    expect(AUDIO_PIN_CACHE_NAME).toBe('titan-chordpro-audio-pinned-v1')
    expect(AUDIO_PIN_CACHE_NAME).not.toBe('titan-chordpro-audio-ref-v1')
  })

  it('monta a chave do índice por música', () => {
    expect(audioPinStorageKey('mus-1')).toBe('titan-chordpro:audio-pin:mus-1')
  })

  it('a escolha da faixa mora no aparelho', () => {
    expect(AUDIO_TRACK_CHOICE_KEY).toBe('titan-chordpro:audio-track')
  })

  it('lê um registro válido', () => {
    expect(readAudioPinRecord(JSON.stringify(record()))).toEqual(record())
  })

  it('rejeita JSON quebrado e formas erradas', () => {
    expect(readAudioPinRecord(null)).toBeNull()
    expect(readAudioPinRecord('')).toBeNull()
    expect(readAudioPinRecord('não é json')).toBeNull()
    expect(readAudioPinRecord('[]')).toBeNull()
    expect(readAudioPinRecord('42')).toBeNull()
    expect(readAudioPinRecord(JSON.stringify({ ...record(), bytes: 'doze' }))).toBeNull()
    expect(readAudioPinRecord(JSON.stringify({ ...record(), bytes: -1 }))).toBeNull()
    expect(readAudioPinRecord(JSON.stringify({ ...record(), url: '' }))).toBeNull()
    expect(readAudioPinRecord(JSON.stringify({ ...record(), name: '' }))).toBeNull()
    expect(readAudioPinRecord(JSON.stringify({ ...record(), at: Number.NaN }))).toBeNull()
  })

  it('rejeita chave fora da identidade da faixa (grupo + nome)', () => {
    const bad = record({ key: 'outra-coisa' })
    expect(readAudioPinRecord(JSON.stringify(bad))).toBeNull()
    const swapped = record({
      key: audioTrackKey({ group: 'Cantado', name: 'Referência' }),
    })
    expect(readAudioPinRecord(JSON.stringify(swapped))).toBeNull()
  })

  it('acha velhice só com mesma faixa e outra URL', () => {
    const kept = record()
    expect(
      isAudioPinStale(kept, {
        group: 'Referência',
        name: 'Cantado',
        url: 'https://cdn.example/cantado.m4a?h=2',
      }),
    ).toBe(true)
    expect(isAudioPinStale(kept, { group: 'Referência', name: 'Cantado', url: kept.url })).toBe(
      false,
    )
    expect(
      isAudioPinStale(kept, { group: 'Referência', name: 'Playback', url: 'https://x/y' }),
    ).toBe(false)
    expect(isAudioPinStale(null, { group: 'Referência', name: 'Cantado', url: kept.url })).toBe(
      false,
    )
    expect(isAudioPinStale(kept, null)).toBe(false)
  })

  it('lê a faixa escolhida e rejeita o resto', () => {
    expect(readTrackChoice(JSON.stringify({ group: 'Com guia', name: 'Piano' }))).toEqual({
      group: 'Com guia',
      name: 'Piano',
    })
    expect(readTrackChoice(null)).toBeNull()
    expect(readTrackChoice('quebrado')).toBeNull()
    expect(readTrackChoice(JSON.stringify({ group: 'Com guia' }))).toBeNull()
    expect(readTrackChoice(JSON.stringify({ group: 'Com guia', name: '' }))).toBeNull()
  })
})
