import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vueJs = join(root, 'dist/vue/index.js')
const cssImport = `import './style.css'\n`

const js = readFileSync(vueJs, 'utf8')
if (!js.includes("import './style.css'") && !js.includes('import "./style.css"')) {
  writeFileSync(vueJs, cssImport + js)
}

/**
 * Emit a declaration file for a vue source module with the TypeScript
 * compiler, so `dist/vue/*.d.ts` always matches the implementation.
 * Internal-only imports (`?url` asset URLs, transitive helpers) are stripped
 * by the emit; type-only imports (`@coderline/alphatab`, core) stay
 * type-only, keeping those peers optional.
 */
function generateDeclaration(entryRel: string): string {
  const entry = join(root, entryRel)
  const work = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'titan-vue-dts-'))
  try {
    const shimPath = join(work, 'shim.d.ts')
    writeFileSync(
      shimPath,
      `declare module '*.woff2?url' { const src: string; export default src; }\n` +
        `declare module '*.sf3?url' { const src: string; export default src; }\n` +
        `declare module '*.vue' { import type { DefineComponent } from 'vue'; const c: DefineComponent<any>; export default c; }\n`,
    )
    const program = ts.createProgram([entry, shimPath], {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      strict: true,
      skipLibCheck: true,
      declaration: true,
      emitDeclarationOnly: true,
      outDir: join(work, 'out'),
      types: [],
      baseUrl: root,
      paths: { '@henryavila/titan-chordpro-ui': ['./src/core/index.ts'] },
    })
    const diags = ts
      .getPreEmitDiagnostics(program)
      .filter((d) => !!d.file && d.file.fileName === entry)
    if (diags.length > 0) {
      const first = diags[0]!
      const msg = ts.flattenDiagnosticMessageText(first.messageText, '\n')
      let at = entryRel
      if (first.file && typeof first.start === 'number') {
        const lc = first.file.getLineAndCharacterOfPosition(first.start)
        at = `${entryRel}:${lc.line + 1}:${lc.character + 1}`
      }
      throw new Error(`pack-vue: cannot emit declaration for ${entryRel}: ${at}: ${msg}`)
    }
    const outputs = new Map<string, string>()
    // Emit only the entry's own declaration: transitive helpers
    // (notation-loader, core) have their own entries or stay internal.
    const source = program.getSourceFile(entry)
    if (!source) throw new Error(`pack-vue: cannot load ${entryRel}`)
    program.emit(source, (fileName, text) => {
      outputs.set(fileName, text)
    })
    for (const [, text] of outputs) {
      return text
    }
    throw new Error(`pack-vue: declaration for ${entryRel} was not emitted`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function writeGenerated(rel: string, entryRel: string): void {
  const header =
    `// Auto-generated from ${entryRel} by scripts/pack-vue.ts — do not edit by hand.\n` +
    `// Keeps the published types in sync with the implementation.\n`
  // Keep peer imports explicitly type-only in the published files.
  const decl = generateDeclaration(entryRel)
    .replace(
      "import { type AudioPinRecord, type AudioTrack } from '@henryavila/titan-chordpro-ui';",
      "import type { AudioPinRecord, AudioTrack } from '@henryavila/titan-chordpro-ui';",
    )
    .replace(
      "import { type Ref } from 'vue';",
      "import type { Ref } from 'vue';",
    )
  const out = join(root, 'dist/vue', rel)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, header + decl)
}

writeGenerated('public.d.ts', 'src/vue/public.ts')
writeGenerated('score-player.d.ts', 'src/vue/chart/score-player.ts')
// Transitive type-only helpers referenced by the entry declarations above.
// They have no runtime bundle of their own (`dist/vue/index.js` is bundled),
// but `skipLibCheck: false` hosts still resolve the relative imports.
writeGenerated('score-engine.d.ts', 'src/vue/chart/score-engine.ts')
writeGenerated('score-beat-map.d.ts', 'src/vue/chart/score-beat-map.ts')
writeGenerated('use/useSetlist.d.ts', 'src/vue/use/useSetlist.ts')
writeGenerated('audio-cache.d.ts', 'src/vue/use/audio-cache.ts')
writeGenerated('audio-pin.d.ts', 'src/vue/use/audio-pin.ts')
writeFileSync(
  join(root, 'dist/vue/index.d.ts'),
  `import type { DefineComponent } from 'vue'
import type { TitanChordproProps } from './public'

export type {
  TitanChordproEmits,
  TitanChordproProps,
  EditMode,
  ImageChoice,
  Lens,
  LoadSong,
  NoteNameFormat,
  ModesProp,
  RehearsalFocus,
  SetlistSong,
  SlideImage,
  SuggestionStatus,
  TitanChordproCapabilities,
  WriteMode,
} from './public'
export type { AccentId, AccentProp, ChartStore, ThemeId } from '@henryavila/titan-chordpro-ui'

declare const TitanChordpro: DefineComponent<TitanChordproProps>
export { TitanChordpro }
export default TitanChordpro

export { resolveEditMode } from './public'
export { fillAudioCache, matchAudio, putAudio } from './audio-cache'
export { createAudioPinStore } from './audio-pin'
export type {
  AudioPinCheck,
  AudioPinDeps,
  AudioPinKeepFail,
  AudioPinKeepOk,
  AudioPinKeepOpts,
  AudioPinKeepResult,
  AudioPinProgress,
  AudioPinStore,
} from './audio-pin'
// Generated from src/vue/chart/score-player.ts — re-exported (never
// hand-duplicated) so the player types cannot drift from the implementation.
export { computePlaybackRange, createScorePlayer, scorePlayerAvailable } from './score-player'
export type {
  ExcerptPlaybackRange,
  MasterBarTick,
  ScorePlayer,
  ScorePlayerOptions,
  ScorePlayerPosition,
  ScorePlayerSource,
  ScorePlayerState,
} from './score-player'
`,
)

copyFileSync(join(root, 'node_modules/@coderline/alphatab/dist/font/Bravura-OFL.txt'), join(root, 'dist/vue/Bravura-OFL.txt'))
copyFileSync(join(root, 'src/vue/fonts/OFL-Sora.txt'), join(root, 'dist/vue/OFL-Sora.txt'))
copyFileSync(join(root, 'src/vue/fonts/OFL-Space-Mono.txt'), join(root, 'dist/vue/OFL-Space-Mono.txt'))
// The player resolves its default SoundFont as a sibling of the built bundle
// (`new URL('./sonivox.sf3', import.meta.url)`), so the 1 MB file ships next
// to `dist/vue/index.js` instead of base64-inlined inside it. `files: ["dist"]`
// publishes the whole folder; keep the .sf3 beside index.js on any manual copy.
copyFileSync(join(root, 'node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf3'), join(root, 'dist/vue/sonivox.sf3'))
copyFileSync(join(root, 'node_modules/@coderline/alphatab/dist/soundfont/LICENSE'), join(root, 'dist/vue/sonivox-LICENSE.txt'))
