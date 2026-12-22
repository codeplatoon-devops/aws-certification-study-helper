import { cn } from '@/lib/utils'
import type { DomainBoardEntry } from '@/lib/jeopardy/types'
import { findDomain } from '../../../shared/domains.ts'
import {
  displayDollarAmount,
  jeopardyBoardColumns,
} from '../../../shared/jeopardy/boardGrid.ts'
import { UNTAGGED_DOMAIN_NUMBER } from '../../../shared/jeopardy/constants.ts'

export function JeopardyClassicBoard({
  board,
  cert,
  selectedDomain,
  selectedTier,
  doubleJeopardy,
  onPick,
}: {
  board: DomainBoardEntry[]
  cert: 'clf' | 'aif'
  selectedDomain: number | null
  selectedTier: number | null
  doubleJeopardy: boolean
  onPick: (domainKey: number, tierIndex: number) => void
}) {
  const columns = jeopardyBoardColumns(board, UNTAGGED_DOMAIN_NUMBER)
  if (columns.length === 0) {
    return <p className="text-muted-foreground text-sm">Loading board…</p>
  }

  return (
    <div className="overflow-x-auto">
      <div
        className="inline-grid min-w-full gap-1 rounded-lg border-2 border-[#0a1a6b] bg-[#060CE9] p-2 shadow-lg"
        style={{
          gridTemplateColumns: `repeat(${columns.length}, minmax(5.5rem, 1fr))`,
        }}
      >
        {columns.map((column) => {
          const title =
            column.entry.domainNumber == null
              ? column.entry.label
              : (findDomain(cert, column.entry.domainNumber)?.title ??
                column.entry.label)
          const shortTitle =
            title.length > 22 ? `${title.slice(0, 20)}…` : title
          return (
            <div key={String(column.domainKey)} className="flex flex-col gap-1">
              <JeopardyCategoryHeader title={shortTitle} fullTitle={title} />
              {[...column.cells].reverse().map((cell) => {
                const isSelected =
                  selectedDomain === cell.domainKey &&
                  selectedTier === cell.tierIndex
                const dollars = displayDollarAmount(
                  cell.dollarValue,
                  doubleJeopardy ? 2 : 1,
                )
                return (
                  <button
                    key={cell.tierIndex}
                    type="button"
                    disabled={cell.depleted}
                    onClick={() => onPick(cell.domainKey, cell.tierIndex)}
                    className={cn(
                      'jeopardy-tile min-h-12 rounded-sm border-2 font-bold tabular-nums transition',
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
}: {
  title: string
  fullTitle: string
}) {
  return (
    <div
      className="flex min-h-[4.5rem] items-center justify-center border-b border-[#2d3ae0] px-1 py-2 text-center text-[0.65rem] font-bold uppercase leading-tight tracking-wide text-white sm:text-xs"
      title={fullTitle}
    >
      {title}
    </div>
  )
}