import { defineFunction } from '@aws-amplify/backend'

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
  logging: { retention: '1 month' },
})
