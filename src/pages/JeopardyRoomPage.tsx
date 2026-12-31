import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CircleHelp, Loader2, Volume2, VolumeX } from 'lucide-react'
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
  configureJeopardyTimer,
  fetchJeopardyDomainBoard,
  fetchJeopardyMissedReview,
  flagJeopardyQuestion,
  renameJeopardyParticipant,
  setJeopardyRoundSetup,
  submitJeopardyAnswer,
} from '@/lib/jeopardy/api'
import { PermanentQuestionBadge } from '@/components/bank/PermanentQuestionBadge'
import { JeopardyClassicBoard } from '@/components/jeopardy/JeopardyClassicBoard'
import { JeopardyPodiumFinish } from '@/components/jeopardy/JeopardyPodium'
import { JeopardyReadOnlyChoices } from '@/components/jeopardy/JeopardyReadOnlyChoices'
import { JeopardyRevealPanel } from '@/components/jeopardy/JeopardyRevealPanel'
import { JeopardyRoundTimer } from '@/components/jeopardy/JeopardyRoundTimer'
import {
  JeopardyTimerSettings,
  type JeopardyTimerSettingsHandle,
} from '@/components/jeopardy/JeopardyTimerSettings'
import { formatJeopardyDollars } from '../../shared/jeopardy/clueValue.ts'
import {
  clampJeopardyTimerDurationSec,
  isPastRoundDeadline,
  sessionTimerConfig,
} from '../../shared/jeopardy/timer.ts'
import { mergeJeopardyTimerSettings } from '../../shared/jeopardy/timerDraft.ts'
import { logTimer, logTimerFailure } from '../../shared/jeopardy/timerLog.ts'
import { reportCaught } from '@/lib/errorLog'
import { burstConfetti } from '@/lib/jeopardy/confetti'
import { jeopardyErrorLabel, parseJeopardyError } from '@/lib/jeopardy/parseError'
import {
  clearActiveJeopardySession,
  writeActiveJeopardySession,
} from '@/lib/jeopardy/sessionStorage'
import { readJeopardyMuted, writeJeopardyMuted } from '@/lib/jeopardy/mute'
import {
  playJeopardySound,
  startFinalThinkPulse,
  stopFinalThinkPulse,
  unlockJeopardyAudio,
} from '@/lib/jeopardy/sounds'
import { boardHasPickableCell, jeopardyBoardColumns } from '../../shared/jeopardy/boardGrid.ts'
import type { DomainBoardEntry, MissedReviewItem } from '@/lib/jeopardy/types'
import {
  createSerializedHostActions,
  createTimerSaveAdvanceGate,
  hostCanOpenMainRound,
  hostMayClickOpenMainRound,
  runWithFreshStateVersion,
} from '@/lib/jeopardy/jeopardySync'
import { revealOutcomeForViewer } from '@/lib/jeopardy/revealFeedback'
import { fetchJeopardyState } from '@/lib/jeopardy/api'
import { useJeopardySync } from '@/lib/jeopardy/useJeopardySync'
import { findDomain } from '../../shared/domains.ts'
import { cn } from '@/lib/utils'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'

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
  const [playedCellKeys, setPlayedCellKeys] = useState<string[]>([])
  const [doubleJeopardy, setDoubleJeopardy] = useState(false)
  const [selectedDomain, setSelectedDomain] = useState<number | null>(null)
  const [selectedBoardTier, setSelectedBoardTier] = useState<number | null>(null)
  const [timerEnabled, setTimerEnabled] = useState(true)
  const [timerDurationSec, setTimerDurationSec] = useState(60)
  const timerEnabledRef = useRef(true)
  const timerDurationSecRef = useRef(60)
  const [timerEditing, setTimerEditing] = useState(false)
  const [timerSaving, setTimerSaving] = useState(false)
  const [missed, setMissed] = useState<MissedReviewItem[] | null>(null)
  const [missedLoading, setMissedLoading] = useState(false)
  const [missedError, setMissedError] = useState<string | null>(null)
  const setupSaveInflightRef = useRef(0)
  const [setupSaving, setSetupSaving] = useState(false)
  const timerSaveInflightRef = useRef(0)
  const timerSaveGateRef = useRef(createTimerSaveAdvanceGate())
  const timerSettingsRef = useRef<JeopardyTimerSettingsHandle>(null)
  const refetchRef = useRef(refetch)

  const beginSetupSave = useCallback(() => {
    setupSaveInflightRef.current += 1
    setSetupSaving(true)
  }, [])

  const endSetupSave = useCallback(() => {
    setupSaveInflightRef.current = Math.max(0, setupSaveInflightRef.current - 1)
    setSetupSaving(setupSaveInflightRef.current > 0)
  }, [])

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
      if (snapshot.phase === 'setup') {
        playJeopardySound('boardFill', muted)
      }
      if (snapshot.phase === 'open') {
        playJeopardySound('clueOpen', muted)
      }
      if (snapshot.phase === 'reveal' && snapshot.round && !snapshot.round.voided) {
        playJeopardySound('reveal', muted)
        const outcome = revealOutcomeForViewer({
          viewerRole: snapshot.viewerRole,
          mySubmissionStatus: snapshot.mySubmissionStatus,
          myAnswer: snapshot.myAnswer,
          correctDisplayedIndexes: snapshot.round.reveal?.correctDisplayedIndexes,
        })
        if (outcome === 'correct') playJeopardySound('correct', muted)
        else if (outcome === 'wrong') playJeopardySound('wrong', muted)
      }
      if (cursor.phase === 'finished' || snapshot.status === 'finished') {
        playJeopardySound('win', muted)
        burstConfetti()
      }
    })
  }, [onForwardTransition, muted])

  useEffect(() => {
    const round = state?.round
    const timerRunning =
      round?.roundTimerStarted &&
      round.roundEndsAt &&
      !isPastRoundDeadline(round.roundEndsAt)
    const pulse =
      state?.phase === 'open' &&
      round?.isTiebreaker &&
      timerRunning &&
      !muted
    if (pulse) startFinalThinkPulse(muted)
    else stopFinalThinkPulse()
    return () => stopFinalThinkPulse()
  }, [
    state?.phase,
    state?.round?.isTiebreaker,
    state?.round?.roundTimerStarted,
    state?.round?.roundEndsAt,
    state?.round?.roundNumber,
    muted,
  ])

  useEffect(() => {
    if (state?.status === 'finished') clearActiveJeopardySession()
  }, [state?.status])

  useEffect(() => {
    if (error === 'SESSION_NOT_FOUND') clearActiveJeopardySession()
  }, [error])

  const loadBoard = useCallback(async () => {
    if (!sessionId || !state?.isHost) return
    try {
      const { domains, playedCellKeys: played } = await fetchJeopardyDomainBoard(sessionId)
      setDomainBoard(domains)
      setPlayedCellKeys(played)
    } catch {
      /* board refresh is best-effort */
    }
  }, [sessionId, state?.isHost])

  useEffect(() => {
    if (state?.domainBoard?.length) {
      setDomainBoard(state.domainBoard)
    }
    if (state?.playedCellKeys) {
      setPlayedCellKeys(state.playedCellKeys)
    }
  }, [state?.domainBoard, state?.playedCellKeys, state?.stateVersion])

  useEffect(() => {
    if (state?.phase === 'setup' && state.isHost && !state.tiebreakChoicePending) {
      void loadBoard()
    }
  }, [state?.phase, state?.tiebreakChoicePending, state?.isHost, state?.stateVersion, loadBoard])

  useEffect(() => {
    if (!state?.isHost || state.phase !== 'setup') return
    if (setupSaving) return
    if (state.pendingRoundSetup) {
      setSelectedDomain(state.pendingDomainNumber ?? null)
      setSelectedBoardTier(
        typeof state.pendingTierIndex === 'number' ? state.pendingTierIndex : null,
      )
      setDoubleJeopardy(state.pendingPointValue === 2)
      return
    }
    setSelectedDomain(null)
    setSelectedBoardTier(null)
  }, [
    state?.isHost,
    state?.phase,
    state?.pendingRoundSetup,
    state?.pendingDomainNumber,
    state?.pendingTierIndex,
    state?.pendingPointValue,
    state?.stateVersion,
    setupSaving,
  ])

  useEffect(() => {
    if (!state?.isHost) return
    if (timerEditing || timerSaving) return
    const timer = sessionTimerConfig({
      timerEnabled: state.timerEnabled,
      timerDurationSec: state.timerDurationSec,
    })
    timerEnabledRef.current = timer.timerEnabled
    timerDurationSecRef.current = timer.timerDurationSec
    setTimerEnabled(timer.timerEnabled)
    setTimerDurationSec(timer.timerDurationSec)
  }, [
    state?.isHost,
    state?.timerEnabled,
    state?.timerDurationSec,
    timerEditing,
    timerSaving,
  ])

  useEffect(() => {
    if (
      state?.status !== 'finished' ||
      state.isHost ||
      state.viewerRole === 'spectator'
    ) {
      return
    }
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
    async <T,>(run: (stateVersion: number) => Promise<T>) => {
      return runWithFreshStateVersion(async () => {
        const fresh = await fetchJeopardyState(sessionId)
        return fresh.stateVersion
      }, run)
    },
    [sessionId],
  )

  useEffect(() => {
    refetchRef.current = refetch
  }, [refetch])

  const hostAction = useMemo(
    () =>
      createSerializedHostActions({
        onEnqueue: () => {
          setActionError(null)
          unlockJeopardyAudio()
        },
        afterEach: () => refetchRef.current({ silent: true }),
        onError: (err) => {
          logTimerFailure('hostAction', err, { sessionId })
          const code = parseJeopardyError(err)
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
        },
      }),
    [sessionId],
  )

  const assertCanAdvanceAfterTimerSave = useCallback(() => {
    try {
      timerSaveGateRef.current.assertCanAdvance()
    } catch (err) {
      logTimerFailure('assertCanAdvanceAfterTimerSave', err, { sessionId })
      reportCaught('jeopardy-timer-advance-gate', err)
      throw err
    }
  }, [sessionId])

  const persistTimerSettings = useCallback(
    async (patch: { timerEnabled?: boolean; timerDurationSec?: number }) => {
      if (!sessionId || !state?.isHost) {
        logTimer('warn', 'persistTimerSettings', 'skipped', {
          sessionId,
          outcome: !sessionId ? 'missing_session' : 'not_host',
        })
        return
      }
      const next = mergeJeopardyTimerSettings(
        {
          timerEnabled: timerEnabledRef.current,
          timerDurationSec: timerDurationSecRef.current,
        },
        patch,
      )
      timerEnabledRef.current = next.timerEnabled
      timerDurationSecRef.current = next.timerDurationSec
      setTimerEnabled(next.timerEnabled)
      setTimerDurationSec(next.timerDurationSec)
      timerSaveInflightRef.current += 1
      setTimerSaving(true)
      logTimer('info', 'persistTimerSettings', 'saving', {
        sessionId,
        timerEnabled: next.timerEnabled,
        timerDurationSec: next.timerDurationSec,
      })
      try {
        const saved = await hostAction(async () => {
          try {
            await hostRosterMutation((version) =>
              configureJeopardyTimer({
                sessionId,
                timerEnabled: next.timerEnabled,
                timerDurationSec: next.timerDurationSec,
                expectedStateVersion: version,
              }),
            )
            timerSaveGateRef.current.markSaved()
          } catch (err) {
            timerSaveGateRef.current.markFailed()
            logTimerFailure('persistTimerSettings', err, {
              sessionId,
              timerEnabled: next.timerEnabled,
              timerDurationSec: next.timerDurationSec,
            })
            reportCaught('jeopardy-timer-save', err)
            throw err
          }
        })
        if (saved) {
          logTimer('info', 'persistTimerSettings', 'saved', {
            sessionId,
            timerEnabled: next.timerEnabled,
            timerDurationSec: next.timerDurationSec,
          })
        } else {
          logTimer('error', 'persistTimerSettings', 'save_failed', {
            sessionId,
            timerEnabled: next.timerEnabled,
            timerDurationSec: next.timerDurationSec,
          })
        }
      } finally {
        timerSaveInflightRef.current = Math.max(0, timerSaveInflightRef.current - 1)
        setTimerSaving(timerSaveInflightRef.current > 0)
      }
    },
    [sessionId, state?.isHost, hostAction, hostRosterMutation],
  )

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
    state.boardExhausted ??
    (domainBoard.length > 0 &&
      !boardHasPickableCell(
        jeopardyBoardColumns(domainBoard, -1, new Set(playedCellKeys)),
      ))

  return (
    <div
      className={cn(
        'flex flex-col xl:flex-row xl:gap-0',
        state.isHost && state.phase === 'setup'
          ? 'flex min-h-0 flex-1 flex-col'
          : 'min-h-[calc(100svh-8rem)]',
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col pb-20 xl:pb-2',
          state.isHost && state.phase === 'setup' && 'min-h-0 overflow-hidden',
        )}
      >
        <header className="border-border flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5">
          <Link to="/jeopardy" className="text-muted-foreground text-xs underline">
            Jeopardy
          </Link>
          {state.tournamentId && state.roomRole && state.roomRole !== 'standalone' ? (
            <Badge variant="outline" className="font-normal">
              {state.roomLabel ?? (state.roomRole === 'finals' ? 'Main Finals' : 'Heat')}{' '}
              ·{' '}
              <Link
                to={`/jeopardy/tournament/${state.tournamentId}`}
                className="underline"
              >
                Tournament hub
              </Link>
            </Badge>
          ) : null}
          {state.viewerRole === 'spectator' ? (
            <Badge className="bg-sky-600 hover:bg-sky-600">Watching live (spectator)</Badge>
          ) : null}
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
          className={cn(
            'flex-1 space-y-4 p-3',
            state.isHost && state.phase === 'setup' && 'flex min-h-0 flex-col space-y-2 overflow-hidden',
            projectorMode && 'text-lg',
          )}
          state={state}
          domainBoard={domainBoard}
          playedCellKeys={playedCellKeys}
          allDry={allDry}
          doubleJeopardy={doubleJeopardy}
          setDoubleJeopardy={setDoubleJeopardy}
          selectedDomain={selectedDomain}
          setSelectedDomain={setSelectedDomain}
          selectedBoardTier={selectedBoardTier}
          setSelectedBoardTier={setSelectedBoardTier}
          timerEnabled={timerEnabled}
          timerDurationSec={timerDurationSec}
          persistTimerSettings={persistTimerSettings}
          onTimerEditingChange={setTimerEditing}
          timerSettingsRef={timerSettingsRef}
          assertCanAdvanceAfterTimerSave={assertCanAdvanceAfterTimerSave}
          hostAction={hostAction}
          hostRosterMutation={hostRosterMutation}
          setupSaving={setupSaving}
          beginSetupSave={beginSetupSave}
          endSetupSave={endSetupSave}
          actionError={actionError}
          missed={missed}
          missedLoading={missedLoading}
          missedError={missedError}
          muted={muted}
          sessionId={sessionId}
          refetch={refetch}
          projectorMode={projectorMode}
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
              compactTopN={compactTopN ? 5 : undefined}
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
  const [helpOpen, setHelpOpen] = useState(false)
  const helpWrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!helpOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHelpOpen(false)
    }
    const onPointerDown = (event: MouseEvent | PointerEvent) => {
      const root = helpWrapRef.current
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        setHelpOpen(false)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [helpOpen])

  const projectorLabel = (
    <label
      htmlFor="jeopardy-projector-mode"
      className="inline-flex cursor-pointer items-center gap-1"
      title="Enlarges text for projection"
    >
      <input
        id="jeopardy-projector-mode"
        type="checkbox"
        checked={projectorMode}
        onChange={(e) => setProjectorMode(e.target.checked)}
      />
      Projector
    </label>
  )
  const topFiveLabel = (
    <label
      htmlFor="jeopardy-compact-top5"
      className="inline-flex cursor-pointer items-center gap-1"
      title="Show top 5 on scoreboard"
    >
      <input
        id="jeopardy-compact-top5"
        type="checkbox"
        checked={compactTopN}
        onChange={(e) => setCompactTopN(e.target.checked)}
      />
      Top 5 only
    </label>
  )
  const soundButton = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      title={muted ? 'Unmute Jeopardy sounds' : 'Mute Jeopardy sounds'}
      aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
      onClick={() => setMuted(!muted)}
    >
      {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
    </Button>
  )
  return (
    <TooltipProvider>
      <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
        <Tooltip>
          <TooltipTrigger render={projectorLabel} />
          <TooltipContent side="bottom" className="max-w-xs">
            Enlarges the question, board, and scoreboard text for screen-sharing or classroom
            projection.
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={topFiveLabel} />
          <TooltipContent side="bottom" className="max-w-xs">
            Limits the scoreboard sidebar to the top five players so larger classes stay readable.
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={soundButton} />
          <TooltipContent side="bottom" className="max-w-xs">
            Mutes or unmutes host Jeopardy sound effects (board chime, clue open, timer beeps, and
            reveal fanfare) in this browser.
          </TooltipContent>
        </Tooltip>
        <div className="relative" ref={helpWrapRef}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="size-8 px-0"
            aria-label="Explain display controls"
            aria-expanded={helpOpen}
            aria-haspopup="dialog"
            onClick={() => setHelpOpen((open) => !open)}
          >
            <CircleHelp className="size-4" />
          </Button>
          {helpOpen ? (
            <div
              className="border-border bg-popover text-popover-foreground absolute right-0 top-full z-50 mt-1 w-72 rounded-md border p-3 text-left text-xs shadow-md"
              role="dialog"
              aria-label="Display control help"
            >
              <p className="mb-2 font-semibold">Room display options</p>
              <ul className="space-y-2">
                <li>
                  <span className="font-medium">Projector</span> — Enlarges the question, board, and
                  scoreboard text for screen-sharing or classroom projection.
                </li>
                <li>
                  <span className="font-medium">Top 5 only</span> — Limits the scoreboard sidebar to
                  the top 5 players so larger classes stay readable.
                </li>
                <li>
                  <span className="font-medium">Sound (speaker)</span> — Mutes or unmutes Jeopardy
                  sound effects (join, reveal, and winner fanfare) in this browser.
                </li>
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </TooltipProvider>
  )
}

function RoomMain(props: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  domainBoard: DomainBoardEntry[]
  playedCellKeys: string[]
  allDry: boolean
  doubleJeopardy: boolean
  setDoubleJeopardy: (v: boolean) => void
  selectedDomain: number | null
  setSelectedDomain: (v: number | null) => void
  hostAction: (runner: () => Promise<unknown>) => Promise<boolean>
  hostRosterMutation: <T>(run: (stateVersion: number) => Promise<T>) => Promise<T>
  actionError: string | null
  missed: MissedReviewItem[] | null
  missedLoading: boolean
  missedError: string | null
  muted: boolean
  sessionId: string
  refetch: () => Promise<void>
  projectorMode: boolean
  selectedBoardTier: number | null
  setSelectedBoardTier: (v: number | null) => void
  timerEnabled: boolean
  timerDurationSec: number
  persistTimerSettings: (patch: {
    timerEnabled?: boolean
    timerDurationSec?: number
  }) => Promise<void>
  onTimerEditingChange: (editing: boolean) => void
  timerSettingsRef: { current: JeopardyTimerSettingsHandle | null }
  assertCanAdvanceAfterTimerSave: () => void
  setupSaving: boolean
  beginSetupSave: () => void
  endSetupSave: () => void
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
  hostRosterMutation,
  sessionId,
  timerEnabled,
  timerDurationSec,
  persistTimerSettings,
  onTimerEditingChange,
  timerSettingsRef,
  assertCanAdvanceAfterTimerSave,
}: Pick<
  Parameters<typeof RoomMain>[0],
  | 'state'
  | 'hostAction'
  | 'hostRosterMutation'
  | 'sessionId'
  | 'timerEnabled'
  | 'timerDurationSec'
  | 'persistTimerSettings'
  | 'onTimerEditingChange'
  | 'timerSettingsRef'
  | 'assertCanAdvanceAfterTimerSave'
>) {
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
          <JeopardyTimerSettings
            ref={timerSettingsRef}
            timerEnabled={timerEnabled}
            timerDurationSec={timerDurationSec}
            onToggle={(enabled) => void persistTimerSettings({ timerEnabled: enabled })}
            onDuration={(sec) =>
              void persistTimerSettings({
                timerDurationSec: clampJeopardyTimerDurationSec(sec),
              })
            }
            onEditingChange={onTimerEditingChange}
          />
        ) : null}
        {state.isHost ? (
          <Button
            onClick={() => {
              timerSettingsRef.current?.flush()
              if (count < 2 && !window.confirm('Fewer than 2 students — start anyway?')) return
              void hostAction(async () => {
                assertCanAdvanceAfterTimerSave()
                await hostRosterMutation((version) =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'start',
                    expectedStateVersion: version,
                  }),
                )
              })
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
  const {
    state,
    domainBoard,
    playedCellKeys,
    allDry,
    doubleJeopardy,
    setDoubleJeopardy,
    selectedDomain,
    setSelectedDomain,
    selectedBoardTier,
    setSelectedBoardTier,
    timerEnabled,
    timerDurationSec,
    persistTimerSettings,
    onTimerEditingChange,
    timerSettingsRef,
    assertCanAdvanceAfterTimerSave,
    hostAction,
    hostRosterMutation,
    beginSetupSave,
    endSetupSave,
    sessionId,
    projectorMode,
    muted,
  } = props
  const persistTileSetup = useCallback(
    (domainKey: number, tierIndex: number, pointValue: 1 | 2) => {
      beginSetupSave()
      void hostAction(() =>
        hostRosterMutation((version) =>
          setJeopardyRoundSetup({
            sessionId,
            domainNumber: domainKey,
            tierIndex,
            pointValue,
            expectedStateVersion: version,
          }),
        ),
      ).finally(() => endSetupSave())
    },
    [beginSetupSave, endSetupSave, hostAction, hostRosterMutation, sessionId],
  )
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
                hostRosterMutation((version) =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'startTiebreaker',
                    expectedStateVersion: version,
                  }),
                ),
              )
            }
          >
            Play sudden-death tiebreaker
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              void hostAction(() =>
                hostRosterMutation((version) =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'declareCoWinners',
                    expectedStateVersion: version,
                  }),
                ),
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
    if (state.status === 'tiebreak' || domainBoard.length === 0) {
      return <p className="text-muted-foreground">Waiting for the next round…</p>
    }
    return (
      <Card className="border-0 shadow-none">
        <CardHeader className="px-0 py-2">
          <CardTitle className="text-base">Live board</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <JeopardyClassicBoard
            board={domainBoard}
            cert={state.cert}
            selectedDomain={state.pendingDomainNumber ?? null}
            selectedTier={
              typeof state.pendingTierIndex === 'number' ? state.pendingTierIndex : null
            }
            doubleJeopardy={state.pendingPointValue === 2}
            projectorMode={projectorMode}
            playedCellKeys={playedCellKeys}
            readOnly
            onPick={() => {}}
          />
        </CardContent>
      </Card>
    )
  }
  return (
    <Card className="flex min-h-0 flex-1 flex-col border-0 shadow-none">
      <CardHeader className="shrink-0 space-y-0 px-0 py-1">
        <CardTitle className="text-base">Round setup</CardTitle>
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col gap-2 space-y-0 px-0 pb-0">
        {state.status === 'tiebreak' ? (
          <Alert>
            <AlertDescription>
              Tiebreaker round — eligible players:{' '}
              {(state.tiebreakNames ?? []).join(', ') || 'tied leaders'}
            </AlertDescription>
          </Alert>
        ) : (
          <JeopardyClassicBoard
            board={domainBoard}
            cert={state.cert}
            selectedDomain={selectedDomain}
            selectedTier={selectedBoardTier}
            doubleJeopardy={doubleJeopardy}
            projectorMode={projectorMode}
            compactHost
            playedCellKeys={playedCellKeys}
            onPick={(domainKey, tierIndex) => {
              setSelectedDomain(domainKey)
              setSelectedBoardTier(tierIndex)
              persistTileSetup(domainKey, tierIndex, doubleJeopardy ? 2 : 1)
            }}
          />
        )}
        <div className="shrink-0 space-y-2 border-t pt-2">
        {state.isHost ? (
          <JeopardyTimerSettings
            ref={timerSettingsRef}
            timerEnabled={timerEnabled}
            timerDurationSec={timerDurationSec}
            onToggle={(enabled) => void persistTimerSettings({ timerEnabled: enabled })}
            onDuration={(sec) =>
              void persistTimerSettings({
                timerDurationSec: clampJeopardyTimerDurationSec(sec),
              })
            }
            onEditingChange={onTimerEditingChange}
          />
        ) : null}
        {!state.round?.isTiebreaker && state.status !== 'tiebreak' ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={doubleJeopardy}
              disabled={state.status === 'tiebreak'}
              onChange={(e) => {
                const next = e.target.checked
                setDoubleJeopardy(next)
                if (next) playJeopardySound('doubleJeopardy', muted)
                if (selectedDomain != null && selectedBoardTier != null) {
                  persistTileSetup(selectedDomain, selectedBoardTier, next ? 2 : 1)
                }
              }}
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
                hostRosterMutation((version) =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'endGame',
                    expectedStateVersion: version,
                  }),
                ),
              )
            }}
          >
            End game
          </Button>
        ) : (
          <Button
            disabled={
              !hostMayClickOpenMainRound(
                allDry,
                state.status,
                selectedDomain,
                selectedBoardTier,
              )
            }
            onClick={() => {
              timerSettingsRef.current?.flush()
              if (state.status === 'tiebreak') {
                void hostAction(async () => {
                  assertCanAdvanceAfterTimerSave()
                  await hostRosterMutation((version) =>
                    advanceJeopardySession({
                      sessionId,
                      action: 'open',
                      expectedStateVersion: version,
                    }),
                  )
                })
                return
              }
              if (selectedDomain == null || selectedBoardTier == null) return
              void hostAction(async () => {
                assertCanAdvanceAfterTimerSave()
                const fresh = await fetchJeopardyState(sessionId)
                const pending = fresh.pendingRoundSetup
                  ? {
                      ready: true,
                      domain: fresh.pendingDomainNumber,
                      tier: fresh.pendingTierIndex,
                      pointValue: fresh.pendingPointValue,
                    }
                  : undefined
                if (
                  !hostCanOpenMainRound(
                    allDry,
                    fresh.status,
                    selectedDomain,
                    selectedBoardTier,
                    doubleJeopardy,
                    pending,
                    false,
                  )
                ) {
                  await hostRosterMutation((version) =>
                    setJeopardyRoundSetup({
                      sessionId,
                      domainNumber: selectedDomain,
                      tierIndex: selectedBoardTier,
                      pointValue: doubleJeopardy ? 2 : 1,
                      expectedStateVersion: version,
                    }),
                  )
                }
                await hostRosterMutation((stateVersion) =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'openMainRound',
                    domainNumber: selectedDomain,
                    tierIndex: selectedBoardTier,
                    pointValue: doubleJeopardy ? 2 : 1,
                    expectedStateVersion: stateVersion,
                  }),
                )
              })
            }}
          >
            Open round
          </Button>
        )}
        </div>
      </CardContent>
    </Card>
  )
}

type AutoLockTarget = {
  roundNumber: number
  roundEndsAt: string
}

function autoLockTargetMatches(
  fresh: Awaited<ReturnType<typeof fetchJeopardyState>>,
  target: AutoLockTarget,
): boolean {
  if (fresh.phase !== 'open') return false
  const round = fresh.round
  if (!round || round.roundNumber !== target.roundNumber) return false
  if (round.roundEndsAt === target.roundEndsAt) return true
  return isPastRoundDeadline(target.roundEndsAt)
}

function sleepMs(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function OpenPhase(props: Parameters<typeof RoomMain>[0]) {
  const {
    state,
    hostAction,
    hostRosterMutation,
    sessionId,
    refetch,
    projectorMode,
    timerDurationSec,
    muted,
  } = props
  const q = state.round?.question
  const roundEndsAt = state.round?.roundEndsAt
  const durationSec = state.round?.roundTimerDurationSec ?? timerDurationSec
  const timerEnabled = Boolean(
    state.round?.roundTimerDurationSec && state.round.roundTimerDurationSec > 0,
  )
  const timerPaused = state.round?.roundTimerPaused ?? !roundEndsAt
  const [autoLockNotice, setAutoLockNotice] = useState<string | null>(null)
  useEffect(() => {
    setAutoLockNotice(null)
  }, [state.round?.roundNumber, state.round?.roundEndsAt])
  const autoLockAtDeadline = useCallback(
    async (target: AutoLockTarget) => {
      if (!state.isHost) return
      setAutoLockNotice(null)
      const maxAttempts = 3
      const backoffMs = [0, 600, 1400]
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const delay = backoffMs[attempt] ?? 1400
        if (delay > 0) await sleepMs(delay)
        try {
          const fresh = await fetchJeopardyState(sessionId)
          if (!autoLockTargetMatches(fresh, target)) {
            await refetch()
            return
          }
          await advanceJeopardySession({
            sessionId,
            action: 'lock',
            expectedStateVersion: fresh.stateVersion,
          })
          await refetch()
          return
        } catch (err) {
          logTimerFailure('autoLockAtDeadline', err, {
            sessionId,
            roundNumber: target.roundNumber,
            attempt: attempt + 1,
            input: target.roundEndsAt,
          })
          const code = parseJeopardyError(err)
          const fresh = await fetchJeopardyState(sessionId).catch(() => null)
          if (fresh && !autoLockTargetMatches(fresh, target)) {
            await refetch()
            return
          }
          const retryable = code === 'STATE_VERSION_CONFLICT' || code === null
          if (retryable && attempt < maxAttempts - 1) {
            continue
          }
          if (fresh && autoLockTargetMatches(fresh, target)) {
            logTimer('error', 'autoLockAtDeadline', 'gave_up', {
              sessionId,
              roundNumber: target.roundNumber,
              attempt: attempt + 1,
            })
            reportCaught('jeopardy-timer-autolock', err)
            setAutoLockNotice(
              'Timer auto-lock could not complete. Use “Lock answers for discussion” when you are ready.',
            )
          }
          await refetch()
          return
        }
      }
    },
    [sessionId, state.isHost, refetch],
  )
  return (
    <QuestionCard state={state} q={q} projectorMode={projectorMode}>
      {timerEnabled ? (
        <JeopardyRoundTimer
          roundEndsAt={roundEndsAt}
          durationSec={durationSec}
          timerEnabled={timerEnabled}
          projectorMode={projectorMode}
          onExpired={
            state.isHost
              ? () => {
                  playJeopardySound('timesUp', muted)
                  const roundNumber = state.round?.roundNumber
                  const endsAt = state.round?.roundEndsAt
                  if (roundNumber == null || !endsAt) return
                  void autoLockAtDeadline({ roundNumber, roundEndsAt: endsAt })
                }
              : undefined
          }
        />
      ) : null}
      {autoLockNotice ? (
        <Alert>
          <AlertDescription>{autoLockNotice}</AlertDescription>
        </Alert>
      ) : null}
      {state.isHost && q ? (
        <JeopardyReadOnlyChoices
          options={q.options}
          multi={q.type === 'multi_select'}
          projectorMode={projectorMode}
        />
      ) : null}
      <StudentAnswerPanel
        state={state}
        sessionId={sessionId}
        refetch={refetch}
        roundEndsAt={roundEndsAt}
      />
      <HostFlagQuestion
        state={state}
        sessionId={sessionId}
        hostAction={hostAction}
        hostRosterMutation={hostRosterMutation}
      />
      {state.isHost ? (
        <div className="flex flex-wrap items-center gap-2">
          {timerEnabled && timerPaused ? (
            <Button
              size="lg"
              className="bg-sky-600 hover:bg-sky-600"
              onClick={() => {
                unlockJeopardyAudio()
                logTimer('info', 'startTimer', 'clicked', {
                  sessionId,
                  timerDurationSec: durationSec,
                  roundNumber: state.round?.roundNumber,
                })
                void hostAction(() =>
                  hostRosterMutation((version) =>
                    advanceJeopardySession({
                      sessionId,
                      action: 'startTimer',
                      expectedStateVersion: version,
                    }),
                  ),
                )
              }}
            >
              Start timer
            </Button>
          ) : null}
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
                hostRosterMutation((version) =>
                  advanceJeopardySession({
                    sessionId,
                    action: 'lock',
                    expectedStateVersion: version,
                  }),
                ),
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
  const { state, hostAction, hostRosterMutation, sessionId, projectorMode } = props
  const votes = state.round?.voteCounts ?? []
  const q = state.round?.question
  return (
    <QuestionCard state={state} q={q} projectorMode={projectorMode}>
      {state.isHost && q ? (
        <JeopardyReadOnlyChoices
          options={q.options}
          multi={q.type === 'multi_select'}
          projectorMode={projectorMode}
        />
      ) : null}
      <VoteBreakdown options={q?.options ?? []} votes={votes} />
      <HostFlagQuestion
        state={state}
        sessionId={sessionId}
        hostAction={hostAction}
        hostRosterMutation={hostRosterMutation}
      />
      {state.isHost ? (
        <Button
          onClick={() =>
            void hostAction(() =>
              hostRosterMutation((version) =>
                advanceJeopardySession({
                  sessionId,
                  action: 'reveal',
                  expectedStateVersion: version,
                }),
              )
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
  const { state, hostAction, hostRosterMutation, sessionId, projectorMode } = props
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
          <HostRevealNav
            state={state}
            sessionId={sessionId}
            hostAction={hostAction}
            hostRosterMutation={hostRosterMutation}
          />
        ) : null}
      </div>
    )
  }
  return (
    <QuestionCard state={state} q={q} projectorMode={projectorMode}>
      {reveal ? (
        <JeopardyRevealPanel
          reveal={reveal}
          options={q?.options ?? []}
          voteCounts={state.round?.voteCounts}
          projectorMode={projectorMode}
        />
      ) : null}
      <HostFlagQuestion
        state={state}
        sessionId={sessionId}
        hostAction={hostAction}
        hostRosterMutation={hostRosterMutation}
      />
      {state.isHost ? (
        <HostRevealNav
          state={state}
          sessionId={sessionId}
          hostAction={hostAction}
          hostRosterMutation={hostRosterMutation}
        />
      ) : null}
    </QuestionCard>
  )
}

function FinishedPhase(props: Parameters<typeof RoomMain>[0]) {
  const { state, missed, missedLoading, missedError, projectorMode } = props
  return (
    <div className="space-y-4">
      <JeopardyPodiumFinish
        standings={state.standings}
        projectorMode={projectorMode}
        title={state.podiumTitle}
      />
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
  projectorMode,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  q: NonNullable<NonNullable<typeof state.round>['question']> | null | undefined
  children?: ReactNode
  projectorMode?: boolean
}) {
  if (!q) return <p className="text-muted-foreground">No question loaded.</p>
  const domain =
    state.round?.domainNumber != null
      ? findDomain(state.cert, state.round.domainNumber)?.title
      : state.round?.isTiebreaker
        ? 'Tiebreaker'
        : 'Clue'
  const clueDollars =
    state.round && !state.round.isTiebreaker && (state.round.clueValue ?? 0) > 0
      ? formatJeopardyDollars(state.round.clueValue!)
      : null
  return (
    <Card className="overflow-hidden border-[#0a1a6b]/40 shadow-lg">
      <div className="bg-[#060CE9] px-4 py-2 text-center text-sm font-bold uppercase tracking-wide text-white">
        {domain}
      </div>
      <CardHeader className="gap-2 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <PermanentQuestionBadge label={q.permanentLabel} className="border-white/40 text-white/90" />
          {clueDollars ? (
            <Badge className="bg-amber-500 text-[#0a1a6b] hover:bg-amber-500">
              {clueDollars}
            </Badge>
          ) : null}
          {state.round?.pointValue === 2 ? (
            <Badge variant="secondary">Double Jeopardy</Badge>
          ) : null}
          {state.round?.isTiebreaker ? <Badge variant="secondary">Tiebreaker</Badge> : null}
        </div>
        <CardTitle className={cn('leading-snug', projectorMode ? 'text-2xl' : 'text-xl')}>
          {q.stem}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  )
}

function HostFlagQuestion({
  state,
  sessionId,
  hostAction,
  hostRosterMutation,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  sessionId: string
  hostAction: (runner: () => Promise<unknown>) => Promise<boolean>
  hostRosterMutation: <T>(run: (stateVersion: number) => Promise<T>) => Promise<T>
}) {
  if (!state.isHost) return null
  if (state.phase !== 'open' && state.phase !== 'discuss' && state.phase !== 'reveal') {
    return null
  }
  if (state.round?.flaggedForReview) {
    return <Badge variant="outline">Flagged for review</Badge>
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        const note = window.prompt('Optional note for reviewers (stem, choices, key, etc.)')
        if (note === null) return
        void hostAction(() =>
          hostRosterMutation((version) =>
            flagJeopardyQuestion({
              sessionId,
              note: note.trim() || undefined,
              expectedStateVersion: version,
            }),
          ),
        )
      }}
    >
      Flag for review
    </Button>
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

function HostRevealNav({
  state,
  sessionId,
  hostAction,
  hostRosterMutation,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  sessionId: string
  hostAction: (runner: () => Promise<unknown>) => Promise<boolean>
  hostRosterMutation: <T>(run: (stateVersion: number) => Promise<T>) => Promise<T>
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() =>
          void hostAction(() =>
            hostRosterMutation((version) =>
              advanceJeopardySession({
                sessionId,
                action: 'next',
                expectedStateVersion: version,
              }),
            )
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
              hostRosterMutation((version) =>
                advanceJeopardySession({
                  sessionId,
                  action: 'endGame',
                  expectedStateVersion: version,
                }),
              ),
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
  roundEndsAt,
}: {
  state: NonNullable<ReturnType<typeof useJeopardySync>['state']>
  sessionId: string
  refetch: () => Promise<void>
  roundEndsAt?: string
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
  const timerExpired = roundEndsAt ? isPastRoundDeadline(roundEndsAt) : false
  const timerWaiting =
    state.phase === 'open' &&
    Boolean(state.round?.roundTimerDurationSec) &&
    !state.round?.roundTimerStarted
  const canAnswer =
    state.phase === 'open' &&
    state.viewerRole !== 'spectator' &&
    state.mySubmissionStatus !== 'watching' &&
    !state.isHost &&
    !timerExpired &&
    !timerWaiting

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
      playJeopardySound('buzzIn', readJeopardyMuted())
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
      if (code === 'TIMER_NOT_STARTED') {
        setSubmitError(jeopardyErrorLabel('TIMER_NOT_STARTED'))
        await refetch()
        return
      }
      setSubmitError(code ? jeopardyErrorLabel(code) : 'Submit failed')
    }
  }

  if (!q || state.isHost) return null

  return (
    <div className="space-y-3">
      {timerWaiting ? (
        <p className="text-muted-foreground text-sm">
          The host is reading the clue aloud — the timer will start soon.
        </p>
      ) : null}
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
        <Button disabled={selected.length === 0 || timerExpired} onClick={() => void onSubmit()}>
          {state.mySubmissionStatus === 'submitted' ? 'Update answer' : 'Submit'}
        </Button>
      ) : (
        <p className="text-muted-foreground text-sm">
          {state.mySubmissionStatus === 'watching'
            ? 'Watching this tiebreaker round.'
            : timerWaiting
              ? 'Wait for the host to start the timer, then choose and submit.'
              : timerExpired
                ? 'Time is up — answers are locked.'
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
            {item.whyCorrect || item.optionBreakdown?.length ? (
              <JeopardyRevealPanel
                reveal={{
                  correctDisplayedIndexes:
                    item.correctDisplayedIndexes ??
                    item.correctAnswerTexts.map((text) =>
                      item.options.findIndex((opt) => opt === text),
                    ),
                  correctAnswerTexts: item.correctAnswerTexts,
                  explanation: item.explanation,
                  whyCorrect: item.whyCorrect ?? item.explanation,
                  optionBreakdown: item.optionBreakdown ?? [],
                }}
                options={item.options}
              />
            ) : (
              <p className="text-sm">{item.explanation}</p>
            )}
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
