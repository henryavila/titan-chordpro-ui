import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { alphaTab } from '@coderline/alphatab-vite'
import { fileURLToPath } from 'node:url'
import { titanSonivox } from './scripts/vite-sonivox.ts'
const root = fileURLToPath(new URL('.', import.meta.url))
export default defineConfig({
  root: 'tests/browser', plugins: [vue(), alphaTab({ assetOutputDir: false }), titanSonivox()], publicDir: false,
  resolve: { alias: {
    '@henryavila/titan-chordpro-ui/vue': `${root}src/vue/index.ts`,
    '@henryavila/titan-chordpro-ui/pdf': `${root}src/pdf/index.ts`,
    '@henryavila/titan-chordpro-ui/bundle': `${root}src/bundle/index.ts`,
    '@henryavila/titan-chordpro-ui/slides': `${root}src/slides/index.ts`,
    '@henryavila/titan-chordpro-ui': `${root}src/core/index.ts`,
  } },
  server: { host: '127.0.0.1', port: 5187, strictPort: true, fs: { allow: [root] } },
})
