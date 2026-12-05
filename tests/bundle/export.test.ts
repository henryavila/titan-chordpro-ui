import { readFileSync } from 'node:fs'
import { unzip } from '../helpers/unzip-bundle'
import { describe, expect, it, vi } from 'vitest'
import { audioTracksOf, normalizeSource, readScoreReference, writeScoreReference } from '../../src/core'
import { exportChartBundle } from '../../src/bundle'


const fixture = normalizeSource(readFileSync('fixtures/013-ele-vive-em-mim-partitura.cho', 'utf8'))
const gp = new Uint8Array(readFileSync('fixtures/notation/notes.gp'))
const png = new Uint8Array(readFileSync('fixtures/assets/ele-vive-intro.png'))
const audio = new Uint8Array(readFileSync('demo/ref-audio.wav'))
const ref = writeScoreReference({ src: 'private/solo.gp?token=secret', track: 1, start: 1, end: 1 })

describe('Cifra completa offline archive', () => {
  it('includes original scores, images, both audio roles and host art, rewriting every attachment locally', async () => {
    const source = fixture + '\n' + ref + '\n' + ref + '\n{x_titan_audio_sung: https://media.example/voz.wav}\n{x_titan_audio_playback: https://media.example/voz.wav}\n{x_titan_youtube: abc123}\n{x_titan_source: https://origin.example/song}'
    const loadAsset = vi.fn(async (_ref: string, kind: string) => ({ bytes: kind === 'score' ? gp : kind === 'audio' ? audio : png }))
    const result = await exportChartBundle(source, { loadAsset, onlineReferences: 'provenance', extras: [{ role: 'audio-cover', data: { bytes: png }, width: 512, height: 512 }, { role: 'slide-background', data: { bytes: png } }] })
    expect(result.mime).toBe('application/zip')
    expect(result.title).toBeTruthy()
    const entries = unzip(result.bytes)
    const text = new TextDecoder().decode(entries.get(result.chart))
    expect(text).not.toContain('https://')
    expect(text).not.toContain('token=secret')
    expect(text).not.toContain('{x_titan_youtube:')
    expect(text).toContain('[Gsus]x')
    expect(text).toContain('track=1 start=1 end=1')
    expect(loadAsset.mock.calls.filter(([, kind]) => kind === 'score')).toHaveLength(1)
    expect(loadAsset.mock.calls.filter(([, kind]) => kind === 'audio')).toHaveLength(1)
    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')))
    expect(manifest.offline).toBe(true)
    for (const asset of manifest.assets) expect(entries.has(asset.path)).toBe(true)
    expect(manifest.assets.find((a: { kind: string }) => a.kind === 'audio').roles).toEqual(['sung', 'playback'])
    expect(audioTracksOf(text).sung).toMatch(/^audios\//)
    const scoreLine = text.split('\n').find(line => line.includes('src="solos/'))!
    expect(entries.get(readScoreReference(scoreLine)!.src)).toEqual(gp)
    expect(new TextDecoder().decode(entries.get('ORIGEM.txt'))).toContain('abc123')
    expect(source).toContain('token=secret')
    expect(result.filename).toMatch(/^cifra-completa-.*\.zip$/)
  })
  it('packs hidden attachments and retains their source markers', async () => {
    const source = ref.split('\n').map(line => '#~ ' + line).join('\n')
    const result = await exportChartBundle(source, { loadAsset: async () => ({ bytes: gp }) })
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).toContain('#~ {x_titan_score: src="solos/solo-1.gp"')
    expect(text).toBe('#~ {x_titan_score: src="solos/solo-1.gp" track=1 start=1 end=1}')
  })
  it('retains service references as provenance without fetching them', async () => {
    const loadAsset = vi.fn()
    const result = await exportChartBundle('{x_titan_audio_sung: https://open.spotify.com/track/id}\n{x_titan_youtube: abc123}', { loadAsset, onlineReferences: 'provenance' })
    expect(loadAsset).not.toHaveBeenCalled()
    const entries = unzip(result.bytes)
    expect(new TextDecoder().decode(entries.get(result.chart))).not.toContain('https://')
    expect(new TextDecoder().decode(entries.get('ORIGEM.txt'))).toContain('spotify.com')
  })
  it('rejects undeclared relative dependencies and external SVG resources', async () => {
    await expect(exportChartBundle('{include: other.cho}')).rejects.toThrow('include')
    await expect(exportChartBundle(fixture + '\n{x_titan_video: clip.mp4}', { loadAsset: async () => ({ bytes: png }) })).rejects.toThrow('x_titan_video')
    await expect(exportChartBundle(fixture + '\n{x_titan_audio_extra: extra.wav}', { loadAsset: async () => ({ bytes: png }) })).rejects.toThrow('x_titan_audio_extra')
    await expect(exportChartBundle(fixture + '\n{x_audio: old.wav}', { loadAsset: async () => ({ bytes: png }) })).rejects.toThrow('x_audio')
    await expect(exportChartBundle('{image: vector.svg}', { loadAsset: async () => ({ bytes: new TextEncoder().encode('<svg><image href="https://example.com/picture.png"/></svg>') }) })).rejects.toThrow('SVG')
    const result = await exportChartBundle('{image: vector.svg}', { loadAsset: async () => ({ bytes: new TextEncoder().encode('<svg><defs><linearGradient id="color"/></defs><rect fill="url(#color)"/></svg>') }) })
    expect(result.assetCount).toBe(1)
  })
  it('does not download a partial package on missing, empty, HTML or streaming media', async () => {
    await expect(exportChartBundle(ref)).rejects.toThrow('app')
    await expect(exportChartBundle(ref, { loadAsset: async () => { throw new Error('403') } })).rejects.toThrow('solo')
    await expect(exportChartBundle(ref, { loadAsset: async () => ({ bytes: new Uint8Array() }) })).rejects.toThrow('vazio')
    await expect(exportChartBundle(ref, { loadAsset: async () => ({ bytes: new TextEncoder().encode('<html>login</html>') }) })).rejects.toThrow('página')
    await expect(exportChartBundle('{x_titan_audio_sung: https://media.example/a.m3u8}', { loadAsset: async () => ({ bytes: new TextEncoder().encode('#EXTM3U\nhttps://media.example/part.ts') }) })).rejects.toThrow('transmissão')
  })

  it('carries every reference track in audios/, keeping group and name on each line', async () => {
    const groups: Array<[string, string[]]> = [
      ['Violão', ['Base', 'Solo', 'Dedilhado', 'Ritmo']],
      ['Teclas', ['Pad', 'Piano', 'Órgão', 'Cordas']],
      ['Voz', ['Guia', 'Coral']],
    ]
    const urls = Array.from({ length: 10 }, (_, i) => `https://media.example/faixa-${i + 1}.wav`)
    let n = 0
    const trackLines = groups.flatMap(([group, names]) =>
      names.map(name => `{x_titan_audio_track: ${group} | ${name} | ${urls[n++]}}`),
    )
    const source = [
      '{title: Faixas}',
      ...trackLines,
      '{x_titan_audio_sung: https://media.example/voz.wav}',
      '{x_titan_audio_playback: https://media.example/base.wav}',
    ].join('\n')
    const loadAsset = vi.fn(async (ref: string, _kind: string) => ({ bytes: new TextEncoder().encode(`audio-for:${ref}`) }))
    const result = await exportChartBundle(source, { loadAsset })
    expect(loadAsset.mock.calls.filter(([, kind]) => kind === 'audio')).toHaveLength(12)
    const entries = unzip(result.bytes)
    const text = new TextDecoder().decode(entries.get(result.chart))
    expect(text).not.toContain('media.example')
    const want = new Map<string, string>()
    {
      let m = 0
      for (const [group, names] of groups) for (const name of names) want.set(`${group} | ${name}`, urls[m++]!)
    }
    for (const [group, names] of groups) {
      for (const name of names) {
        const line = text.split('\n').find(line => line.includes(`${group} | ${name} |`))
        expect(line).toBeTruthy()
        expect(line).toMatch(/audios\/audio-\d+\.wav/)
        const local = line!.split('|').pop()!.replace(/\}\s*$/, '').trim()
        expect(new TextDecoder().decode(entries.get(local)!)).toBe(`audio-for:${want.get(`${group} | ${name}`)}`)
      }
    }
    expect(text).toContain('{x_titan_audio_sung: audios/')
    expect(text).toContain('{x_titan_audio_playback: audios/')
    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')))
    const trackAssets = manifest.assets.filter((a: { roles: string[] }) => a.roles.includes('track'))
    expect(trackAssets).toHaveLength(10)
    for (const asset of trackAssets) {
      expect(asset.kind).toBe('audio')
      expect(new TextDecoder().decode(entries.get(asset.path)!)).toMatch(/^audio-for:https:\/\/media\.example\/(faixa-\d+\.wav|voz\.wav|base\.wav)$/)
    }
    expect(source).toContain('media.example')
  })

  it('attaches a track file shared by two lines only once', async () => {
    const source = [
      '{x_titan_audio_track: Violão | Base | https://media.example/guia.wav}',
      '{x_titan_audio_track: Teclas | Pad | https://media.example/guia.wav}',
    ].join('\n')
    const loadAsset = vi.fn(async (_ref: string, _kind: string) => ({ bytes: audio }))
    const result = await exportChartBundle(source, { loadAsset })
    expect(loadAsset).toHaveBeenCalledTimes(1)
    const entries = unzip(result.bytes)
    const text = new TextDecoder().decode(entries.get(result.chart))
    const rewritten = text.split('\n').filter(line => line.includes('x_titan_audio_track'))
    expect(rewritten).toHaveLength(2)
    expect(rewritten[0]).toContain('Violão | Base | audios/')
    expect(rewritten[1]).toContain('Teclas | Pad | audios/')
    const first = rewritten[0]!.match(/audios\/\S+/)?.[0]
    expect(rewritten[1]).toContain(first!)
    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')))
    expect(manifest.assets.filter((a: { kind: string }) => a.kind === 'audio')).toHaveLength(1)
  })

  it('keeps a pipe inside the track query string as part of the URL', async () => {
    const url = 'https://media.example/faixa.mp3?tom=G|capo=2'
    const loadAsset = vi.fn(async (_ref: string, _kind: string) => ({ bytes: audio }))
    const result = await exportChartBundle(`{x_titan_audio_track: Violão | Base | ${url}}`, { loadAsset })
    expect(loadAsset).toHaveBeenCalledTimes(1)
    expect(loadAsset.mock.calls[0]![0]).toBe(url)
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).toContain('Violão | Base | audios/')
    expect(text).not.toContain('media.example')
  })

  it('packs a track line written without the colon, hidden or not', async () => {
    const source = [
      '{x_titan_audio_track Violão | Base | https://media.example/guia.wav}',
      '#~ {x_titan_audio_track Violão | Solo | https://media.example/solo.wav}',
    ].join('\n')
    const loadAsset = vi.fn(async (_ref: string, _kind: string) => ({ bytes: audio }))
    const result = await exportChartBundle(source, { loadAsset })
    expect(loadAsset).toHaveBeenCalledTimes(2)
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).not.toContain('media.example')
    expect(text).toContain('{x_titan_audio_track Violão | Base | audios/')
    expect(text).toMatch(/^#~ \{x_titan_audio_track Violão \| Solo \| audios\/audio-\d+\.wav\}$/m)
  })

  it('keeps the space before the closing brace of a track line', async () => {
    const result = await exportChartBundle(
      '{x_titan_audio_track: Violão | Base | https://media.example/guia.wav }',
      { loadAsset: async () => ({ bytes: audio }) },
    )
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).toBe('{x_titan_audio_track: Violão | Base | audios/audio-1.wav }')
  })

  it('keeps a compact track line compact', async () => {
    const result = await exportChartBundle(
      '{x_titan_audio_track:G|N|https://media.example/guia.wav}',
      { loadAsset: async () => ({ bytes: audio }) },
    )
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).toBe('{x_titan_audio_track:G|N|audios/audio-1.wav}')
  })

  it('packs a hidden track line and keeps it hidden', async () => {
    const result = await exportChartBundle(
      '#~ {x_titan_audio_track: Violão | Base | https://media.example/guia.wav}',
      { loadAsset: async () => ({ bytes: audio }) },
    )
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).toMatch(/^#~ \{x_titan_audio_track: Violão \| Base \| audios\/audio-1\.wav\}$/)
  })

  it('leaves a track line inside tab alone', async () => {
    const source = [
      '{start_of_tab}',
      'E|--0--|',
      '{x_titan_audio_track: Violão | Base | https://media.example/dentro.wav}',
      '{end_of_tab}',
      '{x_titan_audio_track: Violão | Solo | https://media.example/fora.wav}',
    ].join('\n')
    const loadAsset = vi.fn(async (_ref: string, _kind: string) => ({ bytes: audio }))
    const result = await exportChartBundle(source, { loadAsset })
    expect(loadAsset.mock.calls.map(([ref]) => ref)).toEqual(['https://media.example/fora.wav'])
    const text = new TextDecoder().decode(unzip(result.bytes).get(result.chart))
    expect(text).toContain('{x_titan_audio_track: Violão | Base | https://media.example/dentro.wav}')
    expect(text).toContain('Violão | Solo | audios/')
  })

  it('treats an online-service track URL like other online audio', async () => {
    const source = '{x_titan_audio_track: Violão | Base | https://open.spotify.com/track/id}'
    const loadAsset = vi.fn()
    await expect(exportChartBundle(source, { loadAsset })).rejects.toThrow('serviço online')
    expect(loadAsset).not.toHaveBeenCalled()
    const result = await exportChartBundle(source, { loadAsset, onlineReferences: 'provenance' })
    expect(loadAsset).not.toHaveBeenCalled()
    const entries = unzip(result.bytes)
    expect(new TextDecoder().decode(entries.get(result.chart))).toContain('# Referência online registrada apenas em ORIGEM.txt.')
    expect(new TextDecoder().decode(entries.get('ORIGEM.txt'))).toContain('track: https://open.spotify.com/track/id')
  })

  it('materializes the default audio cover for a chart with only reference tracks', async () => {
    const result = await exportChartBundle('{x_titan_audio_track: Violão | Base | https://media.example/guia.wav}', {
      loadAsset: async () => ({ bytes: audio }),
      extras: [{ role: 'audio-cover', data: { bytes: png }, width: 512, height: 512 }],
    })
    const entries = unzip(result.bytes)
    const text = new TextDecoder().decode(entries.get(result.chart))
    expect(text).toContain('{x_titan_audio_art: imagens/imagem-')
    expect(text).toContain('Violão | Base | audios/')
    const manifest = JSON.parse(new TextDecoder().decode(entries.get('manifest.json')))
    expect(manifest.assets.some((a: { roles: string[] }) => a.roles.includes('audio-cover'))).toBe(true)
  })
})
