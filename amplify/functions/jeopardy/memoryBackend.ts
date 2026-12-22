import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import { JEOPARDY_ROSTER_CAP } from '../../../shared/jeopardy/constants.ts'
import { roundStudentKey } from '../../../shared/jeopardy/roundKeys.ts'
import type {
  ParticipantRow,
  RoundRow,
  SessionRow,
  SubmissionRow,
  TournamentEntryRow,
  TournamentRow,
} from './sessionModel.ts'

type JoinCodeRow = { joinCode: string; sessionId: string; createdAt: string }

export class MemoryJeopardyBackend {
  sessions = new Map<string, SessionRow>()
  joinCodes = new Map<string, JoinCodeRow>()
  participants = new Map<string, ParticipantRow>()
  rounds = new Map<string, RoundRow>()
  submissions = new Map<string, SubmissionRow>()
  bankRows = new Map<string, Record<string, unknown>>()
  joinRates = new Map<string, { failedCount: number; windowStart: string }>()
  studentProfiles = new Map<string, { owner: string; preferredName: string; updatedAt: string }>()
  tournaments = new Map<string, TournamentRow>()
  tournamentEntries = new Map<string, TournamentEntryRow>()

  reset(): void {
    this.sessions.clear()
    this.joinCodes.clear()
    this.participants.clear()
    this.rounds.clear()
    this.submissions.clear()
    this.bankRows.clear()
    this.joinRates.clear()
    this.studentProfiles.clear()
    this.tournaments.clear()
    this.tournamentEntries.clear()
  }

  tournamentEntryKey(tournamentId: string, studentSub: string): string {
    return `${tournamentId}#${studentSub}`
  }

  participantKey(sessionId: string, studentSub: string): string {
    return `${sessionId}#${studentSub}`
  }

  roundKey(sessionId: string, roundNumber: number): string {
    return `${sessionId}#${roundNumber}`
  }

  submissionKey(sessionId: string, roundStudent: string): string {
    return `${sessionId}#${roundStudent}`
  }
}

let active: MemoryJeopardyBackend | null = null

export function installMemoryJeopardyBackend(
  backend: MemoryJeopardyBackend | null,
): void {
  active = backend
}

export function memoryJeopardyBackend(): MemoryJeopardyBackend | null {
  return active
}

function backend(): MemoryJeopardyBackend {
  if (!active) throw new Error('Memory Jeopardy backend is not active')
  return active
}

function attrName(token: string, names?: Record<string, string>): string {
  if (token.startsWith('#')) return names?.[token] ?? token.slice(1)
  return token
}

function evaluateCondition(
  item: Record<string, unknown> | undefined,
  expression: string | undefined,
  names: Record<string, string> | undefined,
  values: Record<string, unknown> | undefined,
): boolean {
  if (!expression) return true
  const vals = values ?? {}
  const parts = expression.split(/\s+AND\s+/i)
  for (const part of parts) {
    const trimmed = part.trim()
    if (trimmed.startsWith('attribute_exists(')) {
      const attr = trimmed.slice(17, -1)
      if (!item || item[attr] === undefined) return false
      continue
    }
    const orNotExistsBare = trimmed.match(
      /^attribute_not_exists\((\w+)\)\s+OR\s+(\w+)\s*<\s*(:\w+)$/i,
    )
    if (orNotExistsBare) {
      const attr = orNotExistsBare[2]!
      if (item?.[orNotExistsBare[1]!] === undefined) continue
      if (Number(item[attr]) < Number(vals[orNotExistsBare[3]!])) continue
      return false
    }
    if (trimmed.startsWith('attribute_not_exists(')) {
      const attr = trimmed.slice(21, -1)
      if (item && item[attr] !== undefined) return false
      continue
    }
    const neq = trimmed.match(/^(#\w+|\w+)\s*<>\s*(:\w+)$/i)
    if (neq) {
      const attr = attrName(neq[1]!, names)
      if (item?.[attr] === vals[neq[2]!]) return false
      continue
    }
    const orNotExistsEq = trimmed.match(
      /^attribute_not_exists\((\w+)\)\s+OR\s+(\w+)\s*=\s*(:\w+)$/i,
    )
    if (orNotExistsEq) {
      if (item?.[orNotExistsEq[1]!] === undefined) continue
      const attr = orNotExistsEq[2]!
      if (item[attr] === vals[orNotExistsEq[3]!]) continue
      return false
    }
    const parenOrLtAttr = trimmed.match(
      /^\(attribute_not_exists\((\w+)\)\s+OR\s+(\w+)\s*<\s*(\w+)\)$/i,
    )
    if (parenOrLtAttr) {
      if (item?.[parenOrLtAttr[1]!] === undefined) continue
      const left = Number(item[parenOrLtAttr[2]!] ?? 0)
      const right = Number(item[parenOrLtAttr[3]!] ?? 0)
      if (left < right) continue
      return false
    }
    const eq = trimmed.match(/^(#\w+|\w+)\s*=\s*(:\w+)$/i)
    if (eq) {
      const attr = attrName(eq[1]!, names)
      if (item?.[attr] !== vals[eq[2]!]) return false
      continue
    }
    const lt = trimmed.match(/^(#\w+|\w+)\s*<\s*(:\w+)$/i)
    if (lt) {
      const attr = attrName(lt[1]!, names)
      const bound = Number(vals[lt[2]!])
      const current = item?.[attr]
      if (current != null && Number(current) >= bound) return false
      continue
    }
    const ge = trimmed.match(/^(#\w+|\w+)\s*>=\s*(:\w+)$/i)
    if (ge) {
      const attr = attrName(ge[1]!, names)
      const bound = Number(vals[ge[2]!])
      if (Number(item?.[attr] ?? 0) < bound) return false
      continue
    }
    const orNotExists = trimmed.match(
      /^\(attribute_not_exists\((\w+)\) OR (\w+)\s*<\s*(:\w+)\)$/i,
    )
    if (orNotExists) {
      const attr = orNotExists[2]!
      if (item?.[orNotExists[1]!] === undefined) continue
      if (Number(item[attr]) < Number(vals[orNotExists[3]!])) continue
      return false
    }
    throw new Error(`Unsupported condition in memory backend: ${trimmed}`)
  }
  return true
}

function applySessionUpdate(
  item: SessionRow,
  updateExpression: string,
  values: Record<string, unknown> | undefined,
  names?: Record<string, string>,
): SessionRow {
  const next = { ...item } as Record<string, unknown>
  const vals = values ?? {}
  if (updateExpression.includes('stateVersion = stateVersion + :inc')) {
    next.stateVersion = Number(next.stateVersion ?? 0) + Number(vals[':inc'] ?? 1)
  }
  const [setPart, removePart = ''] = updateExpression
    .replace(/^SET\s+/i, '')
    .split(/\s+REMOVE\s+/i)
  for (const clause of (setPart ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const named = clause.match(/^(#\w+)\s*=\s*(:\w+)$/i)
    if (named) {
      const field = names?.[named[1]!] ?? named[1]!.slice(1)
      next[field] = vals[named[2]!]
      continue
    }
    const plain = clause.match(/^(\w+)\s*=\s*(:\w+)$/i)
    if (plain) {
      next[plain[1]!] = vals[plain[2]!]
    }
    if (clause.includes('stateVersion = :next')) {
      next.stateVersion = vals[':next']
    }
    if (clause.includes('stateVersion = :v')) {
      next.stateVersion = vals[':v']
    }
    if (clause.includes('rosterCount = rosterCount + :one')) {
      next.rosterCount = Number(next.rosterCount ?? 0) + 1
    }
    if (clause.includes('rosterCount = if_not_exists(rosterCount, :zero) + :one')) {
      next.rosterCount = Number(next.rosterCount ?? vals[':zero'] ?? 0) + Number(vals[':one'] ?? 1)
    }
  }
  for (const field of removePart.split(',').map((s) => s.trim()).filter(Boolean)) {
    delete next[field]
  }
  return next as SessionRow
}

function expressionText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function usedExpressionTokens(...expressions: Array<string | undefined>): Set<string> {
  const used = new Set<string>()
  for (const expression of expressions) {
    if (!expression) continue
    for (const match of expression.matchAll(/[:#][A-Za-z][A-Za-z0-9_]*/g)) {
      used.add(match[0]!)
    }
  }
  return used
}

function assertNoUnusedExpressionFields(
  values: Record<string, unknown> | undefined,
  names: Record<string, string> | undefined,
  ...expressions: Array<string | undefined>
): void {
  const used = usedExpressionTokens(...expressions)
  for (const key of Object.keys(values ?? {})) {
    if (!used.has(key)) {
      throw new Error(`Unused ExpressionAttributeValues: ${key}`)
    }
  }
  for (const key of Object.keys(names ?? {})) {
    if (!used.has(key)) {
      throw new Error(`Unused ExpressionAttributeNames: ${key}`)
    }
  }
}

function throwMemoryTransactionCanceled(
  failedIndex: number,
  itemCount: number,
): never {
  const reasons = Array.from({ length: itemCount }, (_, index) => ({
    Code: index === failedIndex ? 'ConditionalCheckFailed' : 'None',
  }))
  const error = new Error('Transaction cancelled')
  Object.assign(error, {
    name: 'TransactionCanceledException',
    CancellationReasons: reasons,
  })
  throw error
}

export async function memoryTransact(
  input: TransactWriteCommandInput,
): Promise<void> {
  const mem = backend()
  const items = input.TransactItems ?? []
  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex]!
    const op =
      ('ConditionCheck' in item && item.ConditionCheck) ||
      ('Update' in item && item.Update) ||
      ('Put' in item && item.Put) ||
      ('Delete' in item && item.Delete) ||
      null
    if (!op) continue
    assertNoUnusedExpressionFields(
      op.ExpressionAttributeValues as Record<string, unknown> | undefined,
      op.ExpressionAttributeNames,
      expressionText(op.ConditionExpression),
      expressionText(
        'UpdateExpression' in op ? op.UpdateExpression : undefined,
      ),
    )
  }
  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex]!
    if ('ConditionCheck' in item && item.ConditionCheck) {
      const check = item.ConditionCheck
      const key = check.Key as Record<string, string>
      let row: Record<string, unknown> | undefined
      if (check.TableName?.includes('Session') && key.id) {
        row = mem.sessions.get(key.id) as unknown as Record<string, unknown>
      } else if (check.TableName?.includes('Participant')) {
        row = mem.participants.get(
          mem.participantKey(key.sessionId, key.studentSub),
        ) as unknown as Record<string, unknown>
      }
      if (
        !evaluateCondition(
          row,
          check.ConditionExpression,
          check.ExpressionAttributeNames,
          check.ExpressionAttributeValues,
        )
      ) {
        throwMemoryTransactionCanceled(itemIndex, items.length)
      }
    }
    if ('Update' in item && item.Update?.ConditionExpression) {
      const update = item.Update
      const key = update.Key as Record<string, string | number>
      let row: Record<string, unknown> | undefined
      if (update.TableName?.includes('Session') && key.id) {
        row = mem.sessions.get(String(key.id)) as unknown as Record<string, unknown>
      } else if (update.TableName?.includes('Round')) {
        row = mem.rounds.get(
          mem.roundKey(String(key.sessionId), Number(key.roundNumber)),
        ) as unknown as Record<string, unknown>
      } else if (update.TableName?.includes('Participant')) {
        row = mem.participants.get(
          mem.participantKey(String(key.sessionId), String(key.studentSub)),
        ) as unknown as Record<string, unknown>
      } else if (update.TableName?.includes('Tournament') && key.id) {
        row = mem.tournaments.get(String(key.id)) as unknown as Record<string, unknown>
      }
      if (
        !evaluateCondition(
          row,
          update.ConditionExpression,
          update.ExpressionAttributeNames,
          update.ExpressionAttributeValues,
        )
      ) {
        throwMemoryTransactionCanceled(itemIndex, items.length)
      }
    }
    if ('Put' in item && item.Put) {
      const put = item.Put
      const row = put.Item as Record<string, unknown>
      let existing: Record<string, unknown> | undefined
      if (put.TableName?.includes('Round')) {
        existing = mem.rounds.get(
          mem.roundKey(String(row.sessionId), Number(row.roundNumber)),
        ) as unknown as Record<string, unknown>
      } else if (put.TableName?.includes('Participant')) {
        existing = mem.participants.get(
          mem.participantKey(String(row.sessionId), String(row.studentSub)),
        ) as unknown as Record<string, unknown>
      } else if (put.TableName?.includes('Submission')) {
        existing = mem.submissions.get(
          mem.submissionKey(String(row.sessionId), String(row.roundStudent)),
        ) as unknown as Record<string, unknown>
      }
      if (put.TableName?.includes('JoinCode') && row.joinCode) {
        existing = mem.joinCodes.get(String(row.joinCode)) as unknown as Record<
          string,
          unknown
        >
      } else if (put.TableName?.includes('Session') && row.id) {
        existing = mem.sessions.get(String(row.id)) as unknown as Record<string, unknown>
      } else if (
        put.TableName?.includes('TournamentEntry') &&
        row.tournamentId &&
        row.studentSub
      ) {
        existing = mem.tournamentEntries.get(
          mem.tournamentEntryKey(String(row.tournamentId), String(row.studentSub)),
        ) as unknown as Record<string, unknown>
      }
      if (put.ConditionExpression) {
        if (
          !evaluateCondition(
            existing,
            put.ConditionExpression,
            put.ExpressionAttributeNames,
            put.ExpressionAttributeValues,
          )
        ) {
          throwMemoryTransactionCanceled(itemIndex, items.length)
        }
      }
    }
  }
  for (const item of items) {
    if ('Put' in item && item.Put) {
      const put = item.Put
      const row = put.Item as Record<string, unknown>
      if (put.TableName?.includes('JoinCode')) {
        mem.joinCodes.set(String(row.joinCode), row as JoinCodeRow)
      } else if (put.TableName?.includes('Participant')) {
        mem.participants.set(
          mem.participantKey(String(row.sessionId), String(row.studentSub)),
          row as ParticipantRow,
        )
      } else if (put.TableName?.includes('Round')) {
        mem.rounds.set(
          mem.roundKey(String(row.sessionId), Number(row.roundNumber)),
          row as RoundRow,
        )
      } else if (put.TableName?.includes('Submission')) {
        mem.submissions.set(
          mem.submissionKey(String(row.sessionId), String(row.roundStudent)),
          row as SubmissionRow,
        )
      } else if (put.TableName?.includes('Session')) {
        mem.sessions.set(String(row.id), row as SessionRow)
      } else if (
        put.TableName?.includes('TournamentEntry') &&
        row.tournamentId &&
        row.studentSub
      ) {
        mem.tournamentEntries.set(
          mem.tournamentEntryKey(String(row.tournamentId), String(row.studentSub)),
          row as TournamentEntryRow,
        )
      }
    }
    if ('Update' in item && item.Update) {
      const update = item.Update
      const key = update.Key as Record<string, string | number>
      if (update.TableName?.includes('Session') && key.id) {
        const current = mem.sessions.get(String(key.id))
        if (!current) throw new Error('Session missing')
        mem.sessions.set(
          String(key.id),
          applySessionUpdate(
            current,
            update.UpdateExpression ?? '',
            update.ExpressionAttributeValues,
            update.ExpressionAttributeNames,
          ),
        )
      } else if (update.TableName?.includes('Round')) {
        const rk = mem.roundKey(String(key.sessionId), Number(key.roundNumber))
        const current = mem.rounds.get(rk)
        if (!current) throw new Error('Round missing')
        const next = { ...current }
        const values = update.ExpressionAttributeValues ?? {}
        if (update.UpdateExpression?.includes('#phase = :reveal')) {
          next.phase = 'reveal'
          next.voided = Boolean(values[':voided'])
          next.revealedAt = String(values[':now'])
        }
        if (update.UpdateExpression?.includes('#phase = :discuss')) {
          next.phase = 'discuss'
          next.lockedAt = String(values[':now'])
        }
        if (update.UpdateExpression?.includes('voteCountsJson')) {
          next.voteCountsJson = String(values[':votes'])
        }
        if (update.UpdateExpression?.includes('reviewFlagJson')) {
          next.reviewFlagJson = String(values[':flag'])
        }
        if (update.UpdateExpression?.includes('roundEndsAt')) {
          next.roundEndsAt = String(values[':ends'])
        }
        mem.rounds.set(rk, next)
      } else if (update.TableName?.includes('Participant')) {
        const pk = mem.participantKey(String(key.sessionId), String(key.studentSub))
        const current = mem.participants.get(pk)
        if (!current) throw new Error('Participant missing')
        const values = update.ExpressionAttributeValues ?? {}
        if (update.UpdateExpression?.includes('displayName')) {
          mem.participants.set(pk, {
            ...current,
            displayName: String(values[':name']),
            hidden: Boolean(values[':hidden']),
          })
        } else {
          mem.participants.set(pk, {
            ...current,
            score: Number(values[':score']),
            currentStreak: Number(values[':streak']),
            bestStreak: Number(values[':best']),
            lastGradedRound: Number(values[':round']),
            lastRoundDelta: Number(values[':delta']),
          })
        }
      } else if (update.TableName?.includes('Tournament') && key.id) {
        const current = mem.tournaments.get(String(key.id))
        if (!current) throw new Error('Tournament missing')
        const next: TournamentRow = { ...current }
        const values = update.ExpressionAttributeValues ?? {}
        const names = update.ExpressionAttributeNames ?? {}
        const expr = update.UpdateExpression ?? ''
        if (expr.includes('heatRoomsOpened = if_not_exists')) {
          next.heatRoomsOpened = (next.heatRoomsOpened ?? 0) + 1
        } else if (expr.includes('heatRoomsOpened = heatRoomsOpened -')) {
          next.heatRoomsOpened = Math.max(0, (next.heatRoomsOpened ?? 0) - 1)
        }
        if (expr.includes('finalsSessionId')) {
          next.finalsSessionId = String(values[':sid'])
          if (names['#status'] && values[':finals']) {
            next.status = String(values[':finals']) as TournamentRow['status']
          }
        }
        if (expr.includes('championSubsJson')) {
          next.championSubsJson = String(values[':champions'])
          next.status = 'finished'
        }
        next.stateVersion = (next.stateVersion ?? 0) + 1
        if (values[':now']) next.updatedAt = String(values[':now'])
        mem.tournaments.set(String(key.id), next)
      }
    }
    if ('Delete' in item && item.Delete) {
      const del = item.Delete
      const key = del.Key as { joinCode?: string }
      if (key.joinCode) mem.joinCodes.delete(key.joinCode)
    }
  }
}

export async function memoryGetSession(id: string): Promise<SessionRow | null> {
  if (id.startsWith('join-rate:')) {
    const rate = backend().joinRates.get(id)
    if (!rate) return null
    return null
  }
  return backend().sessions.get(id) ?? null
}

export async function memoryPutSession(item: SessionRow): Promise<void> {
  backend().sessions.set(item.id, item)
}

export async function memoryGetJoinCodeMapping(
  joinCode: string,
): Promise<{ sessionId: string } | null> {
  const row = backend().joinCodes.get(joinCode)
  return row ? { sessionId: row.sessionId } : null
}

export async function memoryGetParticipant(
  sessionId: string,
  studentSub: string,
): Promise<ParticipantRow | null> {
  return (
    backend().participants.get(backend().participantKey(sessionId, studentSub)) ??
    null
  )
}

export async function memoryListParticipants(
  sessionId: string,
): Promise<ParticipantRow[]> {
  return [...backend().participants.values()].filter(
    (row) => row.sessionId === sessionId,
  )
}

export async function memoryPutParticipant(row: ParticipantRow): Promise<void> {
  backend().participants.set(
    backend().participantKey(row.sessionId, row.studentSub),
    row,
  )
}

export async function memoryGetRound(
  sessionId: string,
  roundNumber: number,
): Promise<RoundRow | null> {
  return backend().rounds.get(backend().roundKey(sessionId, roundNumber)) ?? null
}

export async function memoryPutRound(row: RoundRow): Promise<void> {
  backend().rounds.set(backend().roundKey(row.sessionId, row.roundNumber), row)
}

export async function memoryListRounds(sessionId: string): Promise<RoundRow[]> {
  return [...backend().rounds.values()].filter(
    (row) => row.sessionId === sessionId,
  )
}

export async function memoryGetSubmission(
  sessionId: string,
  roundNumber: number,
  studentSub: string,
): Promise<SubmissionRow | null> {
  return (
    backend().submissions.get(
      backend().submissionKey(sessionId, roundStudentKey(roundNumber, studentSub)),
    ) ?? null
  )
}

export async function memoryQuerySubmissionsForRound(
  sessionId: string,
  roundNumber: number,
): Promise<SubmissionRow[]> {
  const prefix = `${String(roundNumber).padStart(4, '0')}#`
  return [...backend().submissions.values()].filter(
    (row) =>
      row.sessionId === sessionId && row.roundStudent.startsWith(prefix),
  )
}

export async function memoryQuerySubmissionsForStudent(
  sessionId: string,
  studentSub: string,
): Promise<SubmissionRow[]> {
  const prefix = `${studentSub}#`
  return [...backend().submissions.values()].filter(
    (row) =>
      row.sessionId === sessionId && row.studentRound.startsWith(prefix),
  )
}

export async function memoryQueryValidBankRows(
  cert: 'clf' | 'aif',
): Promise<Record<string, unknown>[]> {
  return [...backend().bankRows.values()].filter((row) => row.cert === cert)
}

export async function memoryGetBankRow(
  id: string,
): Promise<Record<string, unknown> | null> {
  return backend().bankRows.get(id) ?? null
}

export async function memoryUpdateBankRow(
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const existing = backend().bankRows.get(id)
  if (!existing) throw new Error('Bank item missing')
  backend().bankRows.set(id, { ...existing, ...patch })
}

export async function memoryIncrementFailedJoin(
  studentSub: string,
  nowMs: number,
): Promise<{ failedCount: number; windowStart: string }> {
  const { JOIN_RATE_LIMIT_WINDOW_MS } = await import(
    '../../../shared/jeopardy/constants.ts'
  )
  const key = `join-rate:${studentSub}`
  const existing = backend().joinRates.get(key)
  const inWindow =
    existing != null &&
    nowMs - Date.parse(existing.windowStart) < JOIN_RATE_LIMIT_WINDOW_MS
  const next = inWindow
    ? {
        failedCount: existing.failedCount + 1,
        windowStart: existing.windowStart,
      }
    : { failedCount: 1, windowStart: new Date(nowMs).toISOString() }
  backend().joinRates.set(key, next)
  return next
}

export async function memoryUpdateJoinRate(
  studentSub: string,
  failedCount: number,
  windowStart: string,
): Promise<void> {
  backend().joinRates.set(`join-rate:${studentSub}`, { failedCount, windowStart })
}

export async function memoryGetJoinRate(
  studentSub: string,
): Promise<{ failedCount: number; windowStart: string } | null> {
  return backend().joinRates.get(`join-rate:${studentSub}`) ?? null
}

export async function memoryUpdateParticipantSeen(
  sessionId: string,
  studentSub: string,
  at: string,
): Promise<void> {
  const row = await memoryGetParticipant(sessionId, studentSub)
  if (!row) return
  await memoryPutParticipant({ ...row, lastSeenAt: at })
}

export async function memoryGetTournament(
  id: string,
): Promise<TournamentRow | null> {
  return backend().tournaments.get(id) ?? null
}

export async function memoryPutTournament(row: TournamentRow): Promise<void> {
  backend().tournaments.set(row.id, row)
}

export async function memoryGetTournamentEntry(
  tournamentId: string,
  studentSub: string,
): Promise<TournamentEntryRow | null> {
  return (
    backend().tournamentEntries.get(
      backend().tournamentEntryKey(tournamentId, studentSub),
    ) ?? null
  )
}

export async function memoryPutTournamentEntry(
  row: TournamentEntryRow,
): Promise<void> {
  backend().tournamentEntries.set(
    backend().tournamentEntryKey(row.tournamentId, row.studentSub),
    row,
  )
}

export async function memoryListTournamentEntries(
  tournamentId: string,
): Promise<TournamentEntryRow[]> {
  return [...backend().tournamentEntries.values()].filter(
    (row) => row.tournamentId === tournamentId,
  )
}

export async function memoryListSessionsByTournamentId(
  tournamentId: string,
): Promise<SessionRow[]> {
  return [...backend().sessions.values()].filter(
    (row) => row.tournamentId === tournamentId,
  )
}

export async function memoryGetStudentProfilePreferredName(
  owners: readonly string[],
): Promise<string | null> {
  const ownerSet = new Set(owners)
  const matches = [...backend().studentProfiles.values()]
    .filter((row) => ownerSet.has(row.owner))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  for (const row of matches) {
    const name = row.preferredName.trim()
    if (name) return name
  }
  return null
}

export { JEOPARDY_ROSTER_CAP }