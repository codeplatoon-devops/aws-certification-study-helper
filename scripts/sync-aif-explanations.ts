/**
 * Merge explanations.json rationale fields onto DynamoDB BankItem rows.
 *
 *   BANK_ITEM_TABLE_NAME=... node --experimental-strip-types scripts/sync-aif-explanations.ts
 *   node --experimental-strip-types scripts/sync-aif-explanations.ts --dry-run
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const explanationsPath = path.join(root, 'question-banks/validated/aif/explanations.json')
const dryRun = process.argv.includes('--dry-run')

async function main() {
  const table = process.env.BANK_ITEM_TABLE_NAME?.trim()
  if (!dryRun && !table) {
    throw new Error('Set BANK_ITEM_TABLE_NAME or pass --dry-run')
  }
  const parsed = JSON.parse(fs.readFileSync(explanationsPath, 'utf8')) as {
    items?: Record<string, { whyCorrect: string; wrongOptionReasons: Record<string, string> }>
  }
  const explanations = parsed.items ?? {}
  const client = table
    ? DynamoDBDocumentClient.from(new DynamoDBClient({}))
    : null
  let updated = 0
  for (const [id, entry] of Object.entries(explanations)) {
    if (dryRun) {
      updated += 1
      continue
    }
    await client!.send(
      new UpdateCommand({
        TableName: table,
        Key: { id },
        UpdateExpression:
          'SET whyCorrect = :why, wrongOptionReasonsJson = :wrong',
        ConditionExpression: 'attribute_exists(id)',
        ExpressionAttributeValues: {
          ':why': entry.whyCorrect,
          ':wrong': JSON.stringify(entry.wrongOptionReasons),
        },
      }),
    )
    updated += 1
  }
  console.log(dryRun ? `Would update ${updated} BankItem rows` : `Updated ${updated} BankItem rows`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})