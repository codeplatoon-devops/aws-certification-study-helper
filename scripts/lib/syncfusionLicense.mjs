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
    const match = trimmed.match(
      /^(?:export\s+)?VITE_SYNCFUSION_LICENSE\s*=\s*(.*)$/,
    )
    if (!match) continue
    let value = match[1].trim()
    const quote = value[0]
    if (quote === '"' || quote === "'") {
      const end = value.indexOf(quote, 1)
      value = end === -1 ? value.slice(1) : value.slice(1, end)
    } else {
      const comment = value.search(/\s+#/)
      if (comment !== -1) value = value.slice(0, comment)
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
