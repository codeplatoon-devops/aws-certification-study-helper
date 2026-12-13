/** Strip tokens and keys from text a student might send to the developer. */
export function scrubSecrets(value: string, max = 4000): string {
  return value
    .replace(/sk-[a-zA-Z0-9]{10,}/g, '[redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/api[_-]?key[=:]\s*\S+/gi, 'api_key=[redacted]')
    .replace(
      /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}/g,
      '[redacted]',
    )
    .slice(0, max)
}

/** OAuth and credential query keys. Product routes use mode, scope, count, source, file. */
const SENSITIVE_PARAM =
  /^(code|state|token|access_token|id_token|refresh_token|error_description|email|password|secret|api_key|authorization)$/i

function dropSensitiveParams(params: URLSearchParams) {
  for (const key of [...params.keys()]) {
    if (SENSITIVE_PARAM.test(key)) params.delete(key)
  }
}

/**
 * Path plus non-secret query for logs and feedback.
 * Drops the Cognito authorization code and tokens before anything is stored.
 */
export function scrubRoute(value: string, max = 300): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const hashAt = trimmed.indexOf('#')
  const beforeHash = hashAt === -1 ? trimmed : trimmed.slice(0, hashAt)
  const hash = hashAt === -1 ? '' : trimmed.slice(hashAt + 1)
  const queryAt = beforeHash.indexOf('?')
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
  const query = queryAt === -1 ? '' : beforeHash.slice(queryAt + 1)
  const params = new URLSearchParams(query)
  dropSensitiveParams(params)
  const kept = params.toString()
  let route = kept ? `${path}?${kept}` : path
  if (hash) {
    const hashParams = new URLSearchParams(hash)
    const hashKeys = [...hashParams.keys()]
    const sensitiveHash =
      hashKeys.some((key) => SENSITIVE_PARAM.test(key)) ||
      /access_token|id_token|refresh_token/.test(hash)
    if (!sensitiveHash && hashKeys.length > 0) {
      route += `#${hash}`
    } else if (!sensitiveHash && !hash.includes('=')) {
      route += `#${hash}`
    }
  }
  return scrubSecrets(route, max)
}
