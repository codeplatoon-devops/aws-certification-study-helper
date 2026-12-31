/**
 * In-memory DynamoDB stand-in for bank-review handler tests.
 * Supports the Get/Put/Query/Update shapes this Lambda actually sends.
 */

type Row = Record<string, unknown>

function commandInput(command: unknown): Record<string, unknown> {
  if (!command || typeof command !== 'object') return {}
  const record = command as { input?: Record<string, unknown> }
  return record.input ?? (command as Record<string, unknown>)
}

function commandName(command: unknown): string {
  return (command as { constructor?: { name?: string } }).constructor?.name ?? ''
}

function failCondition(): never {
  const error = new Error('The conditional request failed')
  Object.assign(error, { name: 'ConditionalCheckFailedException' })
  throw error
}

function attrName(
  token: string,
  names?: Record<string, string>,
): string {
  if (token.startsWith('#')) return names?.[token] ?? token.slice(1)
  return token
}

function asSet(value: unknown): Set<string> {
  if (value instanceof Set) return new Set([...value].map(String))
  if (Array.isArray(value)) return new Set(value.map(String))
  return new Set()
}

function evaluateCondition(
  item: Row | undefined,
  expression: string | undefined,
  names: Record<string, string> | undefined,
  values: Record<string, unknown> | undefined,
): boolean {
  if (!expression) return true
  const vals = values ?? {}
  const parts = splitTopLevelAnd(expression)
  for (const raw of parts) {
    const trimmed = stripParens(raw.trim())
    if (trimmed.startsWith('attribute_exists(')) {
      const attr = trimmed.slice('attribute_exists('.length, -1)
      if (!item || item[attr] === undefined) return false
      continue
    }
    if (trimmed.startsWith('attribute_not_exists(') && !trimmed.includes(' OR ')) {
      const attr = trimmed.slice('attribute_not_exists('.length, -1)
      if (item && item[attr] !== undefined) return false
      continue
    }
    const orNotExistsEq = trimmed.match(
      /^attribute_not_exists\((\w+)\)\s+OR\s+(\w+)\s*=\s*(:\w+)$/i,
    )
    if (orNotExistsEq) {
      if (item?.[orNotExistsEq[1]!] === undefined) continue
      if (item?.[orNotExistsEq[2]!] === vals[orNotExistsEq[3]!]) continue
      return false
    }
    const orNotExistsContains = trimmed.match(
      /^attribute_not_exists\((\w+)\)\s+OR\s+NOT contains\((\w+),\s*(:\w+)\)$/i,
    )
    if (orNotExistsContains) {
      if (item?.[orNotExistsContains[1]!] === undefined) continue
      const current = asSet(item?.[orNotExistsContains[2]!])
      if (!current.has(String(vals[orNotExistsContains[3]!]))) continue
      return false
    }
    const eq = trimmed.match(/^(#\w+|\w+)\s*=\s*(:\w+)$/i)
    if (eq) {
      const attr = attrName(eq[1]!, names)
      if (item?.[attr] !== vals[eq[2]!]) return false
      continue
    }
    throw new Error(`Unsupported memory condition: ${trimmed}`)
  }
  return true
}

function splitTopLevelAnd(expression: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  const tokens = expression.split(/(\s+AND\s+)/i)
  for (const token of tokens) {
    if (/^\s+AND\s+$/i.test(token) && depth === 0) {
      if (current.trim()) parts.push(current)
      current = ''
      continue
    }
    current += token
    depth += (token.match(/\(/g) ?? []).length
    depth -= (token.match(/\)/g) ?? []).length
  }
  if (current.trim()) parts.push(current)
  return parts
}

function stripParens(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return stripParens(trimmed.slice(1, -1))
  }
  return trimmed
}

function applyUpdate(
  item: Row,
  updateExpression: string,
  names: Record<string, string> | undefined,
  values: Record<string, unknown> | undefined,
): Row {
  const next = { ...item }
  const vals = values ?? {}
  const normalized = updateExpression.trim()
  const setMatch = normalized.match(
    /SET\s+([\s\S]+?)(?=\s+ADD\s+|\s+REMOVE\s+|$)/i,
  )
  const addMatch = normalized.match(/ADD\s+([\s\S]+?)(?=\s+REMOVE\s+|$)/i)
  const removeMatch = normalized.match(/REMOVE\s+([\s\S]+)$/i)
  if (setMatch) {
    const clauses = setMatch[1]!.split(/,(?![^(]*\))/).map((part) => part.trim())
    for (const clause of clauses) {
      const keep = clause.match(/^(\w+)\s*=\s*if_not_exists\((\w+),\s*(:\w+)\)$/)
      if (keep) {
        next[keep[1]!] = next[keep[2]!] ?? vals[keep[3]!]
        continue
      }
      const assign = clause.match(/^(#\w+|\w+)\s*=\s*(:\w+)$/)
      if (!assign) continue
      next[attrName(assign[1]!, names)] = vals[assign[2]!]
    }
  }
  if (addMatch) {
    for (const clause of addMatch[1]!.split(',').map((part) => part.trim())) {
      const add = clause.match(/^(#\w+|\w+)\s+(:\w+)$/)
      if (!add) continue
      const attr = attrName(add[1]!, names)
      const delta = vals[add[2]!]
      if (delta instanceof Set || Array.isArray(delta)) {
        const current = asSet(next[attr])
        for (const value of asSet(delta)) current.add(value)
        next[attr] = current
      } else {
        next[attr] = Number(next[attr] ?? 0) + Number(delta ?? 0)
      }
    }
  }
  if (removeMatch) {
    for (const field of removeMatch[1]!.split(',').map((part) => part.trim())) {
      delete next[attrName(field, names)]
    }
  }
  return next
}

export class MemoryBankReviewStore {
  tables = new Map<string, Map<string, Row>>()

  table(name: string): Map<string, Row> {
    const existing = this.tables.get(name)
    if (existing) return existing
    const created = new Map<string, Row>()
    this.tables.set(name, created)
    return created
  }

  putRow(tableName: string, row: Row): void {
    const id = String(row.id ?? '')
    if (!id) throw new Error('memory row needs an id')
    this.table(tableName).set(id, { ...row })
  }

  getRow(tableName: string, id: string): Row | undefined {
    const row = this.table(tableName).get(id)
    return row ? { ...row } : undefined
  }

  async send(command: unknown): Promise<Record<string, unknown>> {
    const name = commandName(command)
    const input = commandInput(command)
    const tableName = String(input.TableName ?? '')
    const names = input.ExpressionAttributeNames as
      | Record<string, string>
      | undefined
    const values = input.ExpressionAttributeValues as
      | Record<string, unknown>
      | undefined

    if (name === 'GetCommand') {
      const key = input.Key as { id?: string } | undefined
      const item = key?.id ? this.getRow(tableName, key.id) : undefined
      return { Item: item }
    }

    if (name === 'PutCommand') {
      const item = { ...(input.Item as Row) }
      const id = String(item.id ?? '')
      const existing = this.table(tableName).get(id)
      if (
        !evaluateCondition(
          existing,
          input.ConditionExpression as string | undefined,
          names,
          values,
        )
      ) {
        failCondition()
      }
      this.table(tableName).set(id, item)
      return {}
    }

    if (name === 'QueryCommand') {
      const cert = values?.[':cert']
      const status = values?.[':status']
      const rows = [...this.table(tableName).values()]
        .filter((row) => row.cert === cert && row.status === status)
        .sort((left, right) => String(left.id).localeCompare(String(right.id)))
      const startId =
        input.ExclusiveStartKey &&
        typeof input.ExclusiveStartKey === 'object' &&
        'id' in (input.ExclusiveStartKey as { id?: unknown })
          ? String((input.ExclusiveStartKey as { id: unknown }).id)
          : ''
      const start = startId
        ? rows.findIndex((row) => String(row.id) === startId) + 1
        : 0
      const limit = Number(input.Limit) > 0 ? Number(input.Limit) : rows.length
      const page = rows.slice(Math.max(0, start), Math.max(0, start) + limit)
      const last = page[page.length - 1]
      const hasMore = Math.max(0, start) + page.length < rows.length
      if (input.Select === 'COUNT') {
        return {
          Count: page.length,
          LastEvaluatedKey: hasMore && last ? { id: last.id } : undefined,
        }
      }
      return {
        Items: page.map((row) => ({ ...row })),
        LastEvaluatedKey: hasMore && last ? { id: last.id } : undefined,
      }
    }

    if (name === 'UpdateCommand') {
      const key = input.Key as { id?: string } | undefined
      const id = String(key?.id ?? '')
      const existing = this.table(tableName).get(id)
      if (
        !evaluateCondition(
          existing,
          input.ConditionExpression as string | undefined,
          names,
          values,
        )
      ) {
        failCondition()
      }
      if (!existing) failCondition()
      const next = applyUpdate(
        existing,
        String(input.UpdateExpression ?? ''),
        names,
        values,
      )
      this.table(tableName).set(id, next)
      return { Attributes: { ...next } }
    }

    throw new Error(`Unsupported memory command: ${name || 'unknown'}`)
  }
}

export function bankItemRow(input: {
  id: string
  cert?: 'clf' | 'aif'
  stem?: string
  status?: string
  currencyQuarantined?: boolean
  studentReportCount?: number
  permanentNumber?: number
}): Row {
  return {
    id: input.id,
    cert: input.cert ?? 'clf',
    stem: input.stem ?? `Which AWS service stores objects for ${input.id}?`,
    status: input.status ?? 'valid',
    optionsJson: JSON.stringify(['Amazon S3', 'Amazon EC2', 'Amazon VPC', 'AWS IAM']),
    correctIndexesJson: JSON.stringify([0]),
    explanationsJson: JSON.stringify(['S3 stores objects.']),
    tagsJson: JSON.stringify(['storage']),
    domainNumber: 3,
    notes: 'Spot-check. Source: https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html',
    sourceUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html',
    permanentNumber: input.permanentNumber,
    currencyQuarantined: input.currencyQuarantined === true,
    studentReportCount: input.studentReportCount ?? 0,
    missCount: 0,
    attemptCount: 0,
  }
}
