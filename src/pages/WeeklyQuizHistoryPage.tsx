import { useEffect, useState } from 'react'
import { reportCaught } from '@/lib/errorLog'
import { weeklyQuizQuery } from '@/lib/weeklyQuizApi'

type History = {
  weeks: Array<{ week: number; releaseId?: string; correct: number; total: number; percent: number }>
  aggregate: { correct: number; total: number; percent: number; quizzesTaken: number }
}

export function WeeklyQuizHistoryPage() {
  const [history, setHistory] = useState<History | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void weeklyQuizQuery<History>('weeklyQuizHistory')
      .then((value) => {
        if (!cancelled) setHistory(value)
      })
      .catch((err: unknown) => {
        reportCaught('weekly-quiz.history', err)
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load quiz history.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Quiz history</h1>
      <p className="text-muted-foreground text-sm">
        Only you see this list. Instructors and TAs see class results on Cohort reports.
      </p>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {!history && !error ? (
        <p className="text-muted-foreground text-sm" aria-busy="true">
          Loading history…
        </p>
      ) : null}
      {history ? (
        <>
          <p className="text-sm">
            Running total: {history.aggregate.correct} of {history.aggregate.total} (
            {history.aggregate.percent}%) across {history.aggregate.quizzesTaken} quizzes.
          </p>
          {history.weeks.length === 0 ? (
            <p className="text-muted-foreground text-sm">No submitted quizzes yet.</p>
          ) : (
            <ul className="space-y-2">
              {history.weeks.map((row) => (
                <li key={row.releaseId ?? `${row.week}-${row.correct}`} className="rounded-lg border px-3 py-3 text-sm">
                  Week {row.week}: {row.correct}/{row.total} ({row.percent}%)
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  )
}
