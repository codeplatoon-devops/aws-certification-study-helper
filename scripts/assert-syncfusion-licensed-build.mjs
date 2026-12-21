#!/usr/bin/env node
/**
 * After a licensed production build, the missing-license warning must be gone.
 * Skip when no key was available, which is the GitHub Actions compile path.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripLicense } from './lib/syncfusionLicense.mjs'

const key = stripLicense(process.env.VITE_SYNCFUSION_LICENSE)
if (!key) {
  console.warn(
    'Skipping licensed-build check because VITE_SYNCFUSION_LICENSE is empty.',
  )
  process.exit(0)
}

const dist = resolve(import.meta.dirname, '../dist')
const files = readdirSync(dist, { recursive: true }).filter((name) =>
  String(name).endsWith('.js'),
)
const warning = 'VITE_SYNCFUSION_LICENSE is not set'
const hits = files.filter((name) =>
  readFileSync(resolve(dist, String(name)), 'utf8').includes(warning),
)
if (hits.length > 0) {
  console.error(
    `Licensed build still contains the missing-license warning in: ${hits.join(', ')}`,
  )
  process.exit(1)
}
console.error('Licensed production build does not contain the missing-license warning.')
