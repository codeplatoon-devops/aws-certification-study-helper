import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

/** Runtime names a file re-exports. Type-only exports are erased and ignored. */
function runtimeExportNames(file: string): string[] {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8')
  return exportNamesFromSource(src)
}

export function exportNamesFromSource(src: string): string[] {
  const names = new Set<string>()
  for (const match of src.matchAll(/export function (\w+)/g)) {
    names.add(match[1])
  }
  for (const match of src.matchAll(/export const (\w+)/g)) {
    names.add(match[1])
  }
  for (const match of src.matchAll(/export \{([^}]+)\}/g)) {
    for (const part of match[1].split(',')) {
      const piece = part.trim()
      if (!piece || piece.startsWith('type ')) continue
      const name = piece.split(/\s+as\s+/).pop()?.trim()
      if (name) names.add(name)
    }
  }
  return [...names].sort()
}

function assertComponentsOnly(file: string, expected: string[]) {
  const names = runtimeExportNames(file)
  for (const name of names) {
    assert.equal(
      /^[A-Z]/.test(name),
      true,
      `${file} exports "${name}". A hook beside a component makes Vite rebuild the React context on save, and the open page throws until a full reload.`,
    )
  }
  assert.deepEqual(names, [...expected].sort())
}

test('a const hook export is not a component', () => {
  const names = exportNamesFromSource(
    'export const useAuth = () => null\nexport function AuthProvider() { return null }\n',
  )
  assert.ok(names.includes('useAuth'))
  assert.equal(/^[A-Z]/.test('useAuth'), false)
})

test('provider modules export components only', () => {
  assertComponentsOnly('../auth/AuthProvider.tsx', ['AuthProvider'])
  assertComponentsOnly('../auth/StudentProfileProvider.tsx', [
    'StudentProfileProvider',
  ])
  assertComponentsOnly('../components/ThemeToggle.tsx', [
    'ThemeProvider',
    'ThemeToggle',
  ])
})
