import { defineFunction } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

export const weeklyQuiz = defineFunction({
  name: 'weekly-quiz',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
  memoryMB: 512,
  runtime: studyFunctionDefaults.runtime,
  architecture: studyFunctionDefaults.architecture,
  logging: studyFunctionDefaults.logging,
  environment: {
    WEEKLY_QUIZ_ENABLED: '1',
    ...powertoolsEnv('weekly-quiz'),
  },
})
