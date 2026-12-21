import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

export const DEFAULT_LICENSE_FILE = resolve(
  homedir(),
  '.cursor/secrets/syncfusion-license-35',
)

export function stripLicense(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, '') : ''
}

export function readEnvFileLicense(contents) {
  if (typeof contents !== 'string' || !contents) return ''
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (!trimmed.startsWith('VITE_SYNCFUSION_LICENSE=')) continue
    let value = trimmed.slice('VITE_SYNCFUSION_LICENSE='.length).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    return stripLicense(value)
  }
  return ''
}

export function resolveSyncfusionLicense({
  env = process.env,
  envFileText = '',
  licenseFileText = '',
} = {}) {
  const fromEnv = stripLicense(env.VITE_SYNCFUSION_LICENSE)
  if (fromEnv) return { key: fromEnv, source: 'env' }

  const fromEnvFile = readEnvFileLicense(envFileText)
  if (fromEnvFile) return { key: fromEnvFile, source: 'env-file' }

  const fromLicenseFile = stripLicense(licenseFileText)
  if (fromLicenseFile) return { key: fromLicenseFile, source: 'license-file' }

  return { key: '', source: 'missing' }
}

export function allowMissingSyncfusionLicense(env = process.env) {
  return (
    env.ALLOW_MISSING_SYNCFUSION_LICENSE === '1' ||
    env.GITHUB_ACTIONS === 'true' ||
    env.CI === 'true'
  )
}

export function loadLicenseFile(path, readFile = readFileSync) {
  try {
    return readFile(path, 'utf8')
  } catch {
    return ''
  }
}
