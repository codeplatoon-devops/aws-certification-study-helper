import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadStudyEnv } from './envConfig.ts'

test('foxtrot defaults keep the live Cognito domain, site URL, and identity store', () => {
  const env = loadStudyEnv({})
  assert.equal(env.cognitoDomainPrefix, 'foxtrot-cert-study')
  assert.equal(env.hostedRedirect, 'https://dlevq3gifcrp9.cloudfront.net/')
  assert.equal(env.identityStoreId, 'd-9066346963')
  assert.equal(env.accountId, '388691194728')
  assert.equal(env.keepFoxtrotDomainLogicalId, true)
})

test('a second environment can override the Cognito prefix and site URL', () => {
  const env = loadStudyEnv({
    COGNITO_DOMAIN_PREFIX: 'foxtrot-cert-staging',
    HOSTED_REDIRECT_URL: 'https://staging.example.test/',
  })
  assert.equal(env.cognitoDomainPrefix, 'foxtrot-cert-staging')
  assert.equal(env.hostedRedirect, 'https://staging.example.test/')
  assert.equal(env.keepFoxtrotDomainLogicalId, false)
})

test('blank required values fail with a clear error', () => {
  assert.throws(
    () => loadStudyEnv({ COGNITO_DOMAIN_PREFIX: '   ' }),
    /COGNITO_DOMAIN_PREFIX/,
  )
})
