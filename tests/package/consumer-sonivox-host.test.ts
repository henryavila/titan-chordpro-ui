import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const built = existsSync(join(root, 'dist/vue/index.js')) && existsSync(join(root, 'dist/vue/sonivox.sf3'))

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else out.push(p)
  }
  return out
}

describe('host build ships the SoundFont', () => {
  it.skipIf(!built)('dist/vue/index.js keeps a plain new URL for hosts', () => {
    const js = readFileSync(join(root, 'dist/vue/index.js'), 'utf8')
    // Host bundlers (Vite, webpack 5) only treat this as an asset when it is
    // a static string literal with no @vite-ignore.
    expect(js).toMatch(/new URL\(['"]\.\/sonivox\.sf3['"],\s*import\.meta\.url\)/)
    expect(js).not.toMatch(/new URL\(\s*\/\*\s*@vite-ignore\s*\*\/\s*['"]\.\/sonivox/)
  })

  it.skipIf(!built)(
    'a Vite host importing dist/vue/index.js emits sonivox*.sf3',
    async () => {
      const { build } = await import('vite')
      // Stay inside the repo so node_modules resolution (vue, core) works
      // through parent traversal; .tmp/ is gitignored. Clean up afterwards.
      const work = join(root, '.tmp', `titan-sonivox-host-${Date.now()}-${Math.floor(Math.random() * 1e6)}`)
      mkdirSync(work, { recursive: true })
      try {
        // Keep the import live (console.log + export) so the bundler cannot
        // tree-shake the player — and its SoundFont URL — away.
        const entry = [
          `import { createScorePlayer } from '../../dist/vue/index.js';`,
          `if (typeof createScorePlayer !== 'function') throw new Error('missing createScorePlayer');`,
          `console.log(createScorePlayer);`,
          `export default createScorePlayer;`,
          ``,
        ].join('\n')
        writeFileSync(join(work, 'entry.js'), entry)
        const outDir = join(work, 'host-dist')
        await build({
          configFile: false,
          logLevel: 'silent',
          root: work,
          build: {
            outDir,
            emptyOutDir: true,
            rollupOptions: { input: join(work, 'entry.js') },
          },
        })
        const files = walk(outDir)
        const sf3 = files.filter((f) => f.endsWith('.sf3'))
        expect(sf3, `expected a sonivox*.sf3 asset in ${files.join(', ')}`).toHaveLength(1)
        const size = statSync(sf3[0]!).size
        // The peer ships ~977 kB (954 KiB on disk); base64-inlining would be larger.
        expect(size).toBeGreaterThan(500 * 1024)
        expect(size).toBeLessThan(2 * 1024 * 1024)
        const base = sf3[0]!.split('/').pop()!
        const jsFiles = files.filter((f) => f.endsWith('.js'))
        expect(jsFiles.length).toBeGreaterThan(0)
        const referencing = jsFiles.filter((f) => readFileSync(f, 'utf8').includes(base))
        expect(referencing, `expected host JS to reference ${base}`).not.toEqual([])
      } finally {
        rmSync(work, { recursive: true, force: true })
      }
    },
    30000,
  )
})
