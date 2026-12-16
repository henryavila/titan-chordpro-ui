import { beforeEach, describe, expect, it, vi } from 'vitest'
import { unzip } from '../helpers/unzip-bundle'

const downloaded: Array<{ filename: string; bytes: Uint8Array; mime: string }> = []
vi.mock('../../src/vue/export/run-export', () => ({
  downloadExportedFile: (file: { filename: string; bytes: Uint8Array; mime: string }) => {
    downloaded.push(file)
  },
  runExportJob: async () => {},
}))

import { useExport } from '../../src/vue/use/useExport'

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])

function optsFor(source: string) {
  return {
    source: () => source,
    semitones: () => 0,
    capo: () => 0,
    title: () => 'Faixas',
    key: () => null as string | null,
    personal: () => false,
    accent: () => undefined,
    pdfShouldFail: () => undefined as boolean | undefined,
    slidesShouldFail: () => undefined as boolean | undefined,
    ppsxShouldFail: () => undefined as boolean | undefined,
    resolveScore: () => undefined,
    resolveImage: () => undefined,
    loadBundleAsset: () => async (ref: string, kind: string) => ({
      bytes: kind === 'image' ? png : new TextEncoder().encode(`audio-for:${ref}`),
    }),
    transpose: () => 0,
    flats: () => false,
    defaultAudioArt: () => ({ url: 'https://cdn.example/cover.jpg', width: 512, height: 512 }),
    coverImage: () => undefined,
    slidesImage: () => undefined,
    tabRhythm: () => undefined,
    toast: (_msg: string) => {},
  }
}

describe('useExport default audio cover', () => {
  beforeEach(() => {
    downloaded.length = 0
  })

  it('adds the default cover for a chart with only reference tracks', async () => {
    const api = useExport(optsFor('{x_titan_audio_track: Violão | Base | https://media.example/guia.wav}'))
    await api.doExportBundle()
    expect(api.bundleError.value).toBe('')
    expect(downloaded).toHaveLength(1)
    const entries = unzip(downloaded[0]!.bytes)
    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')!))
    expect(manifest.assets.some((a: { roles: string[] }) => a.roles.includes('track'))).toBe(true)
    expect(manifest.assets.some((a: { roles: string[] }) => a.roles.includes('audio-cover'))).toBe(true)
  })
})
