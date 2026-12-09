import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

/**
 * First-party SoundFont serving (demo, browser harness, unit-less builds).
 *
 * The published package resolves its default SoundFont as
 * `new URL('./sonivox.sf3', import.meta.url)` — a sibling file hosts treat
 * as an asset. From source that sibling does not exist, so these builds
 * override `__TITAN_SONIVOX_URL__` with `define` to a served path: dev serves
 * the peer's bytes from memory, and `pnpm build:pages` emits the same file
 * into the output. Hosts never need this plugin: `dist/vue/sonivox.sf3`
 * sits beside `dist/vue/index.js`.
 */
export const TITAN_SONIVOX_PATH = '/soundfont/sonivox.sf3'

export function titanSonivox(): Plugin {
  const require = createRequire(import.meta.url)
  const sf3 = require.resolve('@coderline/alphatab/soundfont/sonivox.sf3')
  return {
    name: 'titan-sonivox',
    config: () => ({
      define: { __TITAN_SONIVOX_URL__: JSON.stringify(TITAN_SONIVOX_PATH) },
    }),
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
