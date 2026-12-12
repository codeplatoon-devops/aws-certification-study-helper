/**
 * CLF-C02 services the official exam guide lists as out of scope.
 * The list is non-exhaustive. This module flags only names that appear on it.
 * Read 2026-12-12 from the Cloud Practitioner out-of-scope page.
 * Amazon Personalize is in scope for AIF-C01, so AIF rows are not flagged here.
 */
export const CLF_OUT_OF_SCOPE_SOURCE =
  'https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/clf-02-out-of-scope-services.html'

const CLF_OUT_OF_SCOPE: { phrase: string; service: string }[] = [
  { phrase: 'Amazon Personalize', service: 'Amazon Personalize' },
  { phrase: 'CodeDeploy', service: 'AWS CodeDeploy' },
  { phrase: 'GameLift', service: 'Amazon GameLift' },
]

export function clfOutOfScopeServices(text: string): string[] {
  const found: string[] = []
  for (const rule of CLF_OUT_OF_SCOPE) {
    if (text.includes(rule.phrase) && !found.includes(rule.service)) {
      found.push(rule.service)
    }
  }
  return found
}

export function currencyNote(services: string[]): string {
  return `Out of scope for CLF-C02: ${services.join(', ')}. Source: ${CLF_OUT_OF_SCOPE_SOURCE}`
}
