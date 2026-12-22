import { cn } from '@/lib/utils'
import type { DomainBoardEntry } from '@/lib/jeopardy/types'
import { findDomain } from '../../../shared/domains.ts'
import {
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
  onPick,
}: {
  board: DomainBoardEntry[]
  cert: 'clf' | 'aif'
  selectedDomain: number | null
  selectedTier: number | null
  doubleJeopardy: boolean
  projectorMode?: boolean
  onPick: (domainKey: number, tierIndex: number) => void
}) {
  const realDomains = board.filter((entry) => entry.domainNumber != null)
  const columns = jeopardyBoardColumns(realDomains, -1)
  if (columns.length === 0) {
    return <p className="text-muted-foreground text-sm">Loading board…</p>
  }

  return (
    <div className="min-h-[calc(100svh-14rem)] flex flex-1 flex-col overflow-x-auto">
      <div
        className="inline-grid min-h-0 w-full flex-1 gap-1.5 rounded-lg border-2 border-[#0a1a6b] bg-[#060CE9] p-2 shadow-lg"
        style={{
          gridTemplateColumns: `repeat(${columns.length}, minmax(${projectorMode ? '7rem' : '5.5rem'}, 1fr))`,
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
            <div key={String(column.domainKey)} className="flex min-h-0 flex-col gap-1">
              <JeopardyCategoryHeader
                title={shortTitle}
                fullTitle={title}
                projectorMode={projectorMode}
              />
              {[...column.cells].reverse().map((cell) => {
                const isSelected =
                  selectedDomain === cell.domainKey &&
                  selectedTier === cell.tierIndex
                const dollars = displayDollarAmount(
                  cell.dollarValue,
                  doubleJeopardy ? 2 : 1,
                )
                const tileLabel = `${title}, $${dollars}${cell.depleted ? ', used' : isSelected ? ', selected' : ''}`
                return (
                  <button
                    key={cell.tierIndex}
                    type="button"
                    disabled={cell.depleted}
                    aria-label={tileLabel}
                    aria-pressed={isSelected && !cell.depleted}
                    onClick={() => onPick(cell.domainKey, cell.tierIndex)}
                    className={cn(
                      'jeopardy-tile flex min-h-[clamp(4.5rem,11vh,9rem)] flex-1 items-center justify-center rounded-sm border-2 font-bold tabular-nums transition',
                      projectorMode ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-4xl',
                      cell.depleted
                        ? 'cursor-not-allowed border-transparent bg-[#1a2678]/40 text-[#1a2678]'
                        : 'border-amber-600/80 bg-gradient-to-b from-amber-300 to-amber-500 text-[#0a1a6b] shadow hover:from-amber-200 hover:to-amber-400',
                      isSelected && !cell.depleted && 'ring-2 ring-white ring-offset-2 ring-offset-[#060CE9]',
                    )}
                  >
                    ${dollars}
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
}: {
  title: string
  fullTitle: string
  projectorMode?: boolean
}) {
  return (
    <div
      className={cn(
        'flex min-h-[4.5rem] shrink-0 items-center justify-center border-b border-[#2d3ae0] px-1 py-2 text-center font-bold uppercase leading-tight tracking-wide text-white',
        projectorMode ? 'text-sm sm:text-base' : 'text-xs sm:text-sm',
      )}
      title={fullTitle}
    >
      {title}
    </div>
  )
}