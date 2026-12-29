/**
 * Load Foxtrot roster rows. CSV columns: username,status
 *   node --experimental-strip-types scripts/load-weekly-quiz-roster.ts --file roster.csv
 */
import { readFileSync } from 'node:fs'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb'
import { FOXTROT_COHORT_ID, resultTtlEpoch } from '../shared/weeklyQuiz/constants.ts'

function arg(name: string): string {
  const index = process.argv.indexOf(name)
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1]
  throw new Error(`${name} is required`)
}

const table = process.env.COHORT_MEMBER_TABLE_NAME?.trim()
if (!table) throw new Error('COHORT_MEMBER_TABLE_NAME is required')
const file = arg('--file')
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-east-1' }))
const lines = readFileSync(file, 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean)
  .filter((line) => !line.toLowerCase().startsWith('username'))

let written = 0
for (const line of lines) {
  const [usernameRaw, statusRaw] = line.split(',').map((part) => part.trim())
  const username = usernameRaw?.toLowerCase()
  const status = statusRaw === 'withdrawn' ? 'withdrawn' : 'active'
  if (!username) continue
  await ddb.send(
    new PutCommand({
      TableName: table,
      Item: {
        id: `${FOXTROT_COHORT_ID}#${username}`,
        cohortId: FOXTROT_COHORT_ID,
        username,
        status,
        ttl: resultTtlEpoch(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        __typename: 'CohortMember',
      },
    }),
  )
  written += 1
}
console.log(JSON.stringify({ event: 'roster-loaded', written }))
