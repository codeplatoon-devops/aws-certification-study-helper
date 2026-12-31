import { useEffect, useMemo, useState } from 'react'
import { QuizText } from '@/components/QuizText'
import { Button } from '@/components/ui/button'
import { reportCaught } from '@/lib/errorLog'
import { weeklyQuizMutation, weeklyQuizQuery } from '@/lib/weeklyQuizApi'

type Week = { week: number; topic: string }
type FileRow = { relativePath: string; day: string; included: boolean; skipReason?: string }
type Option = { id: string; text: string }
type Question = {
  id: string
  prompt: string
  status: string
  day: string
  sourceFile: string
  sourceQuote?: string
  flags: string[]
  options: Option[]
  correctOptionId: string
  explanations: Record<string, string>
}
type WeekStatus = {
  approved: number
  drafts: number
  releaseId: string | null
  status: string
  voidedIds: string[]
  frozen: Array<{ id: string; prompt: string }>
}

export function WeeklyQuizManagePage() {
  const [weeks, setWeeks] = useState<Week[]>([])
  const [week, setWeek] = useState(7)
  const [files, setFiles] = useState<FileRow[]>([])
  const [notices, setNotices] = useState<string[]>([])
  const [questions, setQuestions] = useState<Question[]>([])
  const [status, setStatus] = useState<WeekStatus | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [jobStatus, setJobStatus] = useState<string | null>(null)
  const [regenerating, setRegenerating] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<Question | null>(null)

  useEffect(() => {
    void weeklyQuizQuery<Week[]>('listWeeklyQuizWeeks')
      .then((rows) => {
        setWeeks(rows)
        if (rows[0]) void loadWeek(rows[0].week)
      })
      .catch((err: unknown) => {
        reportCaught('weekly-quiz.weeks', err)
        setError(err instanceof Error ? err.message : 'Could not load weeks.')
      })
    // Load the first quiz week once the week list arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function loadWeek(nextWeek: number) {
    setWeek(nextWeek)
    setBusy('Loading files…')
    setError(null)
    try {
      const listing = await weeklyQuizQuery<{ files: FileRow[]; notices: string[] }>(
        'weeklyQuizCurriculumFiles',
        { week: nextWeek },
      )
      setFiles(listing.files)
      setNotices(listing.notices)
      setQuestions(await weeklyQuizQuery<Question[]>('listWeeklyQuizQuestions', { week: nextWeek }))
      setStatus(await weeklyQuizQuery<WeekStatus>('weeklyQuizWeekStatus', { week: nextWeek }))
    } catch (err) {
      reportCaught('weekly-quiz.files', err)
      setError(err instanceof Error ? err.message : 'Could not load this week.')
    } finally {
      setBusy(null)
    }
  }

  async function generate() {
    setBusy('Starting generation…')
    setError(null)
    try {
      const job = await weeklyQuizMutation<{ id: string; status: string }>(
        'startWeeklyQuizGeneration',
        { week },
      )
      setRegenerating(false)
      setJobId(job.id)
      setJobStatus(job.status)
    } catch (err) {
      reportCaught('weekly-quiz.generate', err)
      setError(err instanceof Error ? err.message : 'Generation did not start.')
    } finally {
      setBusy(null)
    }
  }

  useEffect(() => {
    if (!jobId) return
    const timer = window.setInterval(() => {
      void weeklyQuizQuery<{ status: string }>('weeklyQuizGenerationStatus', { jobId })
        .then((job) => {
          setJobStatus(job.status)
          if (job.status === 'ready' || job.status === 'failed') {
            window.clearInterval(timer)
            void loadWeek(week)
          }
        })
        .catch((err: unknown) => reportCaught('weekly-quiz.job', err))
    }, 2000)
    return () => window.clearInterval(timer)
  }, [jobId, week])

  async function review(questionId: string, action: string, editsJson?: string) {
    setBusy(action === 'approve' ? 'Approving…' : 'Saving review…')
    try {
      await weeklyQuizMutation('reviewWeeklyQuizQuestion', { questionId, action, editsJson })
      setEditingId(null)
      setEditDraft(null)
      await loadWeek(week)
    } catch (err) {
      reportCaught('weekly-quiz.review', err)
      setError(err instanceof Error ? err.message : 'Review failed.')
    } finally {
      setBusy(null)
    }
  }

  async function regenerate(questionId: string) {
    setBusy('Regenerating…')
    try {
      const job = await weeklyQuizMutation<{ id: string; status: string }>(
        'regenerateWeeklyQuizQuestion',
        { questionId },
      )
      setRegenerating(true)
      setJobId(job.id)
      setJobStatus(job.status)
    } catch (err) {
      reportCaught('weekly-quiz.regenerate', err)
      setError(err instanceof Error ? err.message : 'Could not regenerate that question.')
    } finally {
      setBusy(null)
    }
  }

  async function release() {
    setBusy('Releasing…')
    try {
      await weeklyQuizMutation<{ id: string }>('releaseWeeklyQuiz', { week })
      await loadWeek(week)
    } catch (err) {
      reportCaught('weekly-quiz.release', err)
      setError(err instanceof Error ? err.message : 'Release failed.')
    } finally {
      setBusy(null)
    }
  }

  async function closeQuiz() {
    if (!status?.releaseId) return
    setBusy('Closing…')
    try {
      await weeklyQuizMutation('closeWeeklyQuiz', { releaseId: status.releaseId })
      await loadWeek(week)
    } catch (err) {
      reportCaught('weekly-quiz.close', err)
      setError(err instanceof Error ? err.message : 'Could not close the quiz.')
    } finally {
      setBusy(null)
    }
  }

  async function reopenQuiz() {
    if (!status?.releaseId) return
    setBusy('Reopening…')
    try {
      await weeklyQuizMutation('reopenWeeklyQuiz', { releaseId: status.releaseId })
      await loadWeek(week)
    } catch (err) {
      reportCaught('weekly-quiz.reopen', err)
      setError(err instanceof Error ? err.message : 'Could not reopen the quiz.')
    } finally {
      setBusy(null)
    }
  }

  const draftsByDay = useMemo(() => {
    const groups = new Map<string, Question[]>()
    for (const question of questions) {
      const list = groups.get(question.day) ?? []
      list.push(question)
      groups.set(question.day, list)
    }
    return [...groups.entries()]
  }, [questions])

  const approved = status?.approved ?? questions.filter((row) => row.status === 'approved').length
  const draftsLeft = status?.drafts ?? questions.filter((row) => row.status === 'draft').length

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Manage weekly quiz</h1>
        <p className="text-muted-foreground text-sm">
          Review Day 1–4 drafts, approve 12 questions, then release. Students see one open quiz.
        </p>
      </div>
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      <label className="text-sm">
        Week
        <select
          className="border-input mt-1 flex min-h-12 w-full rounded-md border px-3"
          value={week}
          onChange={(event) => {
            void loadWeek(Number(event.target.value))
          }}
        >
          {(weeks.length ? weeks : [{ week: 7, topic: 'Terraform intro' }]).map((row) => (
            <option key={row.week} value={row.week}>
              Week {row.week} · {row.topic}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm">
        {approved} approved · {draftsLeft} still in draft
        {status?.status && status.status !== 'none' ? ` · release ${status.status}` : ''}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          className="min-h-12"
          disabled={Boolean(busy) || jobStatus === 'queued' || jobStatus === 'running'}
          onClick={() => void generate()}
        >
          {busy === 'Starting generation…' ? busy : 'Generate quiz'}
        </Button>
        <Button type="button" className="min-h-12" disabled={Boolean(busy)} onClick={() => void release()}>
          {busy === 'Releasing…' ? busy : 'Release quiz'}
        </Button>
        {status?.status === 'open' ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-12"
            disabled={Boolean(busy)}
            onClick={() => void closeQuiz()}
          >
            {busy === 'Closing…' ? busy : 'Close quiz'}
          </Button>
        ) : null}
        {status?.status === 'closed' ? (
          <Button
            type="button"
            variant="outline"
            className="min-h-12"
            disabled={Boolean(busy)}
            onClick={() => void reopenQuiz()}
          >
            {busy === 'Reopening…' ? busy : 'Reopen quiz'}
          </Button>
        ) : null}
      </div>
      {busy && busy !== 'Starting generation…' && busy !== 'Releasing…' ? (
        <p className="text-muted-foreground text-sm" aria-live="polite">
          {busy}
        </p>
      ) : null}
      {jobStatus ? (
        <p className="text-sm" aria-live="polite">
          Generation: {jobStatus}
        </p>
      ) : null}
      {jobStatus === 'failed' && regenerating ? (
        <p className="text-sm">
          No usable replacement was found, so the original draft was kept.
        </p>
      ) : null}
      {jobStatus === 'failed' && !regenerating ? (
        <div className="flex flex-wrap gap-2">
          {[...new Set(files.map((file) => file.day))].map((day) => (
            <Button
              key={day}
              type="button"
              variant="outline"
              className="min-h-12"
              disabled={Boolean(busy)}
              onClick={() => {
                void weeklyQuizMutation('startWeeklyQuizGeneration', { week, retryDay: day })
                  .then((job) => {
                    const next = job as { id: string; status: string }
                    setJobId(next.id)
                    setJobStatus(next.status)
                  })
                  .catch((err: unknown) => {
                    reportCaught('weekly-quiz.retry', err)
                    setError(err instanceof Error ? err.message : 'Retry did not start.')
                  })
              }}
            >
              Retry {day}
            </Button>
          ))}
        </div>
      ) : null}
      {notices.map((notice) => (
        <p key={notice} className="text-sm">
          {notice}
        </p>
      ))}
      <section>
        <h2 className="font-medium">Files</h2>
        {files.length === 0 && !busy ? (
          <p className="text-muted-foreground mt-2 text-sm">
            No curriculum files for this week yet. Upload them before generating.
          </p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm">
            {files.map((file) => (
              <li key={file.relativePath}>
                {file.included ? 'Use' : 'Skip'} · {file.day} · {file.relativePath}
                {file.skipReason ? ` (${file.skipReason})` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-6">
        <h2 className="font-medium">Drafts</h2>
        {questions.length === 0 ? (
          <p className="text-muted-foreground text-sm">Generate a quiz to review drafts.</p>
        ) : null}
        {draftsByDay.map(([day, rows]) => (
          <div key={day} className="space-y-3">
            <h3 className="text-sm font-medium">{day}</h3>
            {rows.map((question) => {
              const editing = editingId === question.id && editDraft
              return (
                <article key={question.id} className="rounded-xl border p-4">
                  {editing ? (
                    <div className="space-y-3">
                      <label className="block text-sm">
                        Prompt
                        <textarea
                          className="border-input mt-1 min-h-24 w-full rounded-md border px-3 py-2"
                          value={editDraft.prompt}
                          onChange={(event) =>
                            setEditDraft({ ...editDraft, prompt: event.target.value })
                          }
                        />
                      </label>
                      {editDraft.options.map((option, index) => (
                        <label key={option.id} className="block text-sm">
                          Option {index + 1}
                          <input
                            className="border-input mt-1 flex min-h-12 w-full rounded-md border px-3"
                            value={option.text}
                            onChange={(event) => {
                              const options = editDraft.options.map((row) =>
                                row.id === option.id ? { ...row, text: event.target.value } : row,
                              )
                              setEditDraft({ ...editDraft, options })
                            }}
                          />
                          <textarea
                            className="border-input mt-1 min-h-16 w-full rounded-md border px-3 py-2"
                            value={editDraft.explanations[option.id] ?? ''}
                            onChange={(event) =>
                              setEditDraft({
                                ...editDraft,
                                explanations: {
                                  ...editDraft.explanations,
                                  [option.id]: event.target.value,
                                },
                              })
                            }
                          />
                        </label>
                      ))}
                      <label className="block text-sm">
                        Correct option
                        <select
                          className="border-input mt-1 flex min-h-12 w-full rounded-md border px-3"
                          value={editDraft.correctOptionId}
                          onChange={(event) =>
                            setEditDraft({ ...editDraft, correctOptionId: event.target.value })
                          }
                        >
                          {editDraft.options.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.text}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : (
                    <>
                      <p className="font-medium">
                        <QuizText text={question.prompt} />
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {question.status} · {question.sourceFile}
                        {question.flags?.length ? ` · ${question.flags.join(', ')}` : ''}
                      </p>
                      {question.sourceQuote ? (
                        <figure className="mt-2 text-xs">
                          <figcaption className="text-muted-foreground">
                            {question.flags?.includes('quote-unverified')
                              ? 'Passage found before the prompt was edited. Students will not see it.'
                              : 'Passage found in that file'}
                          </figcaption>
                          <blockquote className="mt-1 border-l-2 pl-3 whitespace-pre-wrap">
                            {question.sourceQuote}
                          </blockquote>
                        </figure>
                      ) : null}
                      <ul className="mt-2 text-sm">
                        {question.options.map((option) => (
                          <li key={option.id}>
                            {option.id === question.correctOptionId ? '✓ ' : ''}
                            <QuizText text={option.text} />
                            {question.explanations?.[option.id] ? (
                              <span className="text-muted-foreground block">
                                {question.explanations[option.id]}
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {editing ? (
                      <>
                        <Button
                          type="button"
                          className="min-h-12"
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void review(
                              question.id,
                              'edit',
                              JSON.stringify({
                                prompt: editDraft.prompt,
                                options: editDraft.options,
                                correctOptionId: editDraft.correctOptionId,
                                explanations: editDraft.explanations,
                              }),
                            )
                          }
                        >
                          Save edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-12"
                          disabled={Boolean(busy)}
                          onClick={() => {
                            setEditingId(null)
                            setEditDraft(null)
                          }}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          type="button"
                          className="min-h-12"
                          disabled={
                            Boolean(busy) ||
                            question.status === 'approved' ||
                            approved >= 12
                          }
                          onClick={() => void review(question.id, 'approve')}
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-12"
                          disabled={Boolean(busy) || question.status === 'rejected'}
                          onClick={() => void review(question.id, 'reject')}
                        >
                          Reject
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-12"
                          disabled={Boolean(busy) || question.status === 'rejected'}
                          onClick={() => {
                            setEditingId(question.id)
                            setEditDraft({
                              ...question,
                              explanations: { ...question.explanations },
                              options: question.options.map((option) => ({ ...option })),
                            })
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-12"
                          disabled={
                            Boolean(busy) ||
                            question.status !== 'draft' ||
                            jobStatus === 'queued' ||
                            jobStatus === 'running'
                          }
                          onClick={() => void regenerate(question.id)}
                        >
                          Regenerate
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        ))}
      </section>
      {status?.releaseId ? (
        <section className="space-y-3">
          <h2 className="font-medium">Released questions</h2>
          {(status.frozen ?? []).map((question) => (
              <article key={`void-${question.id}`} className="rounded-xl border p-4">
                <p className="text-sm">
                  <QuizText text={question.prompt} />
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 min-h-12"
                  disabled={Boolean(busy) || status.voidedIds.includes(question.id)}
                  onClick={() => {
                    void weeklyQuizMutation('voidWeeklyQuizQuestion', {
                      releaseId: status.releaseId,
                      questionId: question.id,
                    })
                      .then(() => loadWeek(week))
                      .catch((err: unknown) => {
                        reportCaught('weekly-quiz.void', err)
                        setError(err instanceof Error ? err.message : 'Could not void that question.')
                      })
                  }}
                >
                  {status.voidedIds.includes(question.id) ? 'Voided' : 'Void question'}
                </Button>
              </article>
            ))}
        </section>
      ) : null}
    </div>
  )
}
