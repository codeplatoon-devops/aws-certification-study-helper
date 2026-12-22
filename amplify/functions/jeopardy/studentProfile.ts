import { attemptOwner, type BankIdentity } from '../../../shared/bankReview.ts'
import { normalizeBankIdentity } from '../../../shared/jeopardy/identityClaims.ts'
import { usablePersonName } from '../../../shared/personName.ts'
import { ScanCommand } from '@aws-sdk/lib-dynamodb'
import { studentProfileTableName } from './env.ts'
import {
  memoryGetStudentProfilePreferredName,
  memoryJeopardyBackend,
} from './memoryBackend.ts'
import { client } from './repo.ts'

function profileOwnerCandidates(
  identity: BankIdentity | null | undefined,
): string[] {
  const normalized = normalizeBankIdentity(identity)
  const owners = new Set<string>()
  const composite = attemptOwner(normalized ?? {})
  if (composite) owners.add(composite)
  const sub = normalized?.sub?.trim()
  if (sub) owners.add(sub)
  const username = normalized?.username?.trim()
  if (username) owners.add(username)
  return [...owners]
}

export async function getStudentProfilePreferredName(
  identity: BankIdentity | null | undefined,
): Promise<string | null> {
  const owners = profileOwnerCandidates(identity)
  if (!owners.length) return null
  if (memoryJeopardyBackend()) {
    return memoryGetStudentProfilePreferredName(owners)
  }
  for (const owner of owners) {
    const page = await client.send(
      new ScanCommand({
        TableName: studentProfileTableName(),
        FilterExpression: '#owner = :owner',
        ExpressionAttributeNames: { '#owner': 'owner' },
        ExpressionAttributeValues: { ':owner': owner },
        ProjectionExpression: 'preferredName, updatedAt',
        Limit: 5,
      }),
    )
    const rows = [...(page.Items ?? [])].sort((a, b) =>
      String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
    )
    for (const row of rows) {
      const preferred = usablePersonName(
        typeof row.preferredName === 'string' ? row.preferredName : '',
      )
      if (preferred) return preferred
    }
  }
  return null
}