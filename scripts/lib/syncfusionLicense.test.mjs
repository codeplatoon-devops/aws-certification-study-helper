import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allowMissingSyncfusionLicense,
  readEnvFileLicense,
  resolveSyncfusionLicense,
  stripLicense,
} from './syncfusionLicense.mjs'

test('stripLicense removes whitespace without changing the key body', () => {
  assert.equal(stripLicense(' ab\ncd '), 'abcd')
  assert.equal(stripLicense(''), '')
})

test('readEnvFileLicense ignores comments and empty assignments', () => {
  assert.equal(readEnvFileLicense('# VITE_SYNCFUSION_LICENSE=secret\n'), '')
  assert.equal(readEnvFileLicense('VITE_SYNCFUSION_LICENSE=\n'), '')
  assert.equal(
    readEnvFileLicense('VITE_SYNCFUSION_LICENSE="abc 123"\n'),
    'abc123',
  )
})

test('readEnvFileLicense accepts export, spaces around equals, and inline comments', () => {
  assert.equal(
    readEnvFileLicense('export VITE_SYNCFUSION_LICENSE=from-export\n'),
    'from-export',
  )
  assert.equal(
    readEnvFileLicense('VITE_SYNCFUSION_LICENSE = spaced-key\n'),
    'spaced-key',
  )
  assert.equal(
    readEnvFileLicense('VITE_SYNCFUSION_LICENSE=real-key # local note\n'),
    'real-key',
  )
  assert.equal(
    readEnvFileLicense('VITE_SYNCFUSION_LICENSE="quoted-key" # local note\n'),
    'quoted-key',
  )
})

test('resolveSyncfusionLicense prefers process env, then .env.local, then the secrets file', () => {
  assert.deepEqual(
    resolveSyncfusionLicense({
      env: { VITE_SYNCFUSION_LICENSE: 'from-env' },
      envFileText: 'VITE_SYNCFUSION_LICENSE=from-file\n',
      licenseFileText: 'from-secret',
    }),
    { key: 'from-env', source: 'env' },
  )
  assert.deepEqual(
    resolveSyncfusionLicense({
      env: { VITE_SYNCFUSION_LICENSE: '' },
      envFileText: 'VITE_SYNCFUSION_LICENSE=from-file\n',
      licenseFileText: 'from-secret',
    }),
    { key: 'from-file', source: 'env-file' },
  )
  assert.deepEqual(
    resolveSyncfusionLicense({
      env: {},
      envFileText: 'VITE_SYNCFUSION_LICENSE=\n',
      licenseFileText: 'from-secret\n',
    }),
    { key: 'from-secret', source: 'license-file' },
  )
  assert.deepEqual(
    resolveSyncfusionLicense({
      env: {},
      envFileText: '',
      licenseFileText: '',
    }),
    { key: '', source: 'missing' },
  )
})

test('CI may compile without a license; local runs may not', () => {
  assert.equal(allowMissingSyncfusionLicense({ GITHUB_ACTIONS: 'true' }), true)
  assert.equal(allowMissingSyncfusionLicense({ CI: 'true' }), true)
  assert.equal(
    allowMissingSyncfusionLicense({ ALLOW_MISSING_SYNCFUSION_LICENSE: '1' }),
    true,
  )
  assert.equal(allowMissingSyncfusionLicense({}), false)
})
