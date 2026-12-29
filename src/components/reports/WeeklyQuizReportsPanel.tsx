import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { reportCaught } from '@/lib/errorLog'
import { weeklyQuizQuery } from '@/lib/weeklyQuizApi'

type Dashboard = {
  weeks: Array<{
    week: number
    topic: string
    submitted: number
    missed: number
    classAverage: number | null
    released?: boolean
    students: Array<{
      username: string
      submitted: boolean
      percent: number | null
    }>
  }>
  aggregate: Array<{
    username: string
    percent: number
    quizzesTaken: number
    missed: number
  }>
}

export function WeeklyQuizReportsPanel() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void weeklyQuizQuery<Dashboard>('weeklyQuizStaffDashboard')
      .then((value) => {
        if (!cancelled) setDashboard(value)
      })
      .catch((err: unknown) => {
        reportCaught('weekly-quiz.reports', err)
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Weekly quiz reports are unavailable.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function download() {
    setBusy(true)
    try {
      const file = await weeklyQuizQuery<{ csv: string }>('exportWeeklyQuizCsv')
      const blob = new Blob([file.csv], { type: 'text/csv' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'weekly-quiz-results.csv'
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      reportCaught('weekly-quiz.csv', err)
      setError(err instanceof Error ? err.message : 'CSV export failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Weekly quizzes</h2>
          <p className="text-muted-foreground text-sm">
            Scores evaluate understanding. They are not official grades. Missed quizzes are
            counted, not scored as zero.
          </p>
        </div>
        <Button type="button" className="min-h-12" disabled={busy} onClick={() => void download()}>
          {busy ? 'Exporting…' : 'Export CSV'}
        </Button>
      </div>
      {error ? (
        <p className="text-destructive mt-3 text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {!dashboard && !error ? (
        <p className="text-muted-foreground mt-3 text-sm" aria-busy="true">
          Loading weekly quiz results…
        </p>
      ) : null}
      {dashboard ? (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="font-medium">By week</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {dashboard.weeks.map((week) => (
                <li key={week.week} className="rounded-lg border px-3 py-2">
                  Week {week.week} · {week.topic}:{' '}
                  {week.released === false
                    ? 'not released'
                    : `${week.submitted} submitted, ${week.missed} missed, average ${week.classAverage ?? 'n/a'}`}
                  <ul className="text-muted-foreground mt-2 space-y-1">
                    {week.students.map((student) => (
                      <li key={`${week.week}-${student.username}`}>
                        {student.username}:{' '}
                        {student.submitted ? `${student.percent}%` : 'missed'}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="font-medium">Across weeks</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {dashboard.aggregate.map((row) => (
                <li key={row.username} className="rounded-lg border px-3 py-2">
                  {row.username}: {row.percent}% · {row.quizzesTaken} taken · {row.missed} missed
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </section>
  )
}
