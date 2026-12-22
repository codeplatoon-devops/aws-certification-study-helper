import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Loader2, Volume2, VolumeX } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  JeopardyScoreboardMobileBar,
  JeopardyScoreboardSidebar,
} from '@/components/jeopardy/JeopardyScoreboard'
import {
  advanceJeopardySession,
  fetchJeopardyDomainBoard,
  fetchJeopardyMissedReview,
  renameJeopardyParticipant,
  setJeopardyRoundSetup,
  submitJeopardyAnswer,
} from '@/lib/jeopardy/api'
import { burstConfetti } from '@/lib/jeopardy/confetti'
import { jeopardyErrorLabel, parseJeopardyError } from '@/lib/jeopardy/parseError'
import {
  clearActiveJeopardySession,
  writeActiveJeopardySession,
} from '@/lib/jeopardy/sessionStorage'
import { readJeopardyMuted, writeJeopardyMuted } from '@/lib/jeopardy/mute'
import { playJeopardySound, unlockJeopardyAudio } from '@/lib/jeopardy/sounds'
import type { DomainBoardEntry, MissedReviewItem } from '@/lib/jeopardy/types'
import { hostCanOpenMainRound } from '@/lib/jeopardy/jeopardySync'
import { fetchJeopardyState } from '@/lib/jeopardy/api'
import { useJeopardySync } from '@/lib/jeopardy/useJeopardySync'
import { UNTAGGED_DOMAIN_NUMBER } from '../../shared/jeopardy/constants.ts'
import { findDomain } from '../../shared/domains.ts'
import { cn } from '@/lib/utils'

export function JeopardyRoomPage() {
  const { sessionId = '' } = useParams()
  const { state, loading, error, reconnecting, refetch, onForwardTransition } =
    useJeopardySync(sessionId)
  const [projectorMode, setProjectorMode] = useState(false)
  const [compactTopN, setCompactTopN] = useState(false)
  const [muted, setMuted] = useState(() => readJeopardyMuted())
  const [mobileBoardOpen, setMobileBoardOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [domainBoard, setDomainBoard] = useState<DomainBoardEntry[]>([])
  const [doubleJeopardy, setDoubleJeopardy] = useState(false)
  const [selectedDomain, setSelectedDomain] = useState<number | null>(null)
  const [missed, setMissed] = useState<MissedReviewItem[] | null>(null)
  const [missedLoading, setMissedLoading] = useState(false)
  const [missedError, setMissedError] = useState<string | null>(null)

  useEffect(() => {
    if (!sessionId || state?.sessionId !== sessionId) return
    if (state.status === 'finished') clearActiveJeopardySession()
    else writeActiveJeopardySession(sessionId)
  }, [sessionId, state])

  useEffect(() => {
    writeJeopardyMuted(muted)
  }, [muted])

  useEffect(() => {
    onForwardTransition(({ cursor, snapshot }) => {
      if (cursor.phase === 'reveal' && snapshot.round && !snapshot.round.voided) {
        playJeopardySound('reveal', muted)
      }
      if (cursor.phase === 'finished' || snapshot.status === 'finished') {
        playJeopardySound('win', muted)
        burstConfetti()
      }
    })
  }, [onForwardTransition, muted])

  useEffect(() => {
    if (state?.status === 'finished') clearActiveJeopardySession()
  }, [state?.status])

  useEffect(() => {
    if (error === 'SESSION_NOT_FOUND') clearActiveJeopardySession()
  }, [error])

  const loadBoard = useCallback(async () => {
    if (!sessionId || !state?.isHost) return
    try {
      const { domains } = await fetchJeopardyDomainBoard(sessionId)
      setDomainBoard(domains)
    } catch {
      /* board refresh is best-effort */
    }
  }, [sessionId, state?.isHost])

  useEffect(() => {
    if (state?.phase === 'setup' && state.isHost && !state.tiebreakChoicePending) {
      void loadBoard()
    }
  }, [state?.phase, state?.tiebreakChoicePending, state?.isHost, state?.stateVersion, loadBoard])

  useEffect(() => {
    if (!state?.isHost || !state.pendingRoundSetup) return
    setSelectedDomain(state.pendingDomainNumber ?? UNTAGGED_DOMAIN_NUMBER)
    setDoubleJeopardy(state.pendingPointValue === 2)
  }, [
    state?.isHost,
    state?.pendingRoundSetup,
    state?.pendingDomainNumber,
    state?.pendingPointValue,
  ])

  useEffect(() => {
    if (state?.status !== 'finished' || state.isHost) return
    if (missed !== null || missedLoading) return
    setMissedLoading(true)
    void fetchJeopardyMissedReview(sessionId)
      .then((data) => setMissed(data.items))
      .catch((err) => {
        setMissedError(err instanceof Error ? err.message : 'Review failed')
        setMissed([])
      })
      .finally(() => setMissedLoading(false))
  }, [state?.status, state?.isHost, sessionId, missed, missedLoading])

  const hostRosterMutation = useCallback(
    async (run: (stateVersion: number) => Promise<unknown>) => {
      const fresh = await fetchJeopardyState(sessionId)
      return run(fresh.stateVersion)
    },
    [sessionId],
  )

  const hostAction = async (runner: () => Promise<unknown>) => {
    setActionError(null)
    unlockJeopardyAudio()
    try {
      await runner()
      await refetch({ silent: true })
    } catch (err) {
      const code = parseJeopardyError(err)
      await refetch({ silent: true })
      if (code === 'STATE_VERSION_CONFLICT') {
        setActionError(jeopardyErrorLabel('STATE_VERSION_CONFLICT'))
        return
      }
      setActionError(
        code
          ? jeopardyErrorLabel(code)
          : err instanceof Error
            ? err.message
            : 'Action failed',
      )
    }
  }

  if (loading && !state) {
    return (
      <div className="text-muted-foreground flex min-h-[40vh] items-center justify-center gap-2">
        <Loader2 className="size-5 animate-spin" />
        Loading game…
      </div>
    )
  }

  if (error && !state) {
    return (
      <Alert variant="destructive" className="max-w-lg">
        <AlertTitle>Unable to open game</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
        <Link
          to="/jeopardy"
          className="border-border bg-secondary text-secondary-foreground mt-3 inline-flex h-9 items-center rounded-md border px-3 text-sm"
        >
          Back to Jeopardy
        </Link>
      </Alert>
    )
  }

  if (!state) return null

  const allDry =
    domainBoard.length > 0 && domainBoard.every((entry) => entry.remaining <= 0)

  return (
    <div className="flex min-h-[calc(100svh-8rem)] flex-col xl:flex-row xl:gap-0">
      <div className="flex min-w-0 flex-1 flex-col pb-20 xl:pb-4">
        <header className="border-border flex flex-wrap items-center gap-2 border-b px-4 py-2">
          <Link to="/jeopardy" className="text-muted-foreground text-xs underline">
            Jeopardy
          </Link>
          {reconnecting ? (
            <Badge variant="secondary">Reconnecting…</Badge>
          ) : null}
          <RoomControls
            projectorMode={projectorMode}
            setProjectorMode={setProjectorMode}
            compactTopN={compactTopN}
            setCompactTopN={setCompactTopN}
            muted={muted}
            setMuted={setMuted}
          />
        </header>

        <RoomMain
          className={cn('flex-1 space-y-4 p-4', projectorMode && 'text-lg')}
          state={state}
          domainBoard={domainBoard}
          allDry={allDry}
          doubleJeopardy={doubleJeopardy}
          setDoubleJeopardy={setDoubleJeopardy}
          selectedDomain={selectedDomain}
          setSelectedDomain={setSelectedDomain}
          hostAction={hostAction}
          actionError={actionError}
          missed={missed}
          missedLoading={missedLoading}
          missedError={missedError}
          muted={muted}
          sessionId={sessionId}
          refetch={refetch}
        />
      </div>

      <JeopardyScoreboardSidebar
        state={state}
        projectorMode={projectorMode}
        compactTopN={compactTopN ? 5 : undefined}
        className="hidden xl:flex"
        onRename={
          state.isHost
            ? (sub, name) =>
                void hostAction(() =>
                  hostRosterMutation((version) =>
                    renameJeopardyParticipant({
                      sessionId,
                      studentSub: sub,
                      displayName: name,
                      expectedStateVersion: version,
                    }),
                  ),
                )
            : undefined
        }
        onHide={
          state.isHost
            ? (sub, hidden) =>
                void hostAction(() =>
                  hostRosterMutation((version) =>
                    renameJeopardyParticipant({
                      sessionId,
                      studentSub: sub,
                      hidden,
                      expectedStateVersion: version,
                    }),
                  ),
                )
            : undefined
        }
      />

      <JeopardyScoreboardMobileBar state={state} onOpen={() => setMobileBoardOpen(true)} />
      <Sheet open={mobileBoardOpen} onOpenChange={setMobileBoardOpen}>
        <SheetContent side="bottom" className="max-h-[70vh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Standings</SheetTitle>
          </SheetHeader>
          <div className="mt-3">
            <JeopardyScoreboardSidebar
              state={state}
              projectorMode={projectorMode}
              className="w-full border-0"
              onRename={
                state.isHost
                  ? (sub, name) =>
                      void hostAction(() =>
                        hostRosterMutation((version) =>
                          renameJeopardyParticipant({
                            sessionId,
                            studentSub: sub,
                            displayName: name,
                            expectedStateVersion: version,
                          }),
                        ),
                      )
                  : undefined
              }
              onHide={
                state.isHost
                  ? (sub, hidden) =>
                      void hostAction(() =>
                        hostRosterMutation((version) =>
                          renameJeopardyParticipant({
                            sessionId,
                            studentSub: sub,
                            hidden,
                            expectedStateVersion: version,
                          }),
                        ),
                      )
                  : undefined
              }
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}

function RoomControls({
  projectorMode,
  setProjectorMode,
  compactTopN,
  setCompactTopN,
  muted,
  setMuted,
}: {
  projectorMode: boolean
  setProjectorMode: (v: boolean) => void
  compactTopN: boolean
  setCompactTopN: (v: boolean) => void
  muted: boolean
  setMuted: (v: boolean) => void
}) {
  return (
    <div className="ml-auto flex flex-wrap items-center gap-3 text-xs">
      <label className="inline-flex items-center gap-1">
        <input
          type="checkbox"
          checked={projectorMode}
          onChange={(e) => setProjectorMode(e.target.checked)}
        />
        Projector
      </label>
      <label className="inline-flex items-center gap-1">
        <input
          type="checkbox"
          checked={compactTopN}
          onChange={(e) => setCompactTopN(e.target.checked)}
        />
        Top 5 only
      </label>
      <Button
        variant="ghost"
        size="sm"
        aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
        onClick={() => setMuted(!muted)}
      >
        {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
      </Button>
    </div>
  )
}

function RoomMain(props: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  domainBoard: DomainBoardEntry[]
  allDry: boolean
  doubleJeopardy: boolean
  setDoubleJeopardy: (v: boolean) => void
  selectedDomain: number | null
  setSelectedDomain: (v: number | null) => void
  hostAction: (runner: () => Promise<unknown>) => Promise<void>
  actionError: string | null
  missed: MissedReviewItem[] | null
  missedLoading: boolean
  missedError: string | null
  muted: boolean
  sessionId: string
  refetch: () => Promise<void>
  className?: string
}) {
  const { state, actionError, className } = props
  return (
    <main className={className}>
      {actionError ? (
        <Alert variant="destructive">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}
      {state.phase === 'lobby' ? <LobbyPhase {...props} /> : null}
      {state.phase === 'setup' ? <SetupPhase {...props} /> : null}
      {state.phase === 'open' ? <OpenPhase {...props} /> : null}
      {state.phase === 'discuss' ? <DiscussPhase {...props} /> : null}
      {state.phase === 'reveal' ? <RevealPhase {...props} /> : null}
      {state.phase === 'finished' || state.status === 'finished' ? (
        <FinishedPhase {...props} />
      ) : null}
    </main>
  )
}

function LobbyPhase({
  state,
  hostAction,
  sessionId,
}: Pick<Parameters<typeof RoomMain>[0], 'state' | 'hostAction' | 'sessionId'>) {
  const count = state.standings.length
  return (
    <Card>
      <CardHeader>
        <CardTitle>Lobby</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {state.isHost && state.joinCode ? (
          <div>
            <p className="text-muted-foreground text-sm">Share this join code</p>
            <p className="font-mono text-4xl font-bold tracking-[0.3em]">{state.joinCode}</p>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">Waiting for the host to start…</p>
        )}
        <p>{count} player{count === 1 ? '' : 's'} on the roster</p>
        {state.isHost ? (
          <Button
            onClick={() => {
              if (count < 2 && !window.confirm('Fewer than 2 students — start anyway?')) return
              void hostAction(() =>
                advanceJeopardySession({
                  sessionId,
                  action: 'start',
                  expectedStateVersion: state.stateVersion,
                }),
              )
            }}
          >
            Start game
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}

function SetupPhase(props: Parameters<typeof RoomMain>[0]) {
  const { state, domainBoard, allDry, doubleJeopardy, setDoubleJeopardy, selectedDomain, setSelectedDomain, hostAction, sessionId } = props
  if (state.tiebreakChoicePending && state.isHost) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>First-place tie</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button
            onClick={() =>
              void hostAction(() =>
                advanceJeopardySession({
                  sessionId,
                  action: 'startTiebreaker',
                  expectedStateVersion: state.stateVersion,
                }),
              )
            }
          >
            Play sudden-death tiebreaker
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              void hostAction(() =>
                advanceJeopardySession({
                  sessionId,
                  action: 'declareCoWinners',
                  expectedStateVersion: state.stateVersion,
                }),
              )
            }
          >
            Declare co-winners
          </Button>
        </CardContent>
      </Card>
    )
  }
  if (!state.isHost) {
    return <p className="text-muted-foreground">Waiting for the next round…</p>
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Round setup</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {state.status === 'tiebreak' ? (
          <Alert>
            <AlertDescription>
              Tiebreaker round — eligible players:{' '}
              {(state.tiebreakNames ?? []).join(', ') || 'tied leaders'}
            </AlertDescription>
          </Alert>
        ) : (
          <DomainBoardPicker
            board={domainBoard}
            cert={state.cert}
            selected={selectedDomain}
            onSelect={setSelectedDomain}
          />
        )}
        {!state.round?.isTiebreaker && state.status !== 'tiebreak' ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={doubleJeopardy}
              disabled={state.status === 'tiebreak'}
              onChange={(e) => setDoubleJeopardy(e.target.checked)}
            />
            Double Jeopardy (2× points)
          </label>
        ) : null}
        {allDry && state.status !== 'tiebreak' ? (
          <Alert>
            <AlertDescription>All questions used — end the game.</AlertDescription>
          </Alert>
        ) : null}
        {allDry && state.status !== 'tiebreak' ? (
          <Button
            variant="secondary"
            onClick={() => {
              if (!window.confirm('End the game now? All domains are exhausted.')) return
              void hostAction(() =>
                advanceJeopardySession({
                  sessionId,
                  action: 'endGame',
                  expectedStateVersion: state.stateVersion,
                }),
              )
            }}
          >
            End game
          </Button>
        ) : (
          <Button
            disabled={
              !hostCanOpenMainRound(allDry, state.status, selectedDomain)
            }
            onClick={() => {
              if (state.status === 'tiebreak') {
                void hostAction(() =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'open',
                    expectedStateVersion: state.stateVersion,
                  }),
                )
                return
              }
              void hostAction(async () => {
                await setJeopardyRoundSetup({
                  sessionId,
                  domainNumber: selectedDomain ?? UNTAGGED_DOMAIN_NUMBER,
                  pointValue: doubleJeopardy ? 2 : 1,
                  expectedStateVersion: state.stateVersion,
                })
                const fresh = await fetchJeopardyState(sessionId)
                await advanceJeopardySession({
                  sessionId,
                  action: 'open',
                  expectedStateVersion: fresh.stateVersion,
                })
              })
            }}
          >
            Open round
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function DomainBoardPicker({
  board,
  cert,
  selected,
  onSelect,
}: {
  board: DomainBoardEntry[]
  cert: 'clf' | 'aif'
  selected: number | null
  onSelect: (value: number | null) => void
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {board.map((entry) => {
        const domainKey =
          entry.domainNumber == null ? UNTAGGED_DOMAIN_NUMBER : entry.domainNumber
        const disabled = entry.remaining <= 0
        const label =
          entry.domainNumber == null
            ? entry.label
            : findDomain(cert, entry.domainNumber)?.title ?? entry.label
        return (
          <Button
            key={String(domainKey)}
            variant={selected === domainKey ? 'default' : 'outline'}
            disabled={disabled}
            className="h-auto justify-between py-3"
            onClick={() => onSelect(domainKey)}
          >
            <span className="text-left text-sm">{label}</span>
            <Badge variant="secondary">{entry.remaining}</Badge>
          </Button>
        )
      })}
    </div>
  )
}

function OpenPhase(props: Parameters<typeof RoomMain>[0]) {
  const { state, hostAction, sessionId, refetch } = props
  const q = state.round?.question
  return (
    <QuestionCard state={state} q={q}>
      <StudentAnswerPanel state={state} sessionId={sessionId} refetch={refetch} />
      {state.isHost ? (
        <div className="flex flex-wrap items-center gap-2">
          {state.roundProgress ? (
            <span className="text-sm">
              {state.roundProgress.submitted} of {state.roundProgress.eligible} submitted
            </span>
          ) : null}
          <Button
            onClick={() => {
              const waiting = state.standings.filter((row) => row.openStatus === 'waiting').length
              if (waiting > 0 && !window.confirm('Some students are still waiting — lock anyway?')) {
                return
              }
              void hostAction(() =>
                advanceJeopardySession({
                  sessionId,
                  action: 'lock',
                  expectedStateVersion: state.stateVersion,
                }),
              )
            }}
          >
            Lock answers for discussion
          </Button>
        </div>
      ) : null}
    </QuestionCard>
  )
}

function DiscussPhase(props: Parameters<typeof RoomMain>[0]) {
  const { state, hostAction, sessionId } = props
  const votes = state.round?.voteCounts ?? []
  const q = state.round?.question
  return (
    <QuestionCard state={state} q={q}>
      <VoteBreakdown options={q?.options ?? []} votes={votes} />
      {state.isHost ? (
        <Button
          onClick={() =>
            void hostAction(() =>
              advanceJeopardySession({
                sessionId,
                action: 'reveal',
                expectedStateVersion: state.stateVersion,
              }),
            )
          }
        >
          Reveal validated answer
        </Button>
      ) : (
        <p className="text-muted-foreground text-sm">Discussion — correct answer still hidden.</p>
      )}
    </QuestionCard>
  )
}

function RevealPhase(props: Parameters<typeof RoomMain>[0]) {
  const { state, hostAction, sessionId } = props
  const q = state.round?.question
  const reveal = state.round?.reveal
  if (state.round?.voided) {
    return (
      <div className="space-y-4">
        <Alert>
          <AlertTitle>Round voided</AlertTitle>
          <AlertDescription>
            This question was retired before reveal. No points were awarded.
          </AlertDescription>
        </Alert>
        {state.isHost ? (
          <HostRevealNav state={state} sessionId={sessionId} hostAction={hostAction} />
        ) : null}
      </div>
    )
  }
  return (
    <QuestionCard state={state} q={q}>
      {reveal ? (
        <RevealBlock reveal={reveal} options={q?.options ?? []} />
      ) : null}
      {state.isHost ? (
        <HostRevealNav state={state} sessionId={sessionId} hostAction={hostAction} />
      ) : null}
    </QuestionCard>
  )
}

function FinishedPhase(props: Parameters<typeof RoomMain>[0]) {
  const { state, missed, missedLoading, missedError } = props
  const winners = state.standings.filter((row) => row.isWinner)
  return (
    <div className="space-y-4">
      <Alert className="border-amber-400/50 bg-amber-500/10">
        <AlertTitle>Game finished</AlertTitle>
        <AlertDescription>
          {winners.length
            ? `Winner${winners.length > 1 ? 's' : ''}: ${winners.map((w) => w.displayName).join(', ')}`
            : 'Final standings are below.'}
        </AlertDescription>
      </Alert>
      {!state.isHost ? (
        <MissedReviewPanel items={missed} loading={missedLoading} error={missedError} />
      ) : null}
    </div>
  )
}

function QuestionCard({
  state,
  q,
  children,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  q: NonNullable<NonNullable<typeof state.round>['question']> | null | undefined
  children?: ReactNode
}) {
  if (!q) return <p className="text-muted-foreground">No question loaded.</p>
  const domain =
    state.round?.domainNumber != null
      ? findDomain(state.cert, state.round.domainNumber)?.title
      : state.round?.isTiebreaker
        ? 'Tiebreaker'
        : null
  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {domain ? <Badge variant="outline">{domain}</Badge> : null}
          {state.round?.pointValue === 2 ? <Badge>2× Double Jeopardy</Badge> : null}
          {state.round?.isTiebreaker ? <Badge variant="secondary">Tiebreaker</Badge> : null}
        </div>
        <CardTitle className="text-xl leading-snug">{q.stem}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  )
}

function VoteBreakdown({
  options,
  votes,
}: {
  options: string[]
  votes: number[]
}) {
  const max = Math.max(...votes, 1)
  return (
    <ul className="space-y-2">
      {options.map((option, index) => (
        <li key={option}>
          <div className="flex items-center justify-between text-sm">
            <span>{option}</span>
            <span className="text-muted-foreground tabular-nums">{votes[index] ?? 0}</span>
          </div>
          <div className="bg-muted h-2 rounded-full">
            <div
              className="bg-primary h-2 rounded-full transition-all"
              style={{ width: `${((votes[index] ?? 0) / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

function RevealBlock({
  reveal,
  options,
}: {
  reveal: NonNullable<NonNullable<ReturnType<typeof useJeopardySync>['state']>['round']>['reveal']
  options: string[]
}) {
  if (!reveal) return null
  return (
    <div className="space-y-2 rounded-md border border-green-500/40 bg-green-500/5 p-3">
      <p className="font-semibold">Correct answer</p>
      <ul className="list-disc pl-5">
        {reveal.correctDisplayedIndexes.map((idx) => (
          <li key={idx}>{options[idx]}</li>
        ))}
      </ul>
      <p className="text-sm">{reveal.explanation}</p>
      {reveal.sourceUrl ? (
        <a
          href={reveal.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="text-primary text-sm underline"
        >
          Official reference
        </a>
      ) : null}
    </div>
  )
}

function HostRevealNav({
  state,
  sessionId,
  hostAction,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  sessionId: string
  hostAction: (runner: () => Promise<unknown>) => Promise<void>
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() =>
          void hostAction(() =>
            advanceJeopardySession({
              sessionId,
              action: 'next',
              expectedStateVersion: state.stateVersion,
            }),
          )
        }
      >
        {state.round?.isTiebreaker && (state.crownWinnerSubs?.length ?? 0) > 0
          ? 'Finish & crown winner'
          : 'Next round'}
      </Button>
      {state.round?.isTiebreaker && (state.crownWinnerSubs?.length ?? 0) > 0 ? null : (
        <Button
          variant="secondary"
          onClick={() => {
            if (!window.confirm('End the game now?')) return
            void hostAction(() =>
              advanceJeopardySession({
                sessionId,
                action: 'endGame',
                expectedStateVersion: state.stateVersion,
              }),
            )
          }}
        >
          End game
        </Button>
      )}
    </div>
  )
}

function StudentAnswerPanel({
  state,
  sessionId,
  refetch,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  sessionId: string
  refetch: () => Promise<void>
}) {
  const roundNumber = state.round?.roundNumber ?? 0
  const q = state.round?.question
  const multi = q?.type === 'multi_select'
  const [selected, setSelected] = useState<number[]>([])
  const [submitError, setSubmitError] = useState<string | null>(null)
  const syncedMyAnswerKey = useRef<string | null>(null)
  const myAnswerKey = useMemo(
    () => (state.myAnswer?.length ? state.myAnswer.join(',') : ''),
    [state.myAnswer],
  )
  const canAnswer =
    state.phase === 'open' &&
    state.mySubmissionStatus !== 'watching' &&
    !state.isHost

  useEffect(() => {
    setSelected([])
    setSubmitError(null)
    syncedMyAnswerKey.current = null
  }, [roundNumber])

  useEffect(() => {
    if (state.phase !== 'open') {
      setSelected(state.myAnswer?.length ? [...state.myAnswer] : [])
      syncedMyAnswerKey.current = myAnswerKey
      return
    }
    if (syncedMyAnswerKey.current === myAnswerKey) return
    syncedMyAnswerKey.current = myAnswerKey
    if (state.mySubmissionStatus === 'submitted' && state.myAnswer?.length) {
      setSelected([...state.myAnswer])
    } else if (state.mySubmissionStatus === 'waiting') {
      setSelected([])
    }
  }, [state.phase, state.mySubmissionStatus, myAnswerKey, roundNumber, state.myAnswer])

  const toggleIndex = (index: number) => {
    if (!canAnswer) return
    if (multi) {
      setSelected((prev) =>
        prev.includes(index) ? prev.filter((v) => v !== index) : [...prev, index].sort((a, b) => a - b),
      )
    } else {
      setSelected([index])
    }
  }

  const onSubmit = async () => {
    setSubmitError(null)
    unlockJeopardyAudio()
    try {
      await submitJeopardyAnswer({
        sessionId,
        answerIndexesJson: JSON.stringify(selected),
      })
      await refetch()
    } catch (err) {
      const code = parseJeopardyError(err)
      if (code === 'STATE_VERSION_CONFLICT') {
        setSubmitError(jeopardyErrorLabel(code))
        await refetch()
        return
      }
      if (code === 'ANSWERS_LOCKED') {
        setSubmitError(jeopardyErrorLabel('ANSWERS_LOCKED'))
        await refetch()
        return
      }
      setSubmitError(code ? jeopardyErrorLabel(code) : 'Submit failed')
    }
  }

  if (!q || state.isHost) return null

  return (
    <div className="space-y-3">
      {multi ? (
        <p className="text-muted-foreground text-sm">Select TWO (or more)</p>
      ) : null}
      {multi ? (
        <ul className="space-y-2">
          {q.options.map((option, index) => (
            <li key={option} className="flex items-center gap-2">
              <input
                id={`opt-${index}`}
                type="checkbox"
                checked={selected.includes(index)}
                disabled={!canAnswer}
                onChange={() => toggleIndex(index)}
              />
              <Label htmlFor={`opt-${index}`}>{option}</Label>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-2">
          {q.options.map((option, index) => (
            <li key={option} className="flex items-center gap-2">
              <input
                id={`opt-${index}`}
                type="radio"
                name="jeopardy-answer"
                checked={selected[0] === index}
                disabled={!canAnswer}
                onChange={() => toggleIndex(index)}
              />
              <Label htmlFor={`opt-${index}`}>{option}</Label>
            </li>
          ))}
        </ul>
      )}
      {canAnswer ? (
        <Button disabled={selected.length === 0} onClick={() => void onSubmit()}>
          {state.mySubmissionStatus === 'submitted' ? 'Update answer' : 'Submit'}
        </Button>
      ) : (
        <p className="text-muted-foreground text-sm">
          {state.mySubmissionStatus === 'watching'
            ? 'Watching this tiebreaker round.'
            : 'Answers locked.'}
        </p>
      )}
      {submitError ? (
        <Alert variant="destructive">
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function formatReviewChoices(indexes: number[], options: string[]): string {
  if (!indexes.length) return 'No answer submitted'
  return indexes
    .map((idx) => options[idx] ?? `Option ${idx + 1}`)
    .join('; ')
}

function MissedReviewPanel({
  items,
  loading,
  error,
}: {
  items: MissedReviewItem[] | null
  loading: boolean
  error: string | null
}) {
  if (loading) return <p className="text-muted-foreground text-sm">Loading your review…</p>
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    )
  }
  if (!items) return null
  if (items.length === 0) {
    return (
      <Alert>
        <AlertDescription>Perfect game — you didn't miss any questions!</AlertDescription>
      </Alert>
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Questions you missed</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {items.map((item) => (
          <div key={item.roundNumber} className="space-y-1 border-b pb-3 last:border-0">
            <div className="flex items-center gap-2">
              <span className="font-medium">Round {item.roundNumber}</span>
              {item.isTiebreaker ? <Badge variant="secondary">Tiebreaker</Badge> : null}
            </div>
            <p>{item.stem}</p>
            <p className="text-muted-foreground text-sm">
              Your answer:{' '}
              {item.yourAnswerTexts?.length
                ? item.yourAnswerTexts.join('; ')
                : formatReviewChoices(item.yourAnswerIndexes, item.options)}
            </p>
            <p className="text-sm">Correct: {item.correctAnswerTexts.join('; ')}</p>
            <p className="text-sm">{item.explanation}</p>
            {item.sourceUrl ? (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary text-sm underline"
              >
                Official reference
              </a>
            ) : null}
          </div>
        ))}
      </CardContent>
    </Card>
  )
}