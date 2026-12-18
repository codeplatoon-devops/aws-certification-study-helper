import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CLASS_LIBRARY_EMPTY_MESSAGE,
  canPublishClassLibrary,
  rowsForClassLibrary,
  rowsForPersonalMaterials,
} from './classLibrary.ts'

test('students cannot publish the class library', () => {
  assert.equal(canPublishClassLibrary(null), false)
  assert.equal(canPublishClassLibrary({ groups: [] }), false)
  assert.equal(canPublishClassLibrary({ groups: ['students'] }), false)
  assert.equal(canPublishClassLibrary({ groups: ['cohort-reports'] }), false)
  assert.equal(canPublishClassLibrary({ groups: ['bank-reviewers'] }), true)
})

test('class library rows stay separate from private uploads', () => {
  const rows = [
    {
      id: 'personal',
      s3Key: 'private/materials/student-1/notes.pdf',
      filename: 'notes.pdf',
    },
    {
      id: 'shared',
      s3Key: 'class-library/staff-1/notes.pdf',
      filename: 'notes.pdf',
    },
    {
      id: 'other-shared',
      s3Key: 'class-library/staff-1/guide.pdf',
      filename: 'guide.pdf',
    },
  ]
  assert.deepEqual(
    rowsForPersonalMaterials(rows).map((row) => row.id),
    ['personal'],
  )
  assert.deepEqual(
    rowsForClassLibrary(rows).map((row) => row.id),
    ['shared', 'other-shared'],
  )
})

test('the class library empty state does not invent a published pack', () => {
  assert.equal(CLASS_LIBRARY_EMPTY_MESSAGE, 'No shared class materials yet.')
  assert.equal(CLASS_LIBRARY_EMPTY_MESSAGE.includes('upload:course'), false)
})
