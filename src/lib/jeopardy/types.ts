import type { SessionPhase } from '../../../shared/jeopardy/constants.ts'
import type { StudentBankQuestion } from '../../../shared/bankReview.ts'
import type { RoundKeyJson } from '../../../shared/jeopardy/graderBridge.ts'

export type JeopardyStanding = {
  displayName: string
  score: number
  currentStreak: number
  bestStreak: number
  lastRoundDelta: number
  isYou: boolean
  openStatus?: 'submitted' | 'waiting' | 'watching'
  renameSub?: string
  isWinner?: boolean
  hidden?: boolean
  roundsAnswered?: number
  roundsCorrect?: number
}

export type JeopardyRoundState = {
  roundNumber: number
  domainNumber?: number
  pointValue: number
  clueValue?: number
  isTiebreaker: boolean
  voided: boolean
  question: StudentBankQuestion | null
  reveal: RoundKeyJson | null
  voteCounts: number[] | null
  roundEndsAt?: string
  roundTimerDurationSec?: number
  roundTimerStarted?: boolean
  roundTimerPaused?: boolean
  flaggedForReview?: boolean
}

export type JeopardyViewerRole = 'host' | 'player' | 'spectator'

export type JeopardyViewerState = {
  sessionId: string
  cert: 'clf' | 'aif'
  status: string
  phase: SessionPhase | string
  stateVersion: number
  viewerRole?: JeopardyViewerRole
  tournamentId?: string
  roomRole?: 'standalone' | 'heat' | 'finals'
  roomLabel?: string
  podiumTitle?: string
  joinCode?: string
  rosterLocked: boolean
  tiebreakChoicePending: boolean
  tiebreakNames?: string[]
  crownWinnerSubs?: string[]
  currentRound: number
  isHost: boolean
  pendingDomainNumber?: number
  pendingTierIndex?: number
  pendingPointValue?: number
  pendingRoundSetup?: boolean
  timerEnabled?: boolean
  timerDurationSec?: number
  roundProgress?: { submitted: number; eligible: number }
  submittedCount?: number
  eligibleCount?: number
  winners: string[]
  round: JeopardyRoundState | null
  myAnswer: number[] | null
  mySubmissionStatus: 'submitted' | 'waiting' | 'watching'
  standings: JeopardyStanding[]
  domainBoard?: DomainBoardEntry[]
  playedCellKeys?: string[]
  boardExhausted?: boolean
}

export type JeopardyEventPing = {
  sessionId: string
  stateVersion: number
  phase: string
  eventType: string
}

export type DomainBoardEntry = {
  domainNumber: number | null
  label: string
  remaining: number
}

export type MissedReviewItem = {
  roundNumber: number
  isTiebreaker: boolean
  stem: string
  options: string[]
  yourAnswerIndexes: number[]
  yourAnswerTexts?: string[]
  correctAnswerTexts: string[]
  explanation: string
  whyCorrect?: string
  optionBreakdown?: (string | null)[]
  correctDisplayedIndexes?: number[]
  sourceUrl?: string
}