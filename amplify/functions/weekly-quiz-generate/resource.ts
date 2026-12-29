import { defineFunction } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

/** Background generation. Invoked asynchronously so AppSync is not held open. */
export const weeklyQuizGenerate = defineFunction({
  name: 'weekly-quiz-generate',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 300,
  memoryMB: 1024,
  runtime: studyFunctionDefaults.runtime,
  architecture: studyFunctionDefaults.architecture,
  logging: studyFunctionDefaults.logging,
  environment: {
    WEEKLY_QUIZ_MODEL: 'amazon.nova-pro-v1:0',
    BEDROCK_REGION: 'us-east-1',
    ...powertoolsEnv('weekly-quiz-generate'),
  },
})
