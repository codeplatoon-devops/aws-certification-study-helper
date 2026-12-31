import { defineFunction, secret } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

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
  // Full exams may spend up to 20s starting currency checks. AppSync will not wait past ~30 s.
  timeoutSeconds: 30,
  memoryMB: 512,
  runtime: studyFunctionDefaults.runtime,
  architecture: studyFunctionDefaults.architecture,
  logging: studyFunctionDefaults.logging,
  environment: {
    DRAW_TOKEN_SECRET: secret('DRAW_TOKEN_SECRET'),
    // On-draw currency checks. Uses CURRENCY_MODEL (Nova Micro) for cost.
    CURRENCY_VALIDATE: '1',
    ...powertoolsEnv('bank-review'),
  },
})
