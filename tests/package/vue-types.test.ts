import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

/**
 * Every type name a module exports, from `export type { … } from '…'`
 * blocks (inline `type` modifiers included) and `export type Name = …`
 * declarations. Sorted, so the two files compare as lists.
 */
function exportedTypeNames(text: string): string[] {
  const names = new Set<string>()
  for (const block of text.matchAll(/export type \{([^}]*)\}/g)) {
    for (const entry of block[1]!.split(',')) {
      const name = entry.replace(/^\s*type\s+/, '').trim()
      if (name) names.add(name)
    }
  }
  for (const decl of text.matchAll(/export type ([A-Za-z_$][\w$]*)\s*=/g)) {
    names.add(decl[1]!)
  }
  return [...names].sort()
}

describe('published Vue types', () => {
  it('public.ts imports no relative file: pack-vue ships it alone as public.d.ts', () => {
    expect(read('src/vue/public.ts')).not.toMatch(/from '\.\.?\//)
  })

  it('the packed index.d.ts exports every type the Vue entry exports', () => {
    const entry = exportedTypeNames(read('src/vue/index.ts'))
    const packed = exportedTypeNames(read('dist/vue/index.d.ts'))
    expect(entry.filter((name) => !packed.includes(name))).toEqual([])
  })
})
