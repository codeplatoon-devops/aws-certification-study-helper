import { defineAuth } from '@aws-amplify/backend'

/**
 * Cognito user pool for AWS Certification Study Helper.
 * Isolation key for materials/attempts: Cognito `sub` (see AuthProvider.userId).
 *
 * Identity Center SAML is not added here. defineAuth has no SAML provider, and
 * turning on externalProviders would replace the foxtrot-cert-study domain.
 * The provider, hosted UI, and closed self-signup live in amplify/backend.ts.
 * Email login stays so a local account can still sign in.
 */
export const auth = defineAuth({
  loginWith: {
    email: true,
  },
  groups: ['bank-reviewers', 'cohort-reports'],
})
