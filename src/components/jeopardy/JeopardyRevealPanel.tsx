import type { RoundKeyJson } from '../../../shared/jeopardy/graderBridge.ts'
import { optionChoiceLabel } from '../../../shared/jeopardy/revealExplanations.ts'
import { cn } from '@/lib/utils'

export function JeopardyRevealPanel({
  reveal,
  options,
  voteCounts,
  projectorMode,
}: {
  reveal: RoundKeyJson
  options: string[]
  voteCounts?: number[] | null
  projectorMode?: boolean
}) {
  const correctSet = new Set(reveal.correctDisplayedIndexes)
  const breakdown = reveal.optionBreakdown ?? []
  const general = reveal.learningSummary ?? reveal.explanation

  return (
    <div className={cn('space-y-4', projectorMode && 'text-lg')}>
      <ul className="grid gap-2">
        {options.map((option, index) => {
          const correct = correctSet.has(index)
          const votes = voteCounts?.[index]
          const wrongNote = breakdown[index]
          return (
            <li
              key={`${index}-${option.slice(0, 20)}`}
              className={cn(
                'rounded-md border-2 px-3 py-2',
                correct
                  ? 'border-green-600/60 bg-green-500/10'
                  : 'border-border bg-muted/30',
              )}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p>
                  <span className="mr-2 font-bold">{optionChoiceLabel(index)}</span>
                  {option}
                  {correct ? (
                    <span className="ml-2 text-sm font-semibold text-green-700 dark:text-green-400">
                      ✓ Correct
                    </span>
                  ) : null}
                </p>
                {typeof votes === 'number' ? (
                  <span className="text-muted-foreground text-sm tabular-nums">
                    {votes} vote{votes === 1 ? '' : 's'}
                  </span>
                ) : null}
              </div>
              {correct && (reveal.whyCorrect || reveal.explanation) ? (
                <p className="mt-2 text-sm">
                  <span className="font-semibold">Why this answer is correct: </span>
                  {reveal.whyCorrect || reveal.explanation}
                </p>
              ) : wrongNote ? (
                <p className="mt-2 text-sm">
                  <span className="font-semibold">Why choice {optionChoiceLabel(index).replace('.', '')} is wrong: </span>
                  {wrongNote}
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
      {general ? (
        <div className="rounded-md border border-blue-500/30 bg-blue-500/5 p-3 text-sm">
          <p className="font-semibold">Learning breakdown</p>
          <p className="mt-1">{general}</p>
        </div>
      ) : null}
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