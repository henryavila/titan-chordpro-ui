import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'titan-chordpro-css-import',
      generateBundle(_opts, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk' || chunk.fileName !== 'vue/index.js') continue
          if (!chunk.code.includes("import './style.css'") && !chunk.code.includes('import "./style.css"')) {
            chunk.code = `import './style.css'\n${chunk.code}`
          }
          // Host bundlers (Vite, webpack 5) only treat `new URL('./x', import.meta.url)`
          // as an asset when it is a plain static string literal. The source keeps
          // `/* @vite-ignore */` so the library build itself does not try to resolve
          // `src/vue/chart/sonivox.sf3` (which does not exist); strip it here so the
          // published file is what hosts recognise. `dist/vue/sonivox.sf3` (copied
          // by scripts/pack-vue.ts) is the sibling file they copy to their output.
          // Keep the vexflow dynamic `import(/* @vite-ignore */ "vexflow")` untouched.
          chunk.code = chunk.code.replace(
            /new URL\(\s*\/\*\s*@vite-ignore\s*\*\/\s*['"]\.\/sonivox\.sf3['"]\s*,\s*import\.meta\.url\s*\)/g,
            "new URL('./sonivox.sf3', import.meta.url)",
          )
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@henryavila/titan-chordpro-ui/pdf': `${root}src/pdf/index.ts`,
      '@henryavila/titan-chordpro-ui/bundle': `${root}src/bundle/index.ts`,
      '@henryavila/titan-chordpro-ui/slides': `${root}src/slides/index.ts`,
      '@henryavila/titan-chordpro-ui': `${root}src/core/index.ts`,
    },
  },
  build: {
    emptyOutDir: false,
    lib: {
      entry: `${root}src/vue/index.ts`,
      name: 'TitanChordproUiVue',
      formats: ['es'],
      fileName: () => 'vue/index.js',
    },
    cssCodeSplit: false,
    rolldownOptions: {
      // VexFlow is an optional peer: a host that never shows a `{x_titan_start_of_score}` block
      // should not ship an engraver. The score layer imports it lazily and
      // falls back to the source text when it is not installed.
      external: ['@coderline/alphatab', 'vue', 'jspdf', 'vexflow', '@henryavila/titan-chordpro-ui', '@henryavila/titan-chordpro-ui/pdf', '@henryavila/titan-chordpro-ui/slides', '@henryavila/titan-chordpro-ui/bundle'],
      output: {
        globals: { vue: 'Vue' },
        // One published file: the library is not split into sibling chunks
        // (`inlineDynamicImports` was the deprecated alias). The optional VexFlow
        // `import()` stays an external dynamic import because `vexflow` is external.
        codeSplitting: false,
        entryFileNames: 'vue/index.js',
        assetFileNames: (info) =>
          info.names?.some((n) => n.endsWith('.css')) ? 'vue/style.css' : 'vue/[name][extname]',
      },
    },
    outDir: `${root}dist`,
    sourcemap: true,
  },
})
