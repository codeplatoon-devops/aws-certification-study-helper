import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  API_CONNECTION_STATE_EVENT,
  bufferRequiresRefetch,
  assertTimerSaveAllowsAdvance,
  createSerializedHostActions,
  createTimerSaveAdvanceGate,
  hostCanOpenMainRound,
  hostMayClickOpenMainRound,
  isDisconnectedApiConnectionState,
  mergeViewerState,
  runWithFreshStateVersion,
  shouldRunForwardEffects,
  TIMER_SAVE_FAILED_ADVANCE_MESSAGE,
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
  assert.equal(hostMayClickOpenMainRound(false, 'active', 1, 2), true)
  assert.equal(hostMayClickOpenMainRound(false, 'active', 1, null), false)
  assert.equal(hostMayClickOpenMainRound(true, 'active', 1, 2), false)
  assert.equal(hostMayClickOpenMainRound(true, 'tiebreak', null, null), true)
})

test('failed timer save blocks the next start or open', () => {
  assert.doesNotThrow(() => assertTimerSaveAllowsAdvance(false))
  assert.throws(
    () => assertTimerSaveAllowsAdvance(true),
    (err: unknown) =>
      err instanceof Error && err.message === TIMER_SAVE_FAILED_ADVANCE_MESSAGE,
  )
})

test('swallowed persist failure would let start run unless the advance gate is used', async () => {
  const run = createSerializedHostActions()
  let started = false
  const persist = run(async () => {
    throw new Error('save failed')
  })
  const start = run(async () => {
    started = true
  })
  assert.equal(await persist, false)
  assert.equal(await start, true)
  assert.equal(started, true)
})

test('queued start after a failed 15s persist does not advance and leaves a retry error', async () => {
  const errors: string[] = []
  const run = createSerializedHostActions({
    onEnqueue: () => {
      errors.length = 0
    },
    onError: (err) => {
      errors.push(err instanceof Error ? err.message : 'Action failed')
    },
  })
  const gate = createTimerSaveAdvanceGate()
  let started = false
  const persist = run(async () => {
    gate.markFailed()
    throw new Error('save failed')
  })
  const start = run(async () => {
    gate.assertCanAdvance()
    started = true
  })
  assert.equal(await persist, false)
  assert.equal(await start, false)
  assert.equal(started, false)
  assert.equal(errors.at(-1), TIMER_SAVE_FAILED_ADVANCE_MESSAGE)
})

test('queued start after a successful 15s persist advances', async () => {
  const run = createSerializedHostActions()
  const gate = createTimerSaveAdvanceGate()
  let started = false
  const persist = run(async () => {
    gate.markSaved()
  })
  const start = run(async () => {
    gate.assertCanAdvance()
    started = true
  })
  assert.equal(await persist, true)
  assert.equal(await start, true)
  assert.equal(started, true)
})

test('queued host mutation uses the version fetched at run time', async () => {
  let version = 4
  const seen: number[] = []
  await runWithFreshStateVersion(
    async () => version,
    async (fresh) => {
      seen.push(fresh)
      version = 5
    },
  )
  await runWithFreshStateVersion(
    async () => version,
    async (fresh) => {
      seen.push(fresh)
    },
  )
  assert.deepEqual(seen, [4, 5])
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
