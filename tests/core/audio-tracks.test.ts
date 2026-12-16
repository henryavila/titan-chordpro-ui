import { describe, expect, it } from 'vitest'
import {
  AUDIO_TRACK_GROUPS_MAX,
  AUDIO_TRACKS_PER_GROUP_MAX,
  audioTrackIssuesOf,
  audioTrackKey,
  audioTrackLabel,
  audioTrackListOf,
  chartDocument,
  pickAudioTrack,
  setAudioTracks,
  setRehearsalAudio,
  type AudioTrack,
} from '../../src/core/index'

const URL_A = 'https://cdn.example/a.m4a'
const URL_B = 'https://cdn.example/b.m4a'
const URL_C = 'https://cdn.example/c.m4a'

function track(group: string, name: string, url: string): AudioTrack {
  return { group, name, url }
}

function linesOf(source: string): string[] {
  return source.split('\n')
}

describe('audioTrackListOf', () => {
  it('keeps the order of the groups and of the tracks inside a group', () => {
    const cho = [
      '{title:Nasce}',
      '{x_titan_audio_sung:https://cdn.example/voz.m4a}',
      '{x_titan_audio_track: Referência | Cantado | https://cdn.example/cantado.m4a}',
      '{x_titan_audio_track: Com guia | Piano | https://cdn.example/piano-guia.m4a}',
      '{x_titan_audio_track: Só instrumento | Piano | https://cdn.example/piano.m4a}',
      '[G]x///',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([
      track('Referência', 'Cantado', 'https://cdn.example/cantado.m4a'),
      track('Com guia', 'Piano', 'https://cdn.example/piano-guia.m4a'),
      track('Só instrumento', 'Piano', 'https://cdn.example/piano.m4a'),
    ])
  })

  it('splits on the first two pipes only, so a URL may contain a pipe', () => {
    const cho = '{title:X}\n{x_titan_audio_track: G | N | https://cdn.example/a|b.m4a}'
    expect(audioTrackListOf(cho)).toEqual([track('G', 'N', 'https://cdn.example/a|b.m4a')])
  })

  it('trims every field', () => {
    const cho = '{x_titan_audio_track:   G   |   N   |   https://cdn.example/a.m4a   }'
    expect(audioTrackListOf(cho)).toEqual([track('G', 'N', URL_A)])
  })

  it('accepts the key in any case', () => {
    const cho = '{X_TITAN_AUDIO_TRACK: G | N | https://cdn.example/a.m4a}'
    expect(audioTrackListOf(cho)).toEqual([track('G', 'N', URL_A)])
  })
})

describe('audioTrackIssuesOf', () => {
  it('reports one issue per ignored line with its 1-based line number', () => {
    const cho = [
      '{title:Teste}',
      '{x_titan_audio_track: A | Só | https://cdn.example/a.m4a}',
      '{x_titan_audio_track: A | SemURL | https://youtu.be/x}',
      '{x_titan_audio_track: SóGrupo}',
      '{x_titan_audio_track: A | Só | https://cdn.example/outra.m4a}',
      '{x_titan_audio_track: | Vazio | https://cdn.example/b.m4a}',
      '{x_titan_audio_track: A | | https://cdn.example/c.m4a}',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([track('A', 'Só', URL_A)])
    expect(audioTrackIssuesOf(cho)).toEqual([
      { line: 3, reason: 'unplayable' },
      { line: 4, reason: 'malformed' },
      { line: 5, reason: 'duplicate' },
      { line: 6, reason: 'malformed' },
      { line: 7, reason: 'malformed' },
    ])
  })

  it('ignores the 5th group', () => {
    const cho = ['{title:Limite}']
    for (let g = 1; g <= AUDIO_TRACK_GROUPS_MAX + 1; g++) {
      cho.push(`{x_titan_audio_track: G${g} | N | https://cdn.example/g${g}.m4a}`)
    }
    const source = cho.join('\n')

    expect(audioTrackListOf(source)).toHaveLength(AUDIO_TRACK_GROUPS_MAX)
    expect(audioTrackIssuesOf(source)).toEqual([
      { line: AUDIO_TRACK_GROUPS_MAX + 2, reason: 'over_limit' },
    ])
  })

  it('reports malformed when the group or the name contains a closing brace', () => {
    const cho = [
      '{title:Chaves}',
      `{x_titan_audio_track: G} | N | ${URL_A}}`,
      `{x_titan_audio_track: G | N} | ${URL_B}}`,
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([])
    expect(audioTrackIssuesOf(cho)).toEqual([
      { line: 2, reason: 'malformed' },
      { line: 3, reason: 'malformed' },
    ])
  })

  it('ignores the 13th track of a group', () => {
    const cho = ['{title:Limite}']
    for (let i = 1; i <= AUDIO_TRACKS_PER_GROUP_MAX + 1; i++) {
      cho.push(`{x_titan_audio_track: G | N${i} | https://cdn.example/n${i}.m4a}`)
    }
    const source = cho.join('\n')

    expect(audioTrackListOf(source)).toHaveLength(AUDIO_TRACKS_PER_GROUP_MAX)
    expect(audioTrackIssuesOf(source)).toEqual([
      { line: AUDIO_TRACKS_PER_GROUP_MAX + 2, reason: 'over_limit' },
    ])
  })
})

describe('legacy audio tracks', () => {
  it('falls back to sung and playback in that order when no track line is valid', () => {
    const cho = [
      '{title:X}',
      '{x_titan_audio_sung:https://cdn.example/voz.m4a}',
      '{x_titan_audio_playback:https://cdn.example/pb.m4a}',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([
      track('', 'Cantado', 'https://cdn.example/voz.m4a'),
      track('', 'Playback', 'https://cdn.example/pb.m4a'),
    ])
  })

  it('returns only the legacy track that exists', () => {
    const cho = '{x_titan_audio_playback:https://cdn.example/pb.m4a}'
    expect(audioTrackListOf(cho)).toEqual([track('', 'Playback', 'https://cdn.example/pb.m4a')])
    expect(audioTrackListOf('{title:X}')).toEqual([])
  })

  it('ignores the legacy lines when at least one track line is valid', () => {
    const cho = [
      '{x_titan_audio_sung:https://cdn.example/voz.m4a}',
      '{x_titan_audio_playback:https://cdn.example/pb.m4a}',
      '{x_titan_audio_track: G | N | https://cdn.example/a.m4a}',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([track('G', 'N', URL_A)])
  })
})

describe('notation', () => {
  it('ignores a track line inside start_of_tab/end_of_tab', () => {
    const cho = [
      '{title:X}',
      '{start_of_tab}',
      '{x_titan_audio_track: G | N | https://cdn.example/a.m4a}',
      '{end_of_tab}',
      '[G]letra',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([])
    expect(audioTrackIssuesOf(cho)).toEqual([])
  })

  it('ignores a track line inside x_titan_start_of_score/x_titan_end_of_score', () => {
    const cho = [
      '{title:X}',
      '{x_titan_start_of_score: time=4/4}',
      `{x_titan_audio_track: G | N | ${URL_A}}`,
      '| g4:q |',
      '{x_titan_end_of_score}',
      '[G]letra',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([])
    expect(audioTrackIssuesOf(cho)).toEqual([])
  })

  it('keeps a track line outside the block and ignores the one inside', () => {
    const cho = [
      '{x_titan_audio_track: Fora | N | https://cdn.example/fora.m4a}',
      '{start_of_tab}',
      '{x_titan_audio_track: Dentro | N | https://cdn.example/dentro.m4a}',
      '{end_of_tab}',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([track('Fora', 'N', 'https://cdn.example/fora.m4a')])
  })
})

describe('chart envelope', () => {
  const TWO_CHARTS = [
    '{start_of_x_chart: a}',
    '{title:Uma}',
    '{x_titan_audio_track: A | Cantado | https://cdn.example/a.m4a}',
    '[A]corpo a',
    '{end_of_x_chart}',
    '',
    '{start_of_x_chart: b}',
    '{title:Uma}',
    '{x_titan_audio_track: B | Piano | https://cdn.example/b.m4a}',
    '[B]corpo b',
    '{end_of_x_chart}',
    '',
  ].join('\n')

  it('reads each chart through chartDocument', () => {
    expect(audioTrackListOf(chartDocument(TWO_CHARTS, 'a'))).toEqual([
      track('A', 'Cantado', URL_A),
    ])
    expect(audioTrackListOf(chartDocument(TWO_CHARTS, 'b'))).toEqual([
      track('B', 'Piano', URL_B),
    ])
  })

  it('writes only the target chart and leaves the sibling untouched', () => {
    const sibling = chartDocument(TWO_CHARTS, 'a')
    const next = setAudioTracks(
      TWO_CHARTS,
      [track('B', 'Piano novo', URL_C)],
      { chartId: 'b' },
    )

    expect(chartDocument(next, 'a')).toBe(sibling)
    expect(audioTrackListOf(chartDocument(next, 'b'))).toEqual([
      track('B', 'Piano novo', URL_C),
    ])
  })
})

describe('setAudioTracks', () => {
  const CHO = [
    '{title:Nasce}',
    '{key:G}',
    '{x_titan_audio_sung:https://cdn.example/voz.m4a}',
    '[G]letra',
  ].join('\n')
  const TRACKS = [
    track('Referência', 'Cantado', 'https://cdn.example/cantado.m4a'),
    track('Com guia', 'Piano', 'https://cdn.example/piano-guia.m4a'),
    track('Só instrumento', 'Piano', 'https://cdn.example/piano.m4a'),
  ]

  it('round-trips: write then read gives the same list', () => {
    const next = setAudioTracks(CHO, TRACKS)
    expect(audioTrackListOf(next)).toEqual(TRACKS)
  })

  it('does not touch the legacy audio lines', () => {
    const next = setAudioTracks(CHO, TRACKS)
    expect(next).toContain('{x_titan_audio_sung:https://cdn.example/voz.m4a}')
  })

  it('replaces the old lines in place', () => {
    const cho = [
      '{title:X}',
      '[G]linha 1',
      `{x_titan_audio_track: V | Velho | ${URL_A}}`,
      '[G]linha 2',
      '',
    ].join('\n')
    const next = setAudioTracks(cho, [track('N', 'Novo', URL_B)])

    expect(next).toBe(
      [
        '{title:X}',
        '[G]linha 1',
        `{x_titan_audio_track: N | Novo | ${URL_B}}`,
        '[G]linha 2',
        '',
      ].join('\n'),
    )
  })

  it('clears every track line with null, writing nothing', () => {
    const cho = [
      '{title:X}',
      '[G]linha 1',
      `{x_titan_audio_track: V | Velho | ${URL_A}}`,
      '[G]linha 2',
      '',
    ].join('\n')
    const next = setAudioTracks(cho, null)

    expect(next).toBe(['{title:X}', '[G]linha 1', '[G]linha 2', ''].join('\n'))
    expect(next).not.toContain('x_titan_audio_track')
  })

  it('clears with an empty list too', () => {
    const cho = `{title:X}\n{x_titan_audio_track: V | Velho | ${URL_A}}\n[G]linha`
    expect(setAudioTracks(cho, [])).toBe('{title:X}\n[G]linha')
  })

  it('inserts after the leading directive header', () => {
    const next = setAudioTracks(CHO, [track('G', 'N', URL_A)])
    expect(linesOf(next).slice(0, 4)).toEqual([
      '{title:Nasce}',
      '{key:G}',
      '{x_titan_audio_sung:https://cdn.example/voz.m4a}',
      '{x_titan_audio_track: G | N | https://cdn.example/a.m4a}',
    ])
    expect(next).toContain('[G]letra')
  })

  it('inserts at the very top when the text does not start with a directive', () => {
    const cho = '[G]letra\n[C]mais'
    expect(setAudioTracks(cho, [track('G', 'N', URL_A)])).toBe(
      `{x_titan_audio_track: G | N | ${URL_A}}\n[G]letra\n[C]mais`,
    )
  })

  it('keeps a line inside tab as notation', () => {
    const cho = [
      '{title:X}',
      '{start_of_tab}',
      `{x_titan_audio_track: Dentro | N | ${URL_A}}`,
      '{end_of_tab}',
    ].join('\n')
    const next = setAudioTracks(cho, [track('Fora', 'N', URL_B)])

    expect(linesOf(next).filter((l) => l.includes('x_titan_audio_track'))).toEqual([
      `{x_titan_audio_track: Fora | N | ${URL_B}}`,
      `{x_titan_audio_track: Dentro | N | ${URL_A}}`,
    ])
  })

  it('keeps a line inside an x_titan score as notation, before the opener', () => {
    const cho = [
      '{title:X}',
      '{x_titan_start_of_score: time=4/4}',
      `{x_titan_audio_track: Dentro | N | ${URL_A}}`,
      '| g4:q |',
      '{x_titan_end_of_score}',
    ].join('\n')
    const next = setAudioTracks(cho, [track('Fora', 'N', URL_B)])

    expect(linesOf(next)).toEqual([
      '{title:X}',
      `{x_titan_audio_track: Fora | N | ${URL_B}}`,
      '{x_titan_start_of_score: time=4/4}',
      `{x_titan_audio_track: Dentro | N | ${URL_A}}`,
      '| g4:q |',
      '{x_titan_end_of_score}',
    ])
  })

  it('throws, naming the bad track, for each invalid value', () => {
    const ok = track('G', 'N', URL_A)
    expect(() => setAudioTracks(CHO, [track('', 'N', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', '', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G|X', 'N', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', 'N|X', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G}', 'N', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', 'N}', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', 'N\nX', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('\nG', 'N', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G\n', 'N', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', '\nN', URL_A)])).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', 'N\n', URL_A)])).toThrow(/audio_track/)
    expect(() =>
      setAudioTracks(CHO, [track('G', 'N', 'https://cdn.example/a\nb.m4a')]),
    ).toThrow(/audio_track/)
    expect(() =>
      setAudioTracks(CHO, [track('G', 'N', 'https://cdn.example/a.m4a\n')]),
    ).toThrow(/audio_track/)
    expect(() => setAudioTracks(CHO, [track('G', 'N', 'https://youtu.be/x')])).toThrow(
      /audio_track/,
    )
    expect(() => setAudioTracks(CHO, [ok, ok])).toThrow(/audio_track/)
    const groups: AudioTrack[] = []
    for (let g = 1; g <= AUDIO_TRACK_GROUPS_MAX + 1; g++) {
      groups.push(track(`G${g}`, 'N', URL_A))
    }
    expect(() => setAudioTracks(CHO, groups)).toThrow(/audio_track/)
    const many: AudioTrack[] = []
    for (let i = 1; i <= AUDIO_TRACKS_PER_GROUP_MAX + 1; i++) {
      many.push(track('G', `N${i}`, URL_A))
    }
    expect(() => setAudioTracks(CHO, many)).toThrow(/audio_track/)
  })

  it('keeps the track lines and their order after setRehearsalAudio writes the art', () => {
    const withTracks = setAudioTracks(CHO, TRACKS)
    const withArt = setRehearsalAudio(withTracks, {
      art: { url: 'https://cdn.example/capa.jpg', width: 512, height: 512 },
    })

    expect(audioTrackListOf(withArt)).toEqual(TRACKS)
    expect(linesOf(withArt).filter((l) => l.includes('x_titan_audio_track'))).toEqual(
      TRACKS.map((t) => `{x_titan_audio_track: ${t.group} | ${t.name} | ${t.url}}`),
    )
  })
})

describe('track name boundary', () => {
  it('ignores a near-miss name even with a stray brace', () => {
    const cho = [
      '{title:X}',
      '{x_titan_audio_trackX: a | b | https://x/y.m4a}}',
      '{x_titan_audio_track_foo: a | b | https://x/y.m4a}}',
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([])
    expect(audioTrackIssuesOf(cho)).toEqual([])
  })

  it('does not remove a near-miss line when rewriting', () => {
    const cho = [
      '{title:X}',
      '{x_titan_audio_trackX: a | b | https://x/y.m4a}}',
      '[G]letra',
    ].join('\n')
    const next = setAudioTracks(cho, [track('G', 'N', URL_A)])

    expect(next).toContain('x_titan_audio_trackX')
    expect(audioTrackListOf(next)).toEqual([track('G', 'N', URL_A)])
  })

  it('does not let a score marker inside TAB hide a later track', () => {
    const cho = [
      '{title:X}',
      '{start_of_tab}',
      'E|--0--|',
      '{x_titan_start_of_score}',
      '{end_of_tab}',
      `{x_titan_audio_track: G | N | ${URL_A}}`,
    ].join('\n')

    expect(audioTrackListOf(cho)).toEqual([track('G', 'N', URL_A)])
    expect(audioTrackIssuesOf(cho)).toEqual([])
  })
})

describe('audioTrackKey', () => {
  it('uses group and name, never the URL', () => {
    expect(audioTrackKey({ group: 'G', name: 'N' })).toBe(
      audioTrackKey({ group: 'G', name: 'N' }),
    )
    expect(audioTrackKey({ group: 'G', name: 'N' })).not.toBe(
      audioTrackKey({ group: 'G', name: 'Outro' }),
    )
    expect(audioTrackKey({ group: 'G', name: 'N' })).not.toBe(
      audioTrackKey({ group: 'Outro', name: 'N' }),
    )
  })

  it('does not collide when a separator appears in a field', () => {
    expect(audioTrackKey({ group: 'a|b', name: 'c' })).not.toBe(
      audioTrackKey({ group: 'a', name: 'b|c' }),
    )
  })
})

describe('audioTrackLabel', () => {
  const all = [
    track('Referência', 'Cantado', URL_A),
    track('Com guia', 'Piano', URL_B),
    track('Só instrumento', 'Piano', URL_C),
  ]

  it('hides the group when the name is unique', () => {
    expect(audioTrackLabel(all[0]!, all)).toEqual({ name: 'Cantado', group: null })
  })

  it('shows the group when another group repeats the name', () => {
    expect(audioTrackLabel(all[1]!, all)).toEqual({ name: 'Piano', group: 'Com guia' })
    expect(audioTrackLabel(all[2]!, all)).toEqual({ name: 'Piano', group: 'Só instrumento' })
  })
})

describe('pickAudioTrack', () => {
  const tracks = [
    track('A', 'Um', URL_A),
    track('A', 'Dois', URL_B),
    track('B', 'Um', URL_C),
  ]

  it('returns null for an empty list', () => {
    expect(pickAudioTrack([])).toBeNull()
    expect(pickAudioTrack([], { offline: true })).toBeNull()
  })

  it('online: returns the chosen track when it exists', () => {
    expect(pickAudioTrack(tracks, { chosen: { group: 'A', name: 'Dois' } })).toEqual(tracks[1])
  })

  it('online: falls back to the first track', () => {
    expect(pickAudioTrack(tracks, { chosen: { group: 'Z', name: 'Nada' } })).toEqual(tracks[0])
    expect(pickAudioTrack(tracks)).toEqual(tracks[0])
  })

  it('does not take a same-name track in another group as chosen', () => {
    expect(pickAudioTrack(tracks, { chosen: { group: 'B', name: 'Dois' } })).toEqual(tracks[0])
  })

  it('offline: chosen not playable falls back to the pinned track', () => {
    const playable = (t: AudioTrack): boolean => t.group === 'B'
    expect(
      pickAudioTrack(tracks, {
        offline: true,
        chosen: { group: 'A', name: 'Dois' },
        pinned: { group: 'B', name: 'Um' },
        playable,
      }),
    ).toEqual(tracks[2])
  })

  it('offline: with neither chosen nor pinned playable, takes the first playable', () => {
    const playable = (t: AudioTrack): boolean => t.group === 'B'
    expect(pickAudioTrack(tracks, { offline: true, playable })).toEqual(tracks[2])
  })

  it('offline: chosen playable wins over pinned', () => {
    expect(
      pickAudioTrack(tracks, {
        offline: true,
        chosen: { group: 'A', name: 'Um' },
        pinned: { group: 'B', name: 'Um' },
        playable: () => true,
      }),
    ).toEqual(tracks[0])
  })

  it('offline: returns null when nothing is playable', () => {
    expect(pickAudioTrack(tracks, { offline: true, playable: () => false })).toBeNull()
  })
})
