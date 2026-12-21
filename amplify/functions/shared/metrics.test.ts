import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildEmfRecord, emitMetric, METRIC_NAMESPACE } from './metrics.ts'

test('buildEmfRecord declares one metric under the Function dimension', () => {
  const record = buildEmfRecord('xai-study', 'TutorChatLatencyMs', 812, 'Milliseconds', 1_700_000_000_000)
  assert.deepEqual(record, {
    _aws: {
      Timestamp: 1_700_000_000_000,
      CloudWatchMetrics: [
        {
          Namespace: METRIC_NAMESPACE,
          Dimensions: [['Function']],
          Metrics: [{ Name: 'TutorChatLatencyMs', Unit: 'Milliseconds' }],
        },
      ],
    },
    Function: 'xai-study',
    TutorChatLatencyMs: 812,
  })
})

test('emitMetric writes one newline-terminated JSON line', () => {
  const lines: string[] = []
  emitMetric('pre-token-generation', 'StaffGroupOnStudent', 1, 'Count', (line) => lines.push(line))
  assert.equal(lines.length, 1)
  assert.ok(lines[0].endsWith('\n'))
  const parsed = JSON.parse(lines[0])
  assert.equal(parsed.StaffGroupOnStudent, 1)
  assert.equal(parsed.Function, 'pre-token-generation')
  assert.equal(parsed._aws.CloudWatchMetrics[0].Metrics[0].Unit, 'Count')
  assert.deepEqual(parsed._aws.CloudWatchMetrics[0].Dimensions, [['Function']])
})

test('emitMetric skips non-finite values and never throws', () => {
  const lines: string[] = []
  emitMetric('bank-review', 'BankDrawLatencyMs', Number.NaN, 'Milliseconds', (line) => lines.push(line))
  assert.equal(lines.length, 0)
  assert.doesNotThrow(() =>
    emitMetric('bank-review', 'CurrencyRejected', 1, 'Count', () => {
      throw new Error('stdout closed')
    }),
  )
})
