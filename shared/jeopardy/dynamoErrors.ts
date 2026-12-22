export function getTransactCancellationCodes(error: unknown): string[] | null {
  if (error && typeof error === 'object') {
    const reasons = (
      error as { CancellationReasons?: Array<{ Code?: string }> }
    ).CancellationReasons
    if (Array.isArray(reasons)) {
      return reasons.map((reason) => reason.Code ?? 'None')
    }
  }
  return null
}

/** True when a specific transact item index failed a conditional check. */
export function isTransactItemConditionalFailure(
  error: unknown,
  itemIndex: number,
): boolean {
  const codes = getTransactCancellationCodes(error)
  if (codes) return codes[itemIndex] === 'ConditionalCheckFailed'
  return false
}

/** True when a DynamoDB write failed its condition (stale stateVersion, etc.). */
export function isConditionalCheckFailed(error: unknown): boolean {
  const codes = getTransactCancellationCodes(error)
  if (codes) {
    return codes.some((code) => code === 'ConditionalCheckFailed')
  }
  const message = error instanceof Error ? error.message : String(error)
  const lower = message.toLowerCase()
  return (
    lower.includes('conditionalcheckfailed') ||
    lower.includes('conditional request failed')
  )
}