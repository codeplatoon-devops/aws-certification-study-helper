import { defineFunction } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

/**
 * Staff-only cohort score summary. Reads Attempt and StudentProfile
 * with a projection that omits question text and tutor notes.
 */
export const cohortProgress = defineFunction({
  name: 'cohort-progress',
  entry: './handler.ts',
  resourceGroupName: 'data',
  timeoutSeconds: 30,
  memoryMB: 512,
  runtime: studyFunctionDefaults.runtime,
  architecture: studyFunctionDefaults.architecture,
  logging: studyFunctionDefaults.logging,
  environment: powertoolsEnv('cohort-progress'),
})
