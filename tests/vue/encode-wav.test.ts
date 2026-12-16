import { describe, expect, it } from 'vitest'
import { encodeWav } from '../../src/vue/chart/encode-wav'

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length))
}

function u32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, true)
}

function u16(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getUint16(0, true)
}

function i16(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getInt16(0, true)
}

describe('encodeWav', () => {
  it('writes a RIFF/WAVE header with a stereo fmt chunk', () => {
    const wav = encodeWav(new Float32Array([0, 0, 0.5, -0.5]), 44100)
    expect(wav.length).toBe(44 + 8)
    expect(ascii(wav, 0, 4)).toBe('RIFF')
    expect(u32(wav, 4)).toBe(36 + 8)
    expect(ascii(wav, 8, 4)).toBe('WAVE')
    expect(ascii(wav, 12, 4)).toBe('fmt ')
    expect(u32(wav, 16)).toBe(16)
    expect(u16(wav, 20)).toBe(1)
    expect(u16(wav, 22)).toBe(2)
    expect(u32(wav, 24)).toBe(44100)
    expect(u32(wav, 28)).toBe(44100 * 4)
    expect(u16(wav, 32)).toBe(4)
    expect(u16(wav, 34)).toBe(16)
    expect(ascii(wav, 36, 4)).toBe('data')
    expect(u32(wav, 40)).toBe(8)
  })

  it('scales floats to int16, clipping outside [-1, 1]', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 0.5, 1.5, -2]), 22050)
    expect(wav.length).toBe(44 + 12)
    expect(u32(wav, 24)).toBe(22050)
    expect(i16(wav, 44)).toBe(0)
    expect(i16(wav, 46)).toBe(32767)
    expect(i16(wav, 48)).toBe(-32767)
    expect(i16(wav, 50)).toBe(16384)
    expect(i16(wav, 52)).toBe(32767)
    expect(i16(wav, 54)).toBe(-32767)
  })

  it('rejects a bad sample rate', () => {
    for (const rate of [0, -1, NaN, 44.1, Infinity]) {
      expect(() => encodeWav(new Float32Array([0, 0]), rate)).toThrow()
    }
  })
})
