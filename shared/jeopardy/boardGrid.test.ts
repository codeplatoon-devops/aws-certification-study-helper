import assert from 'node:assert/strict'
import { test } from 'node:test'
import { displayDollarAmount, jeopardyBoardColumns } from './boardGrid.ts'

test('jeopardyBoardColumns marks tiers from remaining count', () => {
  const columns = jeopardyBoardColumns(
    [{ domainNumber: 1, label: 'D1', remaining: 2 }],
    -1,
  )
  const cells = columns[0]!.cells
  assert.equal(cells[0]?.available, true)
  assert.equal(cells[1]?.available, true)
  assert.equal(cells[2]?.available, false)
  assert.equal(cells[4]?.dollarValue, 500)
})

test('displayDollarAmount doubles when pointValue is 2', () => {
  assert.equal(displayDollarAmount(300, 2), 600)
  assert.equal(displayDollarAmount(300, 1), 300)
})