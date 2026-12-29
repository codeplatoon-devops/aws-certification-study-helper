import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { currentUserIsBankReviewer } from '@/lib/bankAccess'
import { reportCaught } from '@/lib/errorLog'
import { weeklyQuizQuery } from '@/lib/weeklyQuizApi'
import { cn } from '@/lib/utils'

type Home = {
  role: string
  open: null | {
    releaseId: string
    week: number
    topic?: string
    submitted: boolean
  }
}

export function WeeklyQuizPage() {
  const [home, setHome] = useState<Home | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [staff, setStaff] = useState(false)

  useEffect(() => {
    void currentUserIsBankReviewer().then(setStaff)
  }, [])

  useEffect(() => {
    let cancelled = false
    void weeklyQuizQuery<Home>('weeklyQuizHome')
      .then((value) => {
        if (!cancelled) setHome(value)
      })
      .catch((err: unknown) => {
        reportCaught('weekly-quiz.home', err)
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load the weekly quiz.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Weekly quiz</h1>
        <p className="text-muted-foreground text-sm">
          One scored attempt. Instructors and TAs can see results. This quiz checks
          understanding and is not an official grade.
        </p>
      </div>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      {!home && !error ? (
        <p className="text-muted-foreground text-sm" aria-busy="true">
          Checking for an open quiz…
        </p>
      ) : null}
      {home?.role === 'staff' ? (
        <Card>
          <CardHeader>
            <CardTitle>Staff review</CardTitle>
            <CardDescription>
              Generate, approve, and release this week’s quiz from Manage quiz.
              Students take the open release from this page.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {home?.open ? (
        <Card>
          <CardHeader>
            <CardTitle>
              Week {home.open.week}
              {home.open.topic ? ` · ${home.open.topic}` : ''}
            </CardTitle>
            <CardDescription>
              {home.open.submitted
                ? 'You already submitted this quiz. You can reread the explanations.'
                : '12 questions. Answers save as you go.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              to={`/quiz/${home.open.releaseId}`}
              className={cn(buttonVariants(), 'min-h-12')}
            >
              {home.open.submitted ? 'Review results' : 'Start quiz'}
            </Link>
          </CardContent>
        </Card>
      ) : home && home.role !== 'staff' ? (
        <Card>
          <CardHeader>
            <CardTitle>No quiz is open</CardTitle>
            <CardDescription>
              Your instructor will release this week’s quiz after review.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Link to="/quiz/history" className={cn(buttonVariants({ variant: 'outline' }), 'min-h-12 w-fit')}>
          Quiz history
        </Link>
        {staff ? (
          <Link to="/quiz/manage" className={cn(buttonVariants({ variant: 'outline' }), 'min-h-12 w-fit')}>
            Manage quiz
          </Link>
        ) : null}
      </div>
    </div>
  )
}
