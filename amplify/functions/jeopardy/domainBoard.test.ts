import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildDomainBoard } from './domainBoard.ts'
import type { SessionRow } from './sessionModel.ts'
import { withMemory, seedLobbySession, seedValidBank } from './testHarness.ts'

const sessionBase: SessionRow = {
  id: 'session-1',
  hostSub: 'host-sub',
  cert: 'aif',
  status: 'active',
  phase: 'setup',
  stateVersion: 1,
  createdAt: new Date().toISOString(),
}

test('buildDomainBoard returns only exam domain columns (no Untagged)', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, sessionBase)
    seedValidBank(mem, {
      id: 'aif:aip.csv:1',
      cert: 'aif',
      stem: 'Stem',
      options: ['A', 'B'],
      correctIndexes: [0],
      multiSelect: false,
      explanations: [],
      tags: [],
      domainNumber: 1,
      status: 'valid',
    })
    seedValidBank(mem, {
      id: 'aif:untagged:2',
      cert: 'aif',
      stem: 'Untagged stem',
      options: ['A', 'B'],
      correctIndexes: [0],
      multiSelect: false,
      explanations: [],
      tags: [],
      domainNumber: null,
      status: 'valid',
    })
    const board = await buildDomainBoard(sessionBase)
    assert.ok(board.length >= 1)
    assert.equal(
      board.some((row) => row.domainNumber == null),
      false,
    )
    assert.equal(board.some((row) => row.label === 'Untagged'), false)
  })
})

test('buildDomainBoard skips currency-quarantined valid items', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, sessionBase)
    seedValidBank(mem, {
      id: 'aif:aip.csv:1',
      cert: 'aif',
      stem: 'Stem',
      options: ['A', 'B'],
      correctIndexes: [0],
      multiSelect: false,
      explanations: [],
      tags: [],
      domainNumber: 1,
      status: 'valid',
    })
    seedValidBank(mem, {
      id: 'aif:aip.csv:2',
      cert: 'aif',
      stem: 'Quarantined stem',
      options: ['A', 'B'],
      correctIndexes: [0],
      multiSelect: false,
      explanations: [],
      tags: [],
      domainNumber: 1,
      status: 'valid',
      currencyQuarantined: true,
    })
    const board = await buildDomainBoard(sessionBase)
    const domainOne = board.find((row) => row.domainNumber === 1)
    assert.equal(domainOne?.remaining, 1)
  })
})
