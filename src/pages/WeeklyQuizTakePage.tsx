import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { QuizText } from '@/components/QuizText'
import { Button, buttonVariants } from '@/components/ui/button'
import { reportCaught } from '@/lib/errorLog'
import { weeklyQuizMutation } from '@/lib/weeklyQuizApi'
import { cn } from '@/lib/utils'

type Option = { id: string; text: string }
type Question = {
  id: string
  prompt: string
  options: Option[]
  sourceFile?: string
  sourceQuote?: string
  correctOptionId?: string
  explanations?: Record<string, string>
}
type Attempt = {
  releaseId: string
  week: number
  submitted: boolean
  answers: Record<string, string>
  correct?: number
  total?: number
  percent?: number
  questions: Question[]
}

export function WeeklyQuizTakePage() {
  const { releaseId = '' } = useParams()
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<string | null>(null)
  const stemId = useId()

  useEffect(() => {
    let cancelled = false
    void weeklyQuizMutation<Attempt>('startWeeklyQuizAttempt', { releaseId })
      .then((value) => {
        if (!cancelled) setAttempt(value)
      })
      .catch((err: unknown) => {
        reportCaught('weekly-quiz.start', err)
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not open the quiz.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [releaseId])

  const question = attempt?.questions[index]
  const selected = question ? attempt?.answers[question.id] : undefined
  const last = attempt ? index === attempt.questions.length - 1 : false
  const unanswered = attempt
    ? attempt.questions.filter((row) => !attempt.answers[row.id]).length
    : 0

  const progress = useMemo(() => {
    if (!attempt) return ''
    return `Question ${index + 1} of ${attempt.questions.length}`
  }, [attempt, index])

  async function choose(optionId: string) {
    if (!attempt || !question || attempt.submitted) return
    const previous = attempt
    setAttempt({
      ...attempt,
      answers: { ...attempt.answers, [question.id]: optionId },
    })
    setBusy(true)
    setSaveState('Saving…')
    setError(null)
    try {
      await weeklyQuizMutation('saveWeeklyQuizAnswer', {
        releaseId,
        questionId: question.id,
        optionId,
      })
      setSaveState('Saved')
    } catch (err) {
      reportCaught('weekly-quiz.save', err)
      setAttempt(previous)
      setError(err instanceof Error ? err.message : 'Could not save that answer.')
      setSaveState(null)
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const value = await weeklyQuizMutation<Attempt>('submitWeeklyQuizAttempt', { releaseId })
      setAttempt(value)
    } catch (err) {
      reportCaught('weekly-quiz.submit', err)
      setError(err instanceof Error ? err.message : 'Could not submit the quiz.')
    } finally {
      setBusy(false)
    }
  }

  if (error && !attempt) {
    return (
      <p className="text-destructive text-sm" role="alert">
        {error}
      </p>
    )
  }
  if (!attempt || !question) {
    return (
      <p className="text-muted-foreground text-sm" aria-busy="true">
        Opening quiz…
      </p>
    )
  }

  if (attempt.submitted) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <h1 className="text-2xl font-semibold tracking-tight">Week {attempt.week} results</h1>
        <p className="text-sm">
          {attempt.correct} of {attempt.total} correct ({attempt.percent}%). Instructors and TAs
          can see this score.
        </p>
        {attempt.questions.map((row, rowIndex) => {
          const given = attempt.answers[row.id]
          return (
            <section key={row.id} className="rounded-xl border p-4">
              <h2 className="font-medium">
                {rowIndex + 1}. <QuizText text={row.prompt} />
              </h2>
              <ul className="mt-3 space-y-2">
                {row.options.map((option) => (
                  <li key={option.id} className="text-sm">
                    <QuizText text={option.text} />
                    {option.id === row.correctOptionId ? ' · correct' : ''}
                    {option.id === given && option.id !== row.correctOptionId ? ' · your answer' : ''}
                    {row.explanations?.[option.id] ? (
                      <span className="text-muted-foreground block">{row.explanations[option.id]}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
              {row.sourceFile ? (
                <p className="text-muted-foreground mt-2 text-xs">Source: {row.sourceFile}</p>
              ) : null}
              {row.sourceQuote ? (
                <blockquote className="text-muted-foreground mt-1 border-l-2 pl-3 text-xs whitespace-pre-wrap">
                  {row.sourceQuote}
                </blockquote>
              ) : null}
            </section>
          )
        })}
        <Link to="/quiz/history" className={cn(buttonVariants({ variant: 'outline' }), 'min-h-12 w-fit')}>
          Quiz history
        </Link>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Week {attempt.week} quiz</h1>
        <p className="text-muted-foreground text-sm">{progress}</p>
      </div>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      <section className="rounded-xl border p-4">
        <h2 id={stemId} className="text-lg font-medium">
          <QuizText text={question.prompt} />
        </h2>
        {/* Named by the stem as shown, so the code fence marks are not read aloud. */}
        <div className="mt-4 flex flex-col gap-3" role="radiogroup" aria-labelledby={stemId}>
          {question.options.map((option) => (
            <Button
              key={option.id}
              type="button"
              variant={selected === option.id ? 'default' : 'outline'}
              // An option can run to several lines, so the button grows with it.
              className="h-auto min-h-12 justify-start py-2 text-left whitespace-normal"
              role="radio"
              aria-checked={selected === option.id}
              disabled={busy}
              onClick={() => {
                void choose(option.id)
              }}
            >
              <QuizText text={option.text} />
            </Button>
          ))}
        </div>
        <p className="text-muted-foreground mt-3 text-sm" aria-live="polite">
          {saveState}
        </p>
      </section>
      {last && unanswered > 0 ? (
        <p className="text-sm">
          {unanswered} unanswered {unanswered === 1 ? 'question counts' : 'questions count'} as
          incorrect. You can still submit.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          className="min-h-12"
          disabled={index === 0 || busy}
          onClick={() => setIndex((value) => value - 1)}
        >
          Previous
        </Button>
        {last ? (
          <Button type="button" className="min-h-12" disabled={busy} onClick={() => void submit()}>
            {busy ? 'Submitting…' : 'Submit quiz'}
          </Button>
        ) : (
          <Button
            type="button"
            className="min-h-12"
            disabled={busy}
            onClick={() => setIndex((value) => value + 1)}
          >
            Next
          </Button>
        )}
      </div>
    </div>
  )
}
