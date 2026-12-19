const FOXTROT_DEFAULTS = {
  COGNITO_DOMAIN_PREFIX: 'foxtrot-cert-study',
  HOSTED_REDIRECT_URL: 'https://dlevq3gifcrp9.cloudfront.net/',
  LOCAL_REDIRECT_URL: 'http://localhost:5173/',
  SAML_METADATA_URL:
    'https://portal.sso.us-east-1.amazonaws.com/saml/metadata/Mzg4NjkxMTk0NzI4X2lucy03MjIzYTkxOGRjOTMzYzlh',
  IDENTITY_STORE_ID: 'd-9066346963',
  AWS_ACCOUNT_ID: '388691194728',
} as const

export type StudyEnv = {
  cognitoDomainPrefix: string
  hostedRedirect: string
  localRedirect: string
  redirectUrls: string[]
  samlMetadataUrl: string
  identityStoreId: string
  accountId: string
  keepFoxtrotDomainLogicalId: boolean
}

function readValue(
  env: NodeJS.Dict<string>,
  name: keyof typeof FOXTROT_DEFAULTS,
): string {
  if (Object.prototype.hasOwnProperty.call(env, name)) {
    const raw = env[name]
    const value = raw?.trim() ?? ''
    if (!value) {
      throw new Error(`Set ${name} to a non-empty value before synth.`)
    }
    return value
  }
  return FOXTROT_DEFAULTS[name]
}

/** Synth-time environment. Foxtrot defaults keep the live stack unchanged. */
export function loadStudyEnv(env: NodeJS.Dict<string> = process.env): StudyEnv {
  const cognitoDomainPrefix = readValue(env, 'COGNITO_DOMAIN_PREFIX')
  const hostedRedirect = readValue(env, 'HOSTED_REDIRECT_URL')
  const localRedirect = readValue(env, 'LOCAL_REDIRECT_URL')
  return {
    cognitoDomainPrefix,
    hostedRedirect,
    localRedirect,
    redirectUrls: [localRedirect, hostedRedirect],
    samlMetadataUrl: readValue(env, 'SAML_METADATA_URL'),
    identityStoreId: readValue(env, 'IDENTITY_STORE_ID'),
    accountId: readValue(env, 'AWS_ACCOUNT_ID'),
    keepFoxtrotDomainLogicalId:
      cognitoDomainPrefix === FOXTROT_DEFAULTS.COGNITO_DOMAIN_PREFIX,
  }
}
