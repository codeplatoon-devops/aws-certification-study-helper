import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  API_CONNECTION_STATE_EVENT,
  bufferRequiresRefetch,
  hostCanOpenMainRound,
  isDisconnectedApiConnectionState,
  mergeViewerState,
  shouldRunForwardEffects,
} from './jeopardySync.ts'
import type { JeopardyViewerState } from './types.ts'

const baseState = (version: number, phase = 'open'): JeopardyViewerState => ({
  sessionId: 's1',
  cert: 'clf',
  status: 'active',
  phase,
  stateVersion: version,
  rosterLocked: true,
  tiebreakChoicePending: false,
  currentRound: 1,
  isHost: false,
  winners: [],
  round: null,
  myAnswer: null,
  mySubmissionStatus: 'waiting',
  standings: [],
})

test('buffered pings newer than snapshot force refetch', () => {
  assert.equal(
    bufferRequiresRefetch([{ sessionId: 's1', stateVersion: 4, phase: 'open', eventType: 'x' }], 3),
    true,
  )
  assert.equal(
    bufferRequiresRefetch([{ sessionId: 's1', stateVersion: 2, phase: 'open', eventType: 'x' }], 3),
    false,
  )
})

test('mergeViewerState never rolls back version', () => {
  const older = baseState(2)
  const newer = baseState(5, 'discuss')
  assert.equal(mergeViewerState(newer, older).stateVersion, 5)
  assert.equal(mergeViewerState(older, newer).stateVersion, 5)
})

test('forward effects only on live subscription updates after hydrate', () => {
  assert.equal(
    shouldRunForwardEffects(null, { stateVersion: 1, phase: 'open' }, {
      hydrated: true,
      reason: 'live',
    }),
    false,
  )
  assert.equal(
    shouldRunForwardEffects(
      { stateVersion: 1, phase: 'open' },
      { stateVersion: 2, phase: 'discuss' },
      { hydrated: true, reason: 'catch-up' },
    ),
    false,
  )
  assert.equal(
    shouldRunForwardEffects(
      { stateVersion: 1, phase: 'open' },
      { stateVersion: 2, phase: 'discuss' },
      { hydrated: false, reason: 'live' },
    ),
    false,
  )
  assert.equal(
    shouldRunForwardEffects(
      { stateVersion: 1, phase: 'open' },
      { stateVersion: 2, phase: 'discuss' },
      { hydrated: true, reason: 'live' },
    ),
    true,
  )
})

test('Hub connection state uses PascalCase event and disrupted states', () => {
  assert.equal(API_CONNECTION_STATE_EVENT, 'ConnectionStateChange')
  assert.equal(isDisconnectedApiConnectionState('Disconnected'), true)
  assert.equal(isDisconnectedApiConnectionState('Connecting'), true)
  assert.equal(isDisconnectedApiConnectionState('ConnectionDisrupted'), true)
  assert.equal(isDisconnectedApiConnectionState('ConnectionDisruptedPendingNetwork'), true)
  assert.equal(isDisconnectedApiConnectionState('Connected'), false)
})

test('allDry setup blocks Open round', () => {
  const pending = {
    ready: true,
    domain: 1,
    tier: 2,
    pointValue: 1,
  }
  assert.equal(
    hostCanOpenMainRound(true, 'active', 1, 0, false, pending, false),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(true, 'active', null, 0, false, pending, false),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(true, 'active', 1, null, false, pending, false),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(false, 'active', 1, 2, false, undefined, false),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(false, 'active', 1, 2, false, { ...pending, tier: 0 }, false),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(false, 'active', 1, 2, false, pending, false),
    true,
  )
  assert.equal(
    hostCanOpenMainRound(false, 'active', 1, 2, false, { ...pending, ready: false }, false),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(false, 'active', 1, 2, false, pending, true),
    false,
  )
  assert.equal(
    hostCanOpenMainRound(true, 'tiebreak', null, null, false, undefined, false),
    true,
  )
})

test('cursor would not advance on stale snapshot version', () => {
  const prior = { stateVersion: 5, phase: 'discuss' }
  const stale = baseState(3, 'open')
  const merged = mergeViewerState(baseState(5, 'discuss'), stale)
  assert.equal(merged.stateVersion, 5)
  const staleCursor = { stateVersion: stale.stateVersion, phase: stale.phase }
  const shouldAdvance = stale.stateVersion >= prior.stateVersion
  assert.equal(shouldAdvance, false)
})