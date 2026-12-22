import { optionChoiceLabel } from '../../../shared/jeopardy/revealExplanations.ts'
import { cn } from '@/lib/utils'

export function JeopardyReadOnlyChoices({
  options,
  multi,
  projectorMode,
}: {
  options: string[]
  multi?: boolean
  projectorMode?: boolean
}) {
  return (
    <div className="space-y-2">
      {multi ? (
        <p className="text-muted-foreground text-sm">Choices (students select on their devices)</p>
      ) : null}
      <ul className="grid gap-2 sm:grid-cols-2">
        {options.map((option, index) => (
          <li
            key={`${index}-${option.slice(0, 24)}`}
            className={cn(
              'rounded-md border-2 border-slate-300/80 bg-slate-100/90 px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800/80 dark:text-slate-100',
              projectorMode && 'text-lg',
            )}
          >
            <span className="mr-2 font-bold tabular-nums">{optionChoiceLabel(index)}</span>
            <span>{option}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}