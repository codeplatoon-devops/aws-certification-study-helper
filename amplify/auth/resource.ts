import { defineAuth } from '@aws-amplify/backend'
import { preTokenGeneration } from './pre-token-generation/resource'

/**
 * Cognito user pool for AWS Certification Study Helper.
 * Isolation key for materials/attempts: Cognito `sub` (see AuthProvider.userId).
 *
 * Identity Center SAML is the only student path. defineAuth keeps email so
 * Amplify can synthesize the pool, but amplify/backend.ts sets the app
 * client to the SAML provider only and blocks public signup. No native
 * Cognito email/password login is offered to students.
 *
 * Pre-token generation adds Instructor/TA users to bank-reviewers. The
 * documented access rule grants AdminAddUserToGroup on this pool, which
 * replaces the hard-coded user pool ARN.
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  groups: ['bank-reviewers', 'cohort-reports'],
  access: (allow) => [
    allow.resource(preTokenGeneration).to(['addUserToGroup']),
  ],
})
