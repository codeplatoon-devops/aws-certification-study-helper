import { defineFunction } from '@aws-amplify/backend'

/**
 * Adds bank-reviewers to instructor and teaching-assistant tokens.
 * Lives in the auth stack so the user pool can invoke it.
 */
export const preTokenGeneration = defineFunction({
  name: 'pre-token-generation',
  entry: './handler.ts',
  resourceGroupName: 'auth',
  timeoutSeconds: 10,
  memoryMB: 256,
  logging: { retention: '1 month' },
})
