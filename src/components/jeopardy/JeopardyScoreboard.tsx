import { Flame } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { rankStandings } from '@/lib/jeopardy/ranking'
import type { JeopardyViewerState } from '@/lib/jeopardy/types'
import {
  formatJeopardyDollars,
  formatJeopardyScoreDelta,
} from '../../../shared/jeopardy/clueValue.ts'

type Props = {
  state: JeopardyViewerState
  projectorMode?: boolean
  compactTopN?: number
  className?: string
  onRename?: (studentSub: string, displayName: string) => void
  onHide?: (studentSub: string, hidden: boolean) => void
}

function deltaLabel(delta: number): string {
  return formatJeopardyScoreDelta(delta)
}

function ScoreboardList({
  rows,
  state,
  projectorMode,
  onRename,
  onHide,
}: {
  rows: ReturnType<typeof rankStandings>
  state: JeopardyViewerState
  projectorMode?: boolean
  onRename?: Props['onRename']
  onHide?: Props['onHide']
}) {
  const showOpen = state.phase === 'open'
  const showDelta = state.phase === 'reveal'
  return (
    <ul className={cn('space-y-1', projectorMode && 'text-base')}>
      {rows.map((row) => (
        <li
          key={row.renameSub ?? `${row.rankLabel}-${row.displayName}`}
          className={cn(
            'flex items-center gap-2 rounded-md border px-2 py-1.5',
            row.isYou && 'border-primary/40 bg-primary/5',
            row.isWinner && 'border-amber-400/60 bg-amber-500/10',
          )}
        >
          <span className="text-muted-foreground w-8 shrink-0 text-xs font-semibold tabular-nums">
            {row.rankLabel}
          </span>
          <span className="min-w-0 flex-1 truncate font-medium">
            {row.displayName}
            {row.hidden ? (
              <span className="text-muted-foreground ml-1 text-[10px]">(hidden)</span>
            ) : null}
          </span>
          {row.currentStreak >= 3 ? (
            <span
              className="inline-flex items-center gap-0.5 text-orange-500"
              aria-label={`${row.currentStreak} correct in a row`}
            >
              <Flame className="size-3.5" aria-hidden />
              <span className="text-xs font-semibold tabular-nums">{row.currentStreak}</span>
            </span>
          ) : null}
          <span className="font-semibold tabular-nums">{formatJeopardyDollars(row.score)}</span>
          {showDelta ? (
            <span className="text-muted-foreground w-8 text-right text-xs tabular-nums">
              {deltaLabel(row.lastRoundDelta)}
            </span>
          ) : null}
          {showOpen && row.openStatus ? (
            <Badge
              variant={row.openStatus === 'submitted' ? 'default' : 'secondary'}
              className="text-[10px]"
            >
              {row.openStatus === 'submitted'
                ? 'Submitted'
                : row.openStatus === 'watching'
                  ? 'Watching'
                  : 'Waiting'}
            </Badge>
          ) : null}
          {state.isHost && row.renameSub && onRename ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground text-[10px] underline"
              onClick={() => {
                const next = window.prompt('Display name', row.displayName)
                if (next?.trim()) onRename(row.renameSub!, next.trim())
              }}
            >
              Rename
            </button>
          ) : null}
          {state.isHost && row.renameSub && onHide ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground text-[10px] underline"
              onClick={() => onHide(row.renameSub!, !row.hidden)}
            >
              {row.hidden ? 'Unhide' : 'Hide'}
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

export function JeopardyScoreboardSidebar(props: Props) {
  const { state, projectorMode, compactTopN, className } = props
  let rows = rankStandings(state.standings)
  if (compactTopN && compactTopN > 0) {
    const you = rows.find((row) => row.isYou)
    const top = rows.slice(0, compactTopN)
    rows = you && !top.some((row) => row.isYou) ? [...top, you] : top
  }
  return (
    <aside
      className={cn(
        'border-border bg-card/80 flex w-[300px] shrink-0 flex-col border-l p-3',
        projectorMode && 'text-lg',
        className,
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight">Scoreboard</h2>
        {state.round?.pointValue === 2 ? (
          <Badge variant="secondary" className="font-bold">
            Double Jeopardy
          </Badge>
        ) : null}
      </div>
      <ScoreboardList
        rows={rows}
        state={state}
        projectorMode={projectorMode}
        onRename={props.onRename}
        onHide={props.onHide}
      />
    </aside>
  )
}

export function JeopardyScoreboardMobileBar({
  state,
  onOpen,
}: {
  state: JeopardyViewerState
  onOpen: () => void
}) {
  const ranked = rankStandings(state.standings)
  const you = ranked.find((row) => row.isYou)
  const leader = ranked[0]
  return (
    <div className="border-border bg-card/95 fixed inset-x-0 bottom-0 z-40 border-t px-4 py-2 xl:hidden">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 text-left text-sm"
        onClick={onOpen}
      >
        <span>
          {you ? (
            <>
              You: <strong>{you.rankLabel}</strong> · {formatJeopardyDollars(you.score)}
            </>
          ) : (
            'Standings'
          )}
        </span>
        {leader ? (
          <span className="text-muted-foreground truncate">
            Leader: {leader.displayName} ({formatJeopardyDollars(leader.score)})
          </span>
        ) : null}
      </button>
    </div>
  )
}