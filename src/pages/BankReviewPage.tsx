import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { dataClient } from '@/lib/amplifyData'
import { currentUserIsBankReviewer } from '@/lib/bankAccess'
import {
  answerKeyMode,
  applyAnswerSelection,
  dominantWrongOption,
  missRateSummary,
  repairStoredChoices,
} from '../../shared/bankReview.ts'
import { PermanentQuestionBadge } from '@/components/bank/PermanentQuestionBadge'
import type { CertTrackId } from '../../shared/domains.ts'
import { formatPermanentQuestionLabel } from '../../shared/permanentQuestionNumber.ts'
import type { CertTrack } from '../../shared/questionBank.ts'

type ReviewItem = {
  id: string
  cert: string
  stem: string
  options: string[]
  correctIndexes: number[]
  multiSelect: boolean
  explanations: string[]
  tags: string[]
  status: string
  sourceFile?: string
  questionNumber?: number
  permanentNumber?: number
  notes?: string
  currencyQuarantined?: boolean
  currencyRejectReason?: string
  studentReportCount?: number
  missCount?: number
  attemptCount?: number
  wrongOptionCountsJson?: string
}

const STATUSES = ['pending_review', 'valid', 'needs_edit', 'retire'] as const

type StatusCounts = Record<(typeof STATUSES)[number], number>

const EMPTY_COUNTS: StatusCounts = {
  pending_review: 0,
  valid: 0,
  needs_edit: 0,
  retire: 0,
}

function readPayload(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') {
    return JSON.parse(data) as Record<string, unknown>
  }
  if (data && typeof data === 'object') return data as Record<string, unknown>
  return {}
}

function readCounts(raw: unknown): StatusCounts {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_COUNTS }
  const row = raw as Record<string, unknown>
  const next = { ...EMPTY_COUNTS }
  for (const key of STATUSES) {
    const value = Number(row[key])
    next[key] = Number.isFinite(value) ? value : 0
  }
  return next
}

export function BankReviewPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [cert, setCert] = useState<CertTrackId>('clf')
  // Review ingest is complete: pending_review is empty. Default to remaining edit work.
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('needs_edit')
  const [flagged, setFlagged] = useState(false)
  const [items, setItems] = useState<ReviewItem[]>([])
  const [counts, setCounts] = useState<StatusCounts>(EMPTY_COUNTS)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [keys, setKeys] = useState<Record<string, number[]>>({})
  const [choices, setChoices] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [flaggedTotal, setFlaggedTotal] = useState(0)
  const [nextOffset, setNextOffset] = useState<number | null>(null)

  useEffect(() => {
    void currentUserIsBankReviewer().then(setAllowed)
  }, [])

  async function loadQueue(opts?: { append?: boolean; offset?: number }) {
    const append = Boolean(opts?.append)
    const offset = append ? (opts?.offset ?? nextOffset ?? 0) : 0
    setBusy(true)
    setError(null)
    try {
      const { data, errors } = await dataClient.queries.listBankReviewQueue({
        cert,
        status,
        limit: 20,
        flagged,
        ...(flagged ? { offset } : {}),
      })
      if (errors?.length) {
        throw new Error(errors.map((item) => item.message).join('; '))
      }
      const payload = readPayload(data)
      const nextItems = Array.isArray(payload.items)
        ? (payload.items as ReviewItem[])
        : []
      setItems((current) => (append ? [...current, ...nextItems] : nextItems))
      setCounts(readCounts(payload.counts))
      setFlaggedTotal(Number(payload.flaggedTotal) || 0)
      setNextOffset(
        typeof payload.nextOffset === 'number' ? payload.nextOffset : null,
      )
      if (!append) {
        setKeys({})
        setChoices({})
        setNotes({})
      }
      setLoaded(true)
    } catch (err) {
      if (!append) {
        setItems([])
        setCounts(EMPTY_COUNTS)
        setFlaggedTotal(0)
        setNextOffset(null)
      }
      setLoaded(true)
      setError(err instanceof Error ? err.message : 'Could not load the queue')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!allowed) return
    void loadQueue()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when filters or access change
  }, [allowed, cert, status, flagged])

  async function decide(item: ReviewItem, next: 'valid' | 'needs_edit' | 'retire') {
    const selected = keys[item.id] ?? item.correctIndexes ?? []
    const options = choices[item.id] ?? item.options ?? []
    const repaired = repairStoredChoices(
      item.options ?? [],
      options,
      selected,
      item.stem,
      item.correctIndexes?.length ?? 0,
    )
    if (!repaired.ok) {
      setError(repaired.reason)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { errors } = await dataClient.mutations.setBankItemStatus({
        id: item.id,
        status: next,
        notes: notes[item.id] ?? item.notes ?? '',
        optionsJson: JSON.stringify(repaired.options),
        correctIndexesJson: JSON.stringify(repaired.correctIndexes),
      })
      if (errors?.length) {
        throw new Error(errors.map((item) => item.message).join('; '))
      }
      if (flagged) {
        setItems((current) => current.filter((row) => row.id !== item.id))
        setFlaggedTotal((total) => Math.max(0, total - 1))
        setNextOffset((offset) =>
          offset == null ? null : Math.max(0, offset - 1),
        )
      } else {
        await loadQueue()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the decision')
    } finally {
      setBusy(false)
    }
  }

  if (allowed === null) {
    return <p className="text-muted-foreground text-sm">Checking access…</p>
  }

  if (!allowed) {
    return (
      <Alert>
        <AlertTitle>Bank validation is for reviewers</AlertTitle>
        <AlertDescription>
          Instructors and teaching assistants certify questions. This
          sign-in cannot certify questions.
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Validate bank</h1>
        <p className="text-muted-foreground text-sm">
          Instructors and teaching assistants use the same actions. Clear a
          wrong choice and type the correct answer, then press Key on that
          row. Mark the item valid, needs edit, or retire. A single-answer
          item keeps one key. Choose TWO and Choose THREE items need that
          many keys. Practice stays closed to anything that is not valid. The
          first ingest is already reviewed, so pending review is empty — use
          needs edit (or valid / retire) to browse the remaining items. Each
          load returns up to 20 rows. Flagged only can load more when a burst
          of reports is waiting. For the offline quality pass, run{' '}
          <code>npm run quality:banks</code> and open{' '}
          <code>question-banks/quality-reports/dry-run.md</code>. This hosted
          page cannot read that local file.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="review-cert">Track</Label>
          <select
            id="review-cert"
            className="border-input bg-background h-9 rounded-md border px-3 text-sm"
            value={cert}
            onChange={(event) => setCert(event.target.value as CertTrackId)}
          >
            <option value="clf">CLF-C02</option>
            <option value="aif">AIF-C01</option>
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="review-status">Status</Label>
          <select
            id="review-status"
            className="border-input bg-background h-9 rounded-md border px-3 text-sm"
            value={status}
            disabled={flagged}
            onChange={(event) =>
              setStatus(event.target.value as (typeof STATUSES)[number])
            }
          >
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {value.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </div>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={flagged}
            onChange={(event) => setFlagged(event.target.checked)}
          />
          Flagged only
        </label>
        <Button type="button" disabled={busy} onClick={() => void loadQueue()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Load queue
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
        <span className="font-medium">
          Needs edit: {counts.needs_edit.toLocaleString()}
        </span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">
          Valid: {counts.valid.toLocaleString()}
        </span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">
          Retire: {counts.retire.toLocaleString()}
        </span>
        <span className="text-muted-foreground">·</span>
        <span className="text-muted-foreground">
          Pending: {counts.pending_review.toLocaleString()}
        </span>
        <span className="text-muted-foreground">
          ({cert.toUpperCase()})
        </span>
        {flagged && loaded ? (
          <>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground">
              Flagged: {items.length.toLocaleString()} of{' '}
              {flaggedTotal.toLocaleString()}
              {flaggedTotal > items.length
                ? ` · ${(flaggedTotal - items.length).toLocaleString()} remaining`
                : ''}
            </span>
          </>
        ) : null}
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not update the bank</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loaded && items.length === 0 && !error ? (
        <p className="text-muted-foreground text-sm">
          {flagged
            ? `No flagged ${cert.toUpperCase()} items in this page. Currency rejects and student reports show here after staff load the flagged queue.`
            : status === 'pending_review'
              ? 'No pending items — the CLF/AIF ingest has already been classified. Switch status to needs edit to work the remaining queue, or valid / retire to browse those sets.'
              : `No ${status.replaceAll('_', ' ')} items for ${cert.toUpperCase()} in this page. Try the other track or status.`}
        </p>
      ) : null}

      {items.map((item) => {
        const selected = keys[item.id] ?? item.correctIndexes ?? []
        const optionText = choices[item.id] ?? item.options ?? []
        const correct = new Set(selected)
        const mode = answerKeyMode(item.stem, item.correctIndexes?.length ?? 0)
        const repaired = repairStoredChoices(
          item.options ?? [],
          optionText,
          selected,
          item.stem,
          item.correctIndexes?.length ?? 0,
        )
        return (
          <Card key={item.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                {item.permanentNumber != null ? (
                  <PermanentQuestionBadge
                    label={formatPermanentQuestionLabel(
                      item.cert as CertTrack,
                      item.permanentNumber,
                    )}
                  />
                ) : null}
              </div>
              <CardTitle className="text-base">{item.stem}</CardTitle>
              <CardDescription>
                {item.cert.toUpperCase()}
                {item.sourceFile ? ` · ${item.sourceFile}` : ''}
                {item.questionNumber ? ` · file #${item.questionNumber}` : ''}
                {mode === 'multi' ? ' · Choose more than one' : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <p className="text-muted-foreground text-xs">
                {mode === 'single'
                  ? 'Edit a wrong choice, then press Key on the correct answer.'
                  : 'Edit a wrong choice, then press Key on each correct answer.'}
              </p>
              {optionText.map((option, index) => (
                <div key={`${item.id}-${index}`} className="flex items-start gap-2">
                  <button
                    type="button"
                    aria-pressed={correct.has(index)}
                    aria-label={
                      correct.has(index)
                        ? `Choice ${index + 1} is the key`
                        : `Mark choice ${index + 1} as the key`
                    }
                    className={
                      correct.has(index)
                        ? 'border-input bg-muted focus-visible:border-ring focus-visible:ring-ring/50 mt-1 shrink-0 rounded-md border px-2 py-1 text-xs focus-visible:ring-3'
                        : 'text-muted-foreground hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-ring/50 mt-1 shrink-0 rounded-md border border-transparent px-2 py-1 text-xs focus-visible:ring-3'
                    }
                    onClick={() =>
                      setKeys((current) => ({
                        ...current,
                        [item.id]: applyAnswerSelection(
                          mode,
                          current[item.id] ?? item.correctIndexes ?? [],
                          index,
                          optionText.length,
                        ),
                      }))
                    }
                  >
                    {correct.has(index) ? <Badge>Key</Badge> : 'Mark'}
                  </button>
                  <textarea
                    aria-label={`Choice ${index + 1}`}
                    rows={2}
                    className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 min-w-0 flex-1 rounded-md border px-3 py-2 text-sm focus-visible:ring-3"
                    value={option}
                    onChange={(event) =>
                      setChoices((current) => {
                        const existing = current[item.id] ?? [...(item.options ?? [])]
                        const next = [...existing]
                        next[index] = event.target.value
                        return { ...current, [item.id]: next }
                      })
                    }
                  />
                </div>
              ))}
              {repaired.ok ? null : (
                <p className="text-destructive text-sm">{repaired.reason}</p>
              )}
              {item.tags?.length ? (
                <p className="text-muted-foreground text-xs">
                  Tags: {item.tags.join(', ')}
                </p>
              ) : null}
              {item.explanations?.[0] ? (
                <p className="text-sm">{item.explanations[0]}</p>
              ) : null}
              {item.currencyQuarantined ? (
                <p className="text-sm">
                  Currency check flagged this item
                  {item.currencyRejectReason
                    ? `: ${item.currencyRejectReason}`
                    : '.'}{' '}
                  Marking it valid clears the flag. Students cannot draw it
                  until then.
                </p>
              ) : null}
              {(item.studentReportCount ?? 0) > 0 ? (
                <p className="text-sm">
                  Students reported this item {item.studentReportCount} time
                  {item.studentReportCount === 1 ? '' : 's'}.
                </p>
              ) : null}
              {(() => {
                const rate = missRateSummary(item)
                const dominant = dominantWrongOption(item.wrongOptionCountsJson)
                if (!rate) return null
                return (
                  <p className="text-muted-foreground text-xs">
                    Missed {rate.misses} of {rate.attempts} attempts (
                    {rate.missRate}%)
                    {dominant
                      ? ` · most common wrong choice is option ${dominant.index + 1} (${dominant.count})`
                      : ''}
                  </p>
                )
              })()}
              <Label htmlFor={`notes-${item.id}`}>Review note</Label>
              <textarea
                id={`notes-${item.id}`}
                rows={2}
                className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                value={notes[item.id] ?? item.notes ?? ''}
                onChange={(event) =>
                  setNotes((current) => ({
                    ...current,
                    [item.id]: event.target.value,
                  }))
                }
              />
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || !repaired.ok}
                onClick={() => void decide(item, 'valid')}
              >
                Valid
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !repaired.ok}
                onClick={() => void decide(item, 'needs_edit')}
              >
                Needs edit
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !repaired.ok}
                onClick={() => void decide(item, 'retire')}
              >
                Retire
              </Button>
            </CardFooter>
          </Card>
        )
      })}

      {flagged && nextOffset != null ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => void loadQueue({ append: true, offset: nextOffset })}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Load more flagged
          {flaggedTotal > items.length
            ? ` (${(flaggedTotal - items.length).toLocaleString()} remaining)`
            : ''}
        </Button>
      ) : null}
    </div>
  )
}
