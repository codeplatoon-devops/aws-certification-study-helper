export const DEFAULT_LICENSE_FILE: string

export function stripLicense(value: unknown): string

export function readEnvFileLicense(contents: unknown): string

export function resolveSyncfusionLicense(options?: {
  env?: Record<string, string | undefined>
  envFileText?: string
  licenseFileText?: string
}): {
  key: string
  source: 'env' | 'env-file' | 'license-file' | 'missing'
}

export function allowMissingSyncfusionLicense(
  env?: Record<string, string | undefined>,
): boolean

export function loadLicenseFile(
  path: string,
  readFile?: (path: string, encoding: string) => string,
): string
