import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  boardCellKey,
  boardHasPickableCell,
  displayDollarAmount,
  jeopardyBoardColumns,
  playedBoardCellKeysFromRounds,
} from './boardGrid.ts'

test('jeopardyBoardColumns orders $100 at top and $500 at bottom', () => {
  const columns = jeopardyBoardColumns(
    [{ domainNumber: 1, label: 'D1', remaining: 5 }],
    -1,
  )
  const cells = columns[0]!.cells
  assert.equal(cells[0]?.dollarValue, 100)
  assert.equal(cells[4]?.dollarValue, 500)
})

test('jeopardyBoardColumns marks played cells cleared and not pickable', () => {
  const played = new Set([boardCellKey(1, 3)])
  const columns = jeopardyBoardColumns(
    [{ domainNumber: 1, label: 'D1', remaining: 4 }],
    -1,
    played,
  )
  const cells = columns[0]!.cells
  assert.equal(cells[3]?.played, true)
  assert.equal(cells[3]?.cleared, true)
  assert.equal(cells[3]?.pickable, false)
  assert.equal(cells[1]?.pickable, true)
  assert.equal(cells[1]?.cleared, false)
})

test('playing a high tier does not clear unrelated tiers', () => {
  const played = new Set([boardCellKey(1, 4)])
  const columns = jeopardyBoardColumns(
    [{ domainNumber: 1, label: 'D1', remaining: 4 }],
    -1,
    played,
  )
  const cells = columns[0]!.cells
  assert.equal(cells[4]?.pickable, false)
  assert.equal(cells[3]?.pickable, true)
})

test('playedBoardCellKeysFromRounds reads tierIndex and boardDomainNumber', () => {
  const keys = playedBoardCellKeysFromRounds([
    {
      isTiebreaker: false,
      openedAt: '2025-01-01T00:00:00.000Z',
      boardDomainNumber: 2,
      tierIndex: 1,
    },
    { isTiebreaker: true, openedAt: '2025-01-01T00:00:00.000Z', tierIndex: 0 },
  ])
  assert.deepEqual(keys, ['2:1'])
})

test('boardHasPickableCell is false when every tier is cleared', () => {
  const played = new Set([
    boardCellKey(1, 0),
    boardCellKey(1, 1),
    boardCellKey(1, 2),
  ])
  const columns = jeopardyBoardColumns(
    [{ domainNumber: 1, label: 'D1', remaining: 0 }],
    -1,
    played,
  )
  assert.equal(boardHasPickableCell(columns), false)
})

test('displayDollarAmount doubles when pointValue is 2', () => {
  assert.equal(displayDollarAmount(300, 2), 600)
  assert.equal(displayDollarAmount(300, 1), 300)
})