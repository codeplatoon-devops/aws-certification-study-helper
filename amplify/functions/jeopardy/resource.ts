import { defineFunction } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

export const jeopardy = defineFunction({
  name: 'jeopardy',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
  memoryMB: 512,
  runtime: studyFunctionDefaults.runtime,
  architecture: studyFunctionDefaults.architecture,
  logging: studyFunctionDefaults.logging,
  environment: {
    ...powertoolsEnv('jeopardy'),
  },
})