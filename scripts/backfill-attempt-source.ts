/**
 * Backfill Attempt.source from payloadJson. Dry-run by default.
 *
 *   node --experimental-strip-types scripts/backfill-attempt-source.ts
 *   AWS_PROFILE=codeplatoon ATTEMPT_TABLE_NAME=... node --experimental-strip-types scripts/backfill-attempt-source.ts --write
 *
 * Running --write against production is a senior deploy step.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  ScanCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { attemptSource } from '../shared/readiness.ts'

const write = process.argv.includes('--write')
const table = process.env.ATTEMPT_TABLE_NAME?.trim()
if (!table) throw new Error('Set ATTEMPT_TABLE_NAME')

const client = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' }),
)

let start: Record<string, unknown> | undefined
let scanned = 0
let updated = 0
do {
  const page = await client.send(
    new ScanCommand({
      TableName: table,
      ProjectionExpression: 'id, payloadJson, #source',
      ExpressionAttributeNames: { '#source': 'source' },
      ExclusiveStartKey: start,
    }),
  )
  for (const item of page.Items ?? []) {
    scanned += 1
    const next = attemptSource(
      typeof item.payloadJson === 'string' ? item.payloadJson : null,
    )
    if (item.source === next) continue
    updated += 1
    if (!write) continue
    await client.send(
      new UpdateCommand({
        TableName: table,
        Key: { id: item.id },
        UpdateExpression: 'SET #source = :source',
        ExpressionAttributeNames: { '#source': 'source' },
        ExpressionAttributeValues: { ':source': next },
      }),
    )
  }
  start = page.LastEvaluatedKey
} while (start)

console.log(
  JSON.stringify({ table, scanned, updated, write }, null, 2),
)
