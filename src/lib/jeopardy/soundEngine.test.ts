import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playSoundOnContext, soundScriptFor } from './soundEngine.ts'

test('soundScriptFor returns specs for all host-facing effects', () => {
  for (const kind of [
    'boardFill',
    'clueOpen',
    'buzzIn',
    'timesUp',
    'correct',
    'wrong',
    'doubleJeopardy',
    'finalThinkPulse',
  ] as const) {
    assert.ok(soundScriptFor(kind).length > 0, kind)
  }
})

test('playSoundOnContext is a no-op when muted', () => {
  const calls: number[] = []
  const fakeCtx = {
    currentTime: 0,
    destination: {},
    createOscillator: () => {
      calls.push(1)
      return {
        type: 'sine',
        frequency: { value: 0 },
        connect: () => {},
        start: () => {},
        stop: () => {},
      }
    },
    createGain: () => ({
      gain: {
        value: 0,
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => {},
    }),
  } as unknown as AudioContext
  playSoundOnContext(fakeCtx, 'clueOpen', true)
  assert.equal(calls.length, 0)
})

test('playSoundOnContext schedules oscillators when unmuted', () => {
  let oscCount = 0
  const fakeCtx = {
    currentTime: 0,
    destination: {},
    createOscillator: () => {
      oscCount += 1
      return {
        type: 'sine',
        frequency: { value: 0 },
        connect: () => {},
        start: () => {},
        stop: () => {},
      }
    },
    createGain: () => ({
      gain: {
        value: 0,
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => {},
    }),
  } as unknown as AudioContext
  playSoundOnContext(fakeCtx, 'timesUp', false)
  assert.equal(oscCount, 3)
})