/**
 * Official AWS documentation URL allowlist. Kept free of JSON imports so
 * Amplify Lambda bundles (bank-review) can typecheck without esnext module
 * settings required by officialDocsIndex.json.
 */

export const OFFICIAL_DOC_HOSTS = new Set([
  'docs.aws.amazon.com',
  'aws.amazon.com',
  'www.aws.amazon.com',
])

/** True only for https URLs on the official AWS docs / aws.amazon.com allowlist. */
export function isAllowedOfficialDocUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'docs.aws.amazon.com') return true
    if (host === 'aws.amazon.com') return true
    return false
  } catch {
    return false
  }
}
