import { defineFunction } from '@aws-amplify/backend'

/**
 * Reads the question bank for two callers:
 * students receive only status=valid items, reviewers update status.
 * Lives in the data stack so it can use the BankItem table.
 */
export const bankReview = defineFunction({
  name: 'bank-review',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
  memoryMB: 512,
})
