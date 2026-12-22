import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import type { DomainBoardEntry } from '@/lib/jeopardy/types'
import { findDomain } from '../../../shared/domains.ts'
import {
  boardCellKey,
  displayDollarAmount,
  jeopardyBoardColumns,
} from '../../../shared/jeopardy/boardGrid.ts'

export function JeopardyClassicBoard({
  board,
  cert,
  selectedDomain,
  selectedTier,
  doubleJeopardy,
  projectorMode,
  compactHost,
  playedCellKeys,
  readOnly,
  onPick,
}: {
  board: DomainBoardEntry[]
  cert: 'clf' | 'aif'
  selectedDomain: number | null
  selectedTier: number | null
  doubleJeopardy: boolean
  projectorMode?: boolean
  /** Tighter tile sizing for single-screen host layout. */
  compactHost?: boolean
  playedCellKeys?: readonly string[]
  readOnly?: boolean
  onPick: (domainKey: number, tierIndex: number) => void
}) {
  const playedSet = useMemo(
    () => new Set(playedCellKeys ?? []),
    [playedCellKeys],
  )
  const realDomains = board.filter((entry) => entry.domainNumber != null)
  const columns = jeopardyBoardColumns(realDomains, -1, playedSet)
  if (columns.length === 0) {
    return <p className="text-muted-foreground text-sm">Loading board…</p>
  }

  const tileMinH = compactHost
    ? 'min-h-[clamp(2.25rem,6.2vh,4.25rem)]'
    : 'min-h-[clamp(3rem,8vh,6.5rem)]'
  const headerMinH = compactHost ? 'min-h-[2.75rem]' : 'min-h-[3.5rem]'
  const tileText = compactHost
    ? projectorMode
      ? 'text-2xl sm:text-3xl'
      : 'text-xl sm:text-2xl'
    : projectorMode
      ? 'text-4xl sm:text-5xl'
      : 'text-3xl sm:text-4xl'

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-x-auto',
        compactHost ? 'max-h-[min(52vh,34rem)]' : 'min-h-[calc(100svh-14rem)]',
      )}
    >
      <div
        className={cn(
          'inline-grid min-h-0 w-full flex-1 gap-1 rounded-lg border-2 border-[#0a1a6b] bg-[#060CE9] shadow-lg',
          compactHost ? 'p-1' : 'gap-1.5 p-2',
        )}
        style={{
          gridTemplateColumns: `repeat(${columns.length}, minmax(${projectorMode ? '7rem' : compactHost ? '4.5rem' : '5.5rem'}, 1fr))`,
          gridAutoRows: '1fr',
        }}
      >
        {columns.map((column) => {
          const domainNum = column.entry.domainNumber
          if (domainNum == null) return null
          const title =
            findDomain(cert, domainNum)?.title ?? column.entry.label
          const shortTitle =
            title.length > 22 ? `${title.slice(0, 20)}…` : title
          return (
            <div key={String(column.domainKey)} className="flex min-h-0 flex-col gap-0.5">
              <JeopardyCategoryHeader
                title={shortTitle}
                fullTitle={title}
                projectorMode={projectorMode}
                compactHost={compactHost}
                className={headerMinH}
              />
              {column.cells.map((cell) => {
                const isSelected =
                  selectedDomain === cell.domainKey &&
                  selectedTier === cell.tierIndex
                const dollars = displayDollarAmount(
                  cell.dollarValue,
                  doubleJeopardy ? 2 : 1,
                )
                const cleared = cell.cleared
                const tileLabel = cleared
                  ? `${title}, cleared`
                  : `${title}, $${dollars}${isSelected ? ', selected' : ''}`
                return (
                  <button
                    key={cell.tierIndex}
                    type="button"
                    disabled={readOnly || cleared || !cell.pickable}
                    aria-disabled={readOnly || cleared || !cell.pickable}
                    aria-label={tileLabel}
                    aria-pressed={isSelected && !cleared}
                    onClick={() => {
                      if (readOnly || cleared || !cell.pickable) return
                      onPick(cell.domainKey, cell.tierIndex)
                    }}
                    data-cell={boardCellKey(cell.domainKey, cell.tierIndex)}
                    className={cn(
                      'jeopardy-tile flex flex-1 items-center justify-center rounded-sm border-2 font-bold tabular-nums transition',
                      tileMinH,
                      tileText,
                      cleared
                        ? 'cursor-not-allowed border-[#060CE9] bg-[#060CE9] text-transparent'
                        : 'border-amber-600/80 bg-gradient-to-b from-amber-300 to-amber-500 text-[#0a1a6b] shadow hover:from-amber-200 hover:to-amber-400',
                      isSelected &&
                        !cleared &&
                        'ring-2 ring-white ring-offset-2 ring-offset-[#060CE9]',
                    )}
                  >
                    {cleared ? '' : `$${dollars}`}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function JeopardyCategoryHeader({
  title,
  fullTitle,
  projectorMode,
  compactHost,
  className,
}: {
  title: string
  fullTitle: string
  projectorMode?: boolean
  compactHost?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center border-b border-[#2d3ae0] px-1 py-1 text-center font-bold uppercase leading-tight tracking-wide text-white',
        compactHost ? 'text-[10px] sm:text-xs' : projectorMode ? 'text-sm sm:text-base' : 'text-xs sm:text-sm',
        className,
      )}
      title={fullTitle}
    >
      {title}
    </div>
  )
}