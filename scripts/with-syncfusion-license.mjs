#!/usr/bin/env node
/**
 * Load the Syncfusion Community license, then run a command.
 * Never prints the key. Local `dev` / `build` / `preview` fail without it.
 * GitHub Actions may compile without the key because CI does not hold it.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  DEFAULT_LICENSE_FILE,
  allowMissingSyncfusionLicense,
  loadLicenseFile,
  resolveSyncfusionLicense,
} from './lib/syncfusionLicense.mjs'

const root = resolve(import.meta.dirname, '..')
const envFile = resolve(root, '.env.local')
const licenseFile =
  process.env.SYNCFUSION_LICENSE_FILE?.trim() || DEFAULT_LICENSE_FILE

const resolved = resolveSyncfusionLicense({
  env: process.env,
  envFileText: existsSync(envFile) ? readFileSync(envFile, 'utf8') : '',
  licenseFileText: loadLicenseFile(licenseFile),
})

if (!resolved.key) {
  const message =
    'VITE_SYNCFUSION_LICENSE is empty. Set it in the environment, .env.local, or ' +
    `${licenseFile}. Without it, Syncfusion Grid, Chart, and Chat show a trial banner.`
  if (!allowMissingSyncfusionLicense()) {
    console.error(message)
    process.exit(1)
  }
  console.warn(`${message} Continuing because this is CI.`)
} else {
  process.env.VITE_SYNCFUSION_LICENSE = resolved.key
  console.error(
    `Using Syncfusion license from ${resolved.source} (${resolved.key.length} characters).`,
  )
}

const args = process.argv.slice(2)
if (args.length === 0) {
  console.error('Usage: node scripts/with-syncfusion-license.mjs <command> [args...]')
  process.exit(1)
}

const child = spawn(args[0], args.slice(1), {
  stdio: 'inherit',
  env: process.env,
  // Windows npm/vite shims are .cmd files and need a shell to start.
  shell: process.platform === 'win32',
})
child.on('exit', (code, signal) => {
  if (signal) process.exit(1)
  process.exit(code ?? 1)
})
