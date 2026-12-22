/** True when a DynamoDB write failed its condition (stale stateVersion, etc.). */
export function isConditionalCheckFailed(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  const lower = message.toLowerCase()
  return (
    lower.includes('conditionalcheckfailed') ||
    lower.includes('conditional request failed') ||
    lower.includes('transaction cancelled') ||
    lower.includes('transactioncanceledexception')
  )
}