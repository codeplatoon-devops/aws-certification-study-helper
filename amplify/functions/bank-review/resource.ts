import { defineFunction, secret } from '@aws-amplify/backend'

/**
 * Reads the question bank for two callers:
 * students receive only status=valid items, reviewers update status and the answer key.
 * Lives in the data stack so it can use the BankItem table.
 * DRAW_TOKEN_SECRET is an Amplify sandbox/hosting secret, not a
 * hand-edited Lambda env var, so redeploys keep practice grading.
 */
export const bankReview = defineFunction({
  name: 'bank-review',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
  memoryMB: 512,
  environment: {
    DRAW_TOKEN_SECRET: secret('DRAW_TOKEN_SECRET'),
  },
})
