/** Only an in-app path may be used after sign-in. */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/dashboard'
  if (!value.startsWith('/') || value.startsWith('//')) return '/dashboard'
  if (value.includes('://') || value.includes('\\')) return '/dashboard'
  return value
}
