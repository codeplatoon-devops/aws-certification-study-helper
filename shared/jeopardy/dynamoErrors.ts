/** True when a DynamoDB write failed its condition (stale stateVersion, etc.). */
export function isConditionalCheckFailed(error: unknown): boolean {
  if (error && typeof error === 'object') {
    const reasons = (
      error as { CancellationReasons?: Array<{ Code?: string }> }
    ).CancellationReasons
    if (Array.isArray(reasons)) {
      if (reasons.some((reason) => reason.Code === 'ConditionalCheckFailed')) {
        return true
      }
      if (reasons.length > 0) return false
    }
  }
  const message = error instanceof Error ? error.message : String(error)
  const lower = message.toLowerCase()
  return (
    lower.includes('conditionalcheckfailed') ||
    lower.includes('conditional request failed')
  )
}