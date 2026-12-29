import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  oauthReturnPath,
  shouldAutoStartSignIn,
} from './signInFlow.ts'

const signedOutVisit = {
  isLoading: false,
  isAuthenticated: false,
  search: '',
  fallback: false,
  started: false,
  signedOut: false,
  redirectIssuedThisLoad: false,
}

test('signed-out visit starts Code Platoon sign-in automatically', () => {
  assert.equal(shouldAutoStartSignIn(signedOutVisit), true)
})

test('auto sign-in waits until the session check finishes', () => {
  assert.equal(
    shouldAutoStartSignIn({ ...signedOutVisit, isLoading: true }),
    false,
  )
})

test('auto sign-in does not run for an existing session', () => {
  assert.equal(
    shouldAutoStartSignIn({ ...signedOutVisit, isAuthenticated: true }),
    false,
  )
})

test('auto sign-in stays off after a failed or cancelled attempt', () => {
  assert.equal(
    shouldAutoStartSignIn({ ...signedOutVisit, fallback: true }),
    false,
  )
  assert.equal(
    shouldAutoStartSignIn({
      ...signedOutVisit,
      search: '?error=access_denied',
    }),
    false,
  )
})

test('Sign out stays on the fallback page instead of bouncing through Identity Center', () => {
  assert.equal(
    shouldAutoStartSignIn({ ...signedOutVisit, signedOut: true }),
    false,
  )
})

test('Browser Back after a started redirect stays on the fallback page', () => {
  assert.equal(
    shouldAutoStartSignIn({
      ...signedOutVisit,
      started: true,
      redirectIssuedThisLoad: false,
    }),
    false,
  )
})

test('a Strict Mode remount does not start a second redirect', () => {
  assert.equal(
    shouldAutoStartSignIn({
      ...signedOutVisit,
      started: true,
      redirectIssuedThisLoad: true,
    }),
    false,
  )
})

test('OAuth error returns go to the login fallback instead of looping', () => {
  assert.equal(oauthReturnPath('?error=access_denied'), '/login?error=access_denied')
  assert.equal(oauthReturnPath('?code=abc&state=xyz'), null)
})

test('first login does not open the stale walkthrough', () => {
  const shell = readFileSync(
    new URL('../components/layout/AppShell.tsx', import.meta.url),
    'utf8',
  )
  const settings = readFileSync(
    new URL('../pages/SettingsPage.tsx', import.meta.url),
    'utf8',
  )
  const login = readFileSync(
    new URL('../pages/LoginPage.tsx', import.meta.url),
    'utf8',
  )
  assert.equal(shell.includes('FirstLoginWalkthrough'), false)
  assert.equal(settings.includes('WalkthroughVideo'), false)
  assert.equal(login.includes('Separate app login'), false)
  assert.match(login, /Code Platoon access portal/)
  assert.match(login, /AWS Console IAM login/)
  assert.match(login, /Checking session/)
})

test('student nav keeps five primary items and Settings stays in the account menu', () => {
  const shell = readFileSync(
    new URL('../components/layout/AppShell.tsx', import.meta.url),
    'utf8',
  )
  assert.match(shell, /label: 'Study'/)
  assert.match(shell, /label: 'Weekly Quiz'/)
  assert.match(shell, /label: 'Jeopardy'/)
  assert.match(shell, /label: 'AI Tutor'/)
  assert.match(shell, /label: 'Progress'/)
  const primary = shell.slice(
    shell.indexOf('const primaryNav'),
    shell.indexOf('const pathLabels'),
  )
  assert.equal(primary.includes('/settings'), false)
  assert.equal((primary.match(/label:/g) ?? []).length, 5)
})

test('generated practice saves do not send Attempt.source to the live API', () => {
  const practice = readFileSync(
    new URL('../pages/PracticeTestPage.tsx', import.meta.url),
    'utf8',
  )
  assert.equal(practice.includes("source: questionSource === 'bank'"), false)
})

test('OAuth error returns wait for the session check', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  assert.match(app, /errorReturn && !isLoading && !isAuthenticated/)
})
