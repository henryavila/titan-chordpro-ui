import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const distVue = join(root, 'dist', 'vue')

const PLAYER_VALUES = ['computePlaybackRange', 'createScorePlayer', 'scorePlayerAvailable']
const PLAYER_TYPES = [
  'ExcerptPlaybackRange',
  'MasterBarTick',
  'ScorePlayer',
  'ScorePlayerOptions',
  'ScorePlayerPosition',
  'ScorePlayerState',
]

function readDist(rel: string): string {
  const file = join(distVue, rel)
  if (!existsSync(file)) throw new Error(`run pnpm build first: missing ${file}`)
  return readFileSync(file, 'utf8')
}

/** Names a bundle exposes at runtime: `export { a as b, c }` → { b, c }. */
function runtimeExports(js: string): Set<string> {
  const names = new Set<string>()
  for (const match of js.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of (match[1] ?? '').split(',')) {
      const pieces = part.split(' as ').map((s) => s.trim()).filter(Boolean)
      const exposed = pieces[pieces.length - 1]
      if (exposed) names.add(exposed)
    }
  }
  return names
}

/** Names a declaration file publishes (values and types, one level deep). */
function declaredNames(dts: string): Set<string> {
  const names = new Set<string>()
  for (const match of dts.matchAll(/export\s+(?:declare\s+)?(?:function|const|let|var|class|enum)\s+([\w$]+)/g)) {
    const name = match[1]
    if (name) names.add(name)
  }
  for (const match of dts.matchAll(/export\s+(?:type\s+|interface\s+)([\w$]+)/g)) {
    const name = match[1]
    if (name) names.add(name)
  }
  for (const match of dts.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const part of (match[1] ?? '').split(',')) {
      const cleaned = part.trim().replace(/^type\s+/, '')
      if (!cleaned) continue
      const pieces = cleaned.split(' as ').map((s) => s.trim()).filter(Boolean)
      const exposed = pieces[pieces.length - 1]
      if (exposed) names.add(exposed)
    }
  }
  if (/export\s+default\b/.test(dts)) names.add('default')
  return names
}

/** All names `index.d.ts` publishes, following one level of `./x` re-exports. */
function publishedNames(): Set<string> {
  const index = readDist('index.d.ts')
  const localOnly = index
    .replace(/export\s+(?:type\s+)?\{[^}]*\}\s*from\s*['"][^'"]+['"]/g, '')
    .replace(/export\s+(?:type\s+)?\*\s*(?:as\s+[\w$]+\s+)?from\s*['"][^'"]+['"]/g, '')
  const names = declaredNames(localOnly)
  for (const match of index.matchAll(
    /export\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g,
  )) {
    const ref = match[2]
    if (!ref || !ref.startsWith('./')) continue
    const file = join(distVue, `${ref}.d.ts`)
    if (!existsSync(file)) continue
    const target = declaredNames(readFileSync(file, 'utf8'))
    for (const part of (match[1] ?? '').split(',')) {
      const cleaned = part.trim().replace(/^type\s+/, '')
      if (!cleaned) continue
      const pieces = cleaned.split(' as ').map((s) => s.trim()).filter(Boolean)
      const original = pieces[0]
      const exposed = pieces[pieces.length - 1]
      if (!original || !exposed) continue
      // Only count the re-export when the target file actually declares it,
      // so a missing (or stale) generated declaration fails instead of
      // staying green on the `export … from` names alone.
      if (target.has(original)) names.add(exposed)
    }
  }
  for (const match of index.matchAll(/export\s+(?:type\s+)?\*\s*from\s*['"](\.\/[^'"]+)['"]/g)) {
    const ref = match[1]
    if (!ref) continue
    const file = join(distVue, `${ref}.d.ts`)
    if (!existsSync(file)) continue
    for (const name of declaredNames(readFileSync(file, 'utf8'))) names.add(name)
  }
  return names
}

describe('vue published types', () => {
  it('declares every runtime export of dist/vue/index.js', () => {
    const runtime = runtimeExports(readDist('index.js'))
    expect(runtime.size).toBeGreaterThan(0)
    const published = publishedNames()
    const missing = [...runtime].filter((name) => !published.has(name))
    expect(missing).toEqual([])
  })

  it('publishes the score player values and types without hand duplication', () => {
    const playerDecls = declaredNames(readDist('score-player.d.ts'))
    for (const name of [...PLAYER_VALUES, ...PLAYER_TYPES]) {
      expect(playerDecls.has(name), `score-player.d.ts should declare ${name}`).toBe(true)
    }
    const index = readDist('index.d.ts')
    expect(index).toContain("from './score-player'")
    const published = publishedNames()
    for (const name of [...PLAYER_VALUES, ...PLAYER_TYPES]) {
      expect(published.has(name), `dist/vue should publish ${name}`).toBe(true)
    }
  })

  it('compiles a TypeScript host importing the player from dist/vue', () => {
    const workBase = process.env.TMPDIR ?? tmpdir()
    const work = join(workBase, `titan-vue-consumer-${Date.now()}-${Math.floor(Math.random() * 1e6)}`)
    mkdirSync(work, { recursive: true })
    try {
      const consumer = join(work, 'consumer.ts')
      const target = relative(work, join(distVue, 'index.js')).replace(/\\/g, '/')
      const specifier = target.startsWith('.') ? target : `./${target}`
      writeFileSync(
        consumer,
        `import TitanChordproDefault, {
  TitanChordpro,
  computePlaybackRange,
  createAudioPinStore,
  createScorePlayer,
  fillAudioCache,
  matchAudio,
  putAudio,
  resolveEditMode,
  scorePlayerAvailable,
} from '${specifier}'
import type {
  ExcerptPlaybackRange,
  MasterBarTick,
  ScorePlayer,
  ScorePlayerOptions,
  ScorePlayerPosition,
  ScorePlayerState,
} from '${specifier}'

const range: ExcerptPlaybackRange | null = computePlaybackRange(
  [{ index: 0, start: 0, end: 960 }] as MasterBarTick[],
  1,
  1,
)
const _player: {
  available: Promise<boolean>
  make: (options: ScorePlayerOptions) => ScorePlayer
  position: ScorePlayerPosition | null
} = {
  available: scorePlayerAvailable(),
  make: (options) => createScorePlayer(options),
  position: null,
}
const _state: ScorePlayerState = 'paused'
const _range: ExcerptPlaybackRange | null = range
const _component = [TitanChordpro, TitanChordproDefault]
const _audio = [fillAudioCache, matchAudio, putAudio, createAudioPinStore, resolveEditMode]
export { _audio, _component, _player, _range, _state }
`,
      )
      const program = ts.createProgram([consumer], {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: [],
        baseUrl: root,
        paths: { '@henryavila/titan-chordpro-ui': ['./dist/core/index.d.ts'] },
      })
      const errors = ts
        .getPreEmitDiagnostics(program)
        .filter((d) => !!d.file && (d.file.fileName === consumer || d.file.fileName.startsWith(`${distVue}/`)))
        .map((d) => {
          const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n')
          if (!d.file || typeof d.start !== 'number') return msg
          const lc = d.file.getLineAndCharacterOfPosition(d.start)
          const where = relative(root, d.file.fileName)
          return `${where}:${lc.line + 1}:${lc.character + 1}: ${msg}`
        })
      expect(errors).toEqual([])
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  })
})
