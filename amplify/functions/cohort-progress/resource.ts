import { defineFunction } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

/**
 * Staff-only cohort score summary and CloudWatch health snapshot.
 * Attempt reads omit question text and tutor notes.
 * Student display names come from Identity Center when no profile name exists.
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
