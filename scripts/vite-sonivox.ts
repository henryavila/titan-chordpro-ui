import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

/**
 * First-party SoundFont serving (demo, browser harness).
 *
 * The published package resolves its default SoundFont as
 * `new URL('./sonivox.sf3', import.meta.url)` — a sibling file hosts treat
 * as an asset. From source that sibling does not exist, so these builds
 * replace the `__TITAN_SONIVOX_URL__` placeholder with a served path (a
 * plain `define` cannot do this: Vite 8 only applies custom defines at
 * build time, never in `serve`). Dev serves the peer's bytes from memory,
 * and `pnpm build:pages` emits the same file into the output. Hosts never
 * need this plugin: `dist/vue/sonivox.sf3` sits beside `dist/vue/index.js`
 * and the built code keeps the sibling-file URL.
 */
export const TITAN_SONIVOX_PATH = '/soundfont/sonivox.sf3'

const SONIVOX_URL_SUFFIXES = ['src/vue/chart/score-player.ts', 'src/vue/chart/score-engine.ts']

export function titanSonivox(): Plugin {
  const require = createRequire(import.meta.url)
  const sf3 = require.resolve('@coderline/alphatab/soundfont/sonivox.sf3')
  const replacement = JSON.stringify(TITAN_SONIVOX_PATH)
  return {
    name: 'titan-sonivox',
    transform(code, id) {
      if (!SONIVOX_URL_SUFFIXES.some((suffix) => id.replace(/\\/g, '/').endsWith(suffix))) return
      if (!code.includes('__TITAN_SONIVOX_URL__')) return
      return { code: code.replaceAll('__TITAN_SONIVOX_URL__', replacement), map: null }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0] ?? ''
        if (path !== TITAN_SONIVOX_PATH) {
          next()
          return
        }
        try {
          res.setHeader('Content-Type', 'application/octet-stream')
          res.setHeader('Content-Length', String(statSync(sf3).size))
          createReadStream(sf3).pipe(res)
        } catch {
          next()
        }
      })
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'soundfont/sonivox.sf3',
        source: readFileSync(sf3),
      })
    },
  }
}
