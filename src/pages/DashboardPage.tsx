import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CalendarCheck, ClipboardList, Layers } from 'lucide-react'
import { currentUserIsBankReviewer } from '@/lib/bankAccess'
import { useStudentProfile } from '@/auth/student-profile-context'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { listAttempts, type Attempt } from '@/lib/attempts'
import { reportCaught } from '@/lib/errorLog'
import { buttonVariants } from '@/components/ui/button'
import {
  COHORT_SCHEDULE_VISIBLE,
  loadCycleSchedule,
  pickStudyNow,
  scopeFromSession,
  type CycleSchedule,
} from '@/lib/schedule'
import { buildTopicBreakdown, weakTopicsScope } from '@/lib/topics'
import { cn } from '@/lib/utils'
import { isOfficialBankAttempt } from '../../shared/readiness.ts'
import { weeklyQuizQuery } from '@/lib/weeklyQuizApi'

export function DashboardPage() {
  const { preferredName } = useStudentProfile()
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [attemptsReady, setAttemptsReady] = useState(false)
  const [schedule, setSchedule] = useState<CycleSchedule | null>(null)
  const [scheduleReady, setScheduleReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [canCertify, setCanCertify] = useState(false)
  const [openQuiz, setOpenQuiz] = useState<{ releaseId: string; week: number } | null>(null)

  useEffect(() => {
    void currentUserIsBankReviewer().then(setCanCertify)
  }, [])

  useEffect(() => {
    let cancelled = false
    void weeklyQuizQuery<{ open: { releaseId: string; week: number; submitted: boolean } | null }>(
      'weeklyQuizHome',
    )
      .then((home) => {
        if (!cancelled && home.open && !home.open.submitted) {
          setOpenQuiz({ releaseId: home.open.releaseId, week: home.open.week })
        }
      })
      .catch(() => {
        if (!cancelled) setOpenQuiz(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const rows = await listAttempts(0)
        if (!cancelled) setAttempts(rows)
      } catch (err) {
        if (!cancelled) {
          reportCaught('dashboard.attempts', err)
          setError(err instanceof Error ? err.message : 'Failed to load attempts')
        }
      } finally {
        if (!cancelled) setAttemptsReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!COHORT_SCHEDULE_VISIBLE) return
    let cancelled = false
    ;(async () => {
      try {
        const data = await loadCycleSchedule()
        if (!cancelled) {
          setSchedule(data)
          setScheduleReady(true)
        }
      } catch {
        if (!cancelled) {
          setSchedule(null)
          setScheduleReady(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const studyNow = useMemo(
    () => (schedule ? pickStudyNow(schedule) : null),
    [schedule],
  )
  const focusScope = studyNow?.focus ? scopeFromSession(studyNow.focus) : null
  const practiceTo = focusScope
    ? `/practice?scope=${encodeURIComponent(focusScope)}&source=schedule`
    : '/practice'
  const weakScope = weakTopicsScope(
    buildTopicBreakdown(attempts.filter(isOfficialBankAttempt)),
  )
  const recommendTo = practiceTo
  const recommendLabel = focusScope ? 'Practice this week’s focus' : 'Start practice'

  const modes = [
    {
      to: '/practice',
      title: 'Practice',
      detail: 'Bank drills and full exams',
      icon: ClipboardList,
    },
    {
      to: '/flashcards',
      title: 'Flashcards',
      detail: 'Spaced review decks',
      icon: Layers,
    },
    {
      to: '/review',
      title: 'Review today',
      detail: 'Due cards and misses',
      icon: CalendarCheck,
    },
  ] as const

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Study</h1>
          <p className="text-muted-foreground text-sm">
            Welcome back, {preferredName}. Pick how you want to study.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCertify ? (
            <Link
              to="/bank-review"
              className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}
            >
              Validate bank
            </Link>
          ) : null}
          {attemptsReady ? (
            <Link to={recommendTo} className={cn(buttonVariants())}>
              {recommendLabel}
            </Link>
          ) : (
            <span
              className={cn(buttonVariants({ variant: 'secondary' }), 'pointer-events-none opacity-70')}
              aria-busy="true"
            >
              Choosing practice…
            </span>
          )}
        </div>
      </div>

      {error ? (
        <p className="text-destructive text-sm">{error}</p>
      ) : null}

      {openQuiz ? (
        <Link
          to={`/quiz/${openQuiz.releaseId}`}
          className={cn(buttonVariants(), 'min-h-12 w-fit')}
        >
          Week {openQuiz.week} quiz is open
        </Link>
      ) : null}

      {weakScope ? (
        <p className="text-muted-foreground text-sm">
          Weak-topic drills are not domain-filtered yet. Start a verified-bank
          drill or full exam. The set is a random sample of valid questions.
        </p>
      ) : null}

      {COHORT_SCHEDULE_VISIBLE && scheduleReady && studyNow?.focus ? (
        <p className="text-muted-foreground text-sm">
          <span className="text-foreground font-medium">This week: </span>
          {studyNow.focus.label}
          {studyNow.focus.date ? ` · ${studyNow.focus.date}` : ''}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        {modes.map(({ to, title, detail, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className="border-border bg-card hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-ring flex flex-col gap-3 rounded-xl border p-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <span className="bg-brand-muted text-brand-muted-foreground flex size-10 items-center justify-center rounded-lg">
              <Icon className="size-5" aria-hidden />
            </span>
            <span>
              <span className="block text-sm font-semibold">{title}</span>
              <span className="text-muted-foreground text-xs">{detail}</span>
            </span>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Sources</CardTitle>
          <CardDescription>
            Upload and manage the materials Tutor and optional AI practice use.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            to="/materials"
            className={cn(buttonVariants({ variant: 'outline' }), 'gap-2')}
          >
            <BookOpen className="size-4" aria-hidden />
            Open materials
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
