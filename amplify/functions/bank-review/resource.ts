import { defineFunction, secret } from '@aws-amplify/backend'

/**
 * Reads the question bank for two callers:
 * students receive only status=valid items, reviewers update status and the answer key.
 * Lives in the data stack so it can use the BankItem table.
 * DRAW_TOKEN_SECRET is an Amplify backend secret, not a
 * hand-edited Lambda env var, so redeploys keep practice grading.
 */
export const bankReview = defineFunction({
  name: 'bank-review',
  entry: './handler.ts',
  resourceGroupName: 'data',
  // Currency checks on draw may call Bedrock for stale items (parallel).
  timeoutSeconds: 120,
  memoryMB: 512,
  environment: {
    DRAW_TOKEN_SECRET: secret('DRAW_TOKEN_SECRET'),
    // On-draw currency checks. Uses CURRENCY_MODEL (Nova Micro) for cost.
    CURRENCY_VALIDATE: '1',
  },
})
