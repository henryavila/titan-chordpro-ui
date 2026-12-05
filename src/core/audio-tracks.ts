/**
 * Reference audio tracks carried by one chart, grouped for the player.
 * `{x_titan_audio_track: Group | Name | URL}` — one line per track.
 *
 * `readMeta` holds one value per key, so the list cannot live there. This file
 * owns the list; the legacy `{x_titan_audio_sung:}` / `{x_titan_audio_playback:}`
 * pair stays readable through `audio-url.ts`.
 */

import { audioTracksOf, playableAudioUrl } from './audio-url'
import {
  chartDocument,
  hasChartEnvelope,
  notationMask,
  replaceChart,
  resolveChartId,
} from './charts'
import { DIR } from './define'
import { notationEdge } from './notation-region'

export type AudioTrack = { group: string; name: string; url: string }

export type AudioTrackIssueReason = 'malformed' | 'unplayable' | 'duplicate' | 'over_limit'
export type AudioTrackIssue = { line: number; reason: AudioTrackIssueReason }

export const AUDIO_TRACK_GROUPS_MAX = 4
export const AUDIO_TRACKS_PER_GROUP_MAX = 12

const TRACK_KEY = 'x_titan_audio_track'
/** A track line whose body carries a stray `}` still needs a malformed diagnosis. */
const TRACK_LINE = /^\s*\{\s*x_titan_audio_track(?![A-Za-z0-9_])\s*:?\s*(.*)\}\s*$/i

type TrackFields = { group: string; name: string; url: string | null }

/** First two pipes split group, name, and the rest (a URL may contain `|`). */
function fieldsOf(body: string): TrackFields | null {
  const first = body.indexOf('|')
  if (first < 0) return null
  const second = body.indexOf('|', first + 1)
  if (second < 0) return null
  const group = body.slice(0, first).trim()
  const name = body.slice(first + 1, second).trim()
  const rawUrl = body.slice(second + 1).trim()
  if (!group || !name) return null
  if (group.includes('}') || name.includes('}')) return null
  return { group, name, url: playableAudioUrl(rawUrl) }
}

type TrackLine = { line: number; fields: TrackFields | null }

/** Normal lines use `DIR`; a body with `}` falls back to the looser line match. */
function trackBodyOf(line: string): string | null {
  if (!/^\s*\{\s*x_titan_audio_track(?![A-Za-z0-9_])/i.test(line)) return null
  const d = line.match(DIR)
  if (d) return (d[1] ?? '').toLowerCase() === TRACK_KEY ? (d[2] ?? '') : null
  const loose = line.match(TRACK_LINE)
  return loose ? (loose[1] ?? '') : null
}

/** `notationMask` plus the `x_titan_start_of_score` pair, which `charts.ts` leaves out. */
function trackNotationMask(lines: readonly string[]): boolean[] {
  const mask = notationMask(lines)
  let score = false
  for (let i = 0; i < lines.length; i++) {
    const name = ((lines[i] ?? '').match(DIR)?.[1] ?? '').toLowerCase()
    if (score) {
      mask[i] = true
      if (notationEdge(name) === 'score-close') score = false
      continue
    }
    // A score marker inside another notation block (e.g. TAB) is notation
    // itself: it must not open the score state past the end of that block.
    if (notationEdge(name) === 'score-open' && !mask[i]) score = true
  }
  return mask
}

/** Every `x_titan_audio_track` line outside tab/score, in file order. */
function trackLinesOf(source: string): TrackLine[] {
  const lines = String(source ?? '').split('\n')
  const inside = trackNotationMask(lines)
  const out: TrackLine[] = []
  for (let i = 0; i < lines.length; i++) {
    if (inside[i]) continue
    const body = trackBodyOf(lines[i] ?? '')
    if (body === null) continue
    out.push({ line: i + 1, fields: fieldsOf(body) })
  }
  return out
}

type Collection = { tracks: AudioTrack[]; issues: AudioTrackIssue[] }

function collect(source: string): Collection {
  const tracks: AudioTrack[] = []
  const issues: AudioTrackIssue[] = []
  const groups: string[] = []
  const perGroup = new Map<string, number>()
  const seen = new Set<string>()

  for (const entry of trackLinesOf(source)) {
    const fields = entry.fields
    if (!fields) {
      issues.push({ line: entry.line, reason: 'malformed' })
      continue
    }
    if (!fields.url) {
      issues.push({ line: entry.line, reason: 'unplayable' })
      continue
    }
    const track: AudioTrack = { group: fields.group, name: fields.name, url: fields.url }
    const key = audioTrackKey(track)
    if (seen.has(key)) {
      issues.push({ line: entry.line, reason: 'duplicate' })
      continue
    }
    if (!perGroup.has(track.group) && groups.length >= AUDIO_TRACK_GROUPS_MAX) {
      issues.push({ line: entry.line, reason: 'over_limit' })
      continue
    }
    if ((perGroup.get(track.group) ?? 0) >= AUDIO_TRACKS_PER_GROUP_MAX) {
      issues.push({ line: entry.line, reason: 'over_limit' })
      continue
    }
    if (!perGroup.has(track.group)) {
      groups.push(track.group)
      perGroup.set(track.group, 0)
    }
    perGroup.set(track.group, (perGroup.get(track.group) ?? 0) + 1)
    seen.add(key)
    tracks.push(track)
  }
  return { tracks, issues }
}

/**
 * Tracks in file order, grouped by their first appearance. When no line is
 * valid, the legacy sung/playback pair stands in; when one line is valid, the
 * legacy lines are ignored.
 */
export function audioTrackListOf(source: string): AudioTrack[] {
  const { tracks } = collect(source)
  if (tracks.length) return tracks
  const legacy = audioTracksOf(source)
  const out: AudioTrack[] = []
  if (legacy.sung) out.push({ group: '', name: 'Cantado', url: legacy.sung })
  if (legacy.playback) out.push({ group: '', name: 'Playback', url: legacy.playback })
  return out
}

/** One issue per ignored line, with its 1-based line number. */
export function audioTrackIssuesOf(source: string): AudioTrackIssue[] {
  return collect(source).issues
}

/** Identity for storage: group and name, never the URL. Unambiguous encoding. */
export function audioTrackKey(t: { group: string; name: string }): string {
  return JSON.stringify([t.group, t.name])
}

/**
 * Name for the player. The group is shown only when another group repeats
 * this name, so the label stays unambiguous.
 */
export function audioTrackLabel(
  t: AudioTrack,
  all: AudioTrack[],
): { name: string; group: string | null } {
  const repeated = all.some((o) => o.name === t.name && o.group !== t.group)
  return { name: t.name, group: repeated ? t.group : null }
}

export type PickAudioTrackOpts = {
  chosen?: { group: string; name: string } | null
  pinned?: { group: string; name: string } | null
  offline?: boolean
  playable?: (t: AudioTrack) => boolean
}

function findTrack(
  tracks: AudioTrack[],
  ref: { group: string; name: string } | null | undefined,
): AudioTrack | null {
  if (!ref) return null
  return tracks.find((t) => t.group === ref.group && t.name === ref.name) ?? null
}

/**
 * Online: the chosen track, else the first. `pinned` and `playable` do not
 * apply. Offline: chosen, pinned, the first playable, then `null`.
 */
export function pickAudioTrack(
  tracks: AudioTrack[],
  opts?: PickAudioTrackOpts,
): AudioTrack | null {
  if (!tracks.length) return null
  if (!opts?.offline) return findTrack(tracks, opts?.chosen) ?? tracks[0] ?? null
  const playable = opts.playable ?? (() => true)
  const chosen = findTrack(tracks, opts.chosen)
  if (chosen && playable(chosen)) return chosen
  const pinned = findTrack(tracks, opts.pinned)
  if (pinned && playable(pinned)) return pinned
  return tracks.find((t) => playable(t)) ?? null
}

function trackText(t: AudioTrack): string {
  return `${t.group} | ${t.name} | ${t.url}`
}

function badTrack(t: AudioTrack): string {
  return `x_titan_audio_track: ${trackText(t)}`
}

/**
 * Validates the whole list before rewriting. Group and name cannot carry the
 * line separators; the URL must be a direct playable audio URL.
 */
function normalizeTracks(tracks: readonly AudioTrack[]): AudioTrack[] {
  const out: AudioTrack[] = []
  const groups: string[] = []
  const perGroup = new Map<string, number>()
  const seen = new Set<string>()

  for (const raw of tracks) {
    const group = String(raw?.group ?? '')
    const name = String(raw?.name ?? '')
    const rawUrl = String(raw?.url ?? '')
    const row: AudioTrack = { group: group.trim(), name: name.trim(), url: rawUrl.trim() }
    if (
      !row.group ||
      !row.name ||
      /[|}\n\r]/.test(group) ||
      /[|}\n\r]/.test(name)
    ) {
      throw new Error(`${badTrack(row)}: group and name are required and cannot contain |, } or a newline`)
    }
    if (/[\n\r]/.test(rawUrl)) {
      throw new Error(`${badTrack(row)}: URL is not a playable audio URL`)
    }
    const url = playableAudioUrl(rawUrl)
    if (!url) throw new Error(`${badTrack(row)}: URL is not a playable audio URL`)
    row.url = url
    const key = audioTrackKey(row)
    if (seen.has(key)) throw new Error(`${badTrack(row)}: duplicate group and name`)
    if (!perGroup.has(row.group) && groups.length >= AUDIO_TRACK_GROUPS_MAX) {
      throw new Error(`${badTrack(row)}: more than ${AUDIO_TRACK_GROUPS_MAX} groups`)
    }
    if ((perGroup.get(row.group) ?? 0) >= AUDIO_TRACKS_PER_GROUP_MAX) {
      throw new Error(`${badTrack(row)}: more than ${AUDIO_TRACKS_PER_GROUP_MAX} tracks in a group`)
    }
    if (!perGroup.has(row.group)) {
      groups.push(row.group)
      perGroup.set(row.group, 0)
    }
    perGroup.set(row.group, (perGroup.get(row.group) ?? 0) + 1)
    seen.add(key)
    out.push(row)
  }
  return out
}

function trackDirective(t: AudioTrack): string {
  return `{${TRACK_KEY}: ${trackText(t)}}`
}

/** `true` for a notation opener: a header run must not swallow it. */
function opensNotation(name: string): boolean {
  return (
    name === 'sot' ||
    name === 'start_of_tab' ||
    name === 'sos' ||
    name === 'start_of_score' ||
    name === 'x_titan_start_of_score'
  )
}

/** After the leading directive header, or the very top when there is none. */
function headerInsertAt(lines: readonly string[]): number {
  if (!lines.length) return 0
  if (!DIR.test(lines[0] ?? '')) return 0
  let last = -1
  for (let i = 0; i < lines.length; i++) {
    const d = (lines[i] ?? '').match(DIR)
    if (!d) break
    if (opensNotation((d[1] ?? '').toLowerCase())) break
    last = i
  }
  return last + 1
}

function hasTrackDirective(line: string, inNotation: boolean): boolean {
  return !inNotation && trackBodyOf(line) !== null
}

function writeTracksToDocument(source: string, tracks: AudioTrack[]): string {
  const lines = String(source ?? '').split('\n')
  const inside = trackNotationMask(lines)
  const kept: string[] = []
  let insertAt = -1
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (hasTrackDirective(line, inside[i] ?? false)) {
      if (insertAt < 0) insertAt = kept.length
      continue
    }
    kept.push(line)
  }
  if (insertAt < 0) insertAt = headerInsertAt(kept)
  const added = tracks.map(trackDirective)
  kept.splice(insertAt, 0, ...added)
  return kept.join('\n')
}

/**
 * Rewrites the list outside tab/score. With a chart envelope only the
 * resolved chart changes; siblings stay put. Legacy audio and art are never
 * touched. `null` or `[]` removes the lines and writes nothing.
 */
export function setAudioTracks(
  source: string,
  tracks: AudioTrack[] | null,
  opts?: { chartId?: string },
): string {
  const next = normalizeTracks(tracks ?? [])
  if (hasChartEnvelope(source)) {
    const id = resolveChartId(source, opts?.chartId)
    const document = chartDocument(source, id)
    const written = writeTracksToDocument(document, next)
    if (written === document) return source
    return replaceChart(source, id, written)
  }
  return writeTracksToDocument(source, next)
}
