import type { SessionPhase, SessionStatus } from '../../../shared/jeopardy/constants.ts'
import type { StudentBankQuestion } from '../../../shared/bankReview.ts'
import type { RoundKeyJson } from '../../../shared/jeopardy/graderBridge.ts'
import { parseSubList } from '../../../shared/jeopardy/auth.ts'

export type RoomRole = 'standalone' | 'heat' | 'finals'

export type SessionRow = {
  id: string
  joinCode?: string
  hostSub: string
  coHostSubsJson?: string
  cert: 'clf' | 'aif'
  tournamentId?: string
  roomRole?: RoomRole
  roomLabel?: string
  taSub?: string
  deckSeed?: string
  deckMode?: 'mirrored' | 'distinct' | 'shared'
  finalistSubsJson?: string
  status: SessionStatus
  phase: SessionPhase
  rosterLockedAt?: string
  currentRound?: number
  usedBankItemIdsJson?: string
  pendingDomainNumber?: number
  pendingTierIndex?: number
  pendingPointValue?: number
  tiebreakSubsJson?: string
  tiebreakChoicePending?: boolean
  winnerSubsJson?: string
  stateVersion: number
  rosterCount?: number
  pendingRoundSetupAt?: string
  timerEnabled?: boolean
  timerDurationSec?: number
  createdAt: string
  finishedAt?: string
}

export type ParticipantRow = {
  sessionId: string
  studentSub: string
  displayName: string
  hidden?: boolean
  score: number
  currentStreak: number
  bestStreak: number
  lastGradedRound?: number
  lastRoundDelta?: number
  joinedAt: string
  lastSeenAt?: string
}

export type RoundRow = {
  sessionId: string
  roundNumber: number
  domainNumber?: number
  /** Host board column when the round was opened. */
  boardDomainNumber?: number
  tierIndex?: number
  pointValue: number
  clueValue?: number
  isTiebreaker: boolean
  eligibleSubsJson?: string
  bankItemId?: string
  questionJson?: string
  keyJson?: string
  phase?: 'open' | 'discuss' | 'reveal'
  voteCountsJson?: string
  voided?: boolean
  openedAt?: string
  lockedAt?: string
  revealedAt?: string
  roundEndsAt?: string
  reviewFlagJson?: string
}

export type SubmissionRow = {
  sessionId: string
  roundStudent: string
  studentRound: string
  answerJson?: string
  submittedAt?: string
  correct?: boolean
  pointsAwarded?: number
  credited?: boolean
}

export function usedBankIds(session: SessionRow): string[] {
  if (!session.usedBankItemIdsJson) return []
  try {
    const parsed = JSON.parse(session.usedBankItemIdsJson) as unknown
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

export function coHosts(session: SessionRow): string[] {
  return parseSubList(session.coHostSubsJson)
}

export function tiebreakSubs(session: SessionRow): string[] {
  return parseSubList(session.tiebreakSubsJson)
}

export function winnerSubs(session: SessionRow): string[] {
  return parseSubList(session.winnerSubsJson)
}

export function finalistSubs(session: SessionRow): string[] {
  return parseSubList(session.finalistSubsJson)
}

export function roomRole(session: SessionRow): RoomRole {
  return session.roomRole ?? 'standalone'
}

export function parseQuestionJson(raw?: string): StudentBankQuestion | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as StudentBankQuestion
  } catch {
    return null
  }
}

export function parseKeyJson(raw?: string): RoundKeyJson | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as RoundKeyJson
  } catch {
    return null
  }
}

export function joinRateId(studentSub: string): string {
  return `join-rate:${studentSub}`
}

export type TournamentStatus =
  | 'draft'
  | 'heats'
  | 'grading'
  | 'finals'
  | 'finished'

export type TournamentRow = {
  id: string
  title: string
  cert: 'clf' | 'aif'
  leadHostSub: string
  coHostSubsJson?: string
  status: TournamentStatus
  roomCount: number
  heatRoomsOpened?: number
  advancePerRoom: number
  deckMode: 'mirrored' | 'distinct' | 'shared'
  finalsScoreMode: 'reset'
  spectatorMode: 'live'
  finalsSessionId?: string
  finalistSubsJson?: string
  championSubsJson?: string
  deckSeed: string
  stateVersion: number
  createdAt: string
  updatedAt: string
}

export type TournamentEntryRow = {
  tournamentId: string
  studentSub: string
  displayName: string
  heatSessionId?: string
  roomLabel?: string
  heatScore: number
  heatAnswered: number
  heatCorrect: number
  qualified?: boolean
  finalsScore?: number
  seedRank?: number
}