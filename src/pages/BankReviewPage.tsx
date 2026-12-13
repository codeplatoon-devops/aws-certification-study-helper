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
import type { CertTrackId } from '../../shared/domains.ts'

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
}

const STATUSES = ['pending_review', 'valid', 'needs_edit', 'retire'] as const

function readPayload(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') {
    return JSON.parse(data) as Record<string, unknown>
  }
  if (data && typeof data === 'object') return data as Record<string, unknown>
  return {}
}

export function BankReviewPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [cert, setCert] = useState<CertTrackId>('clf')
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('pending_review')
  const [items, setItems] = useState<ReviewItem[]>([])
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void currentUserIsBankReviewer().then(setAllowed)
  }, [])

  async function loadQueue() {
    setBusy(true)
    setError(null)
    try {
      const { data, errors } = await dataClient.queries.listBankReviewQueue({
        cert,
        status,
        limit: 8,
      })
      if (errors?.length) {
        throw new Error(errors.map((item) => item.message).join('; '))
      }
      const payload = readPayload(data)
      setItems(Array.isArray(payload.items) ? (payload.items as ReviewItem[]) : [])
    } catch (err) {
      setItems([])
      setError(err instanceof Error ? err.message : 'Could not load the queue')
    } finally {
      setBusy(false)
    }
  }

  async function decide(id: string, next: 'valid' | 'needs_edit' | 'retire') {
    setBusy(true)
    setError(null)
    try {
      const { errors } = await dataClient.mutations.setBankItemStatus({
        id,
        status: next,
        notes: notes[id] ?? '',
      })
      if (errors?.length) {
        throw new Error(errors.map((item) => item.message).join('; '))
      }
      setItems((current) => current.filter((item) => item.id !== id))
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
          Instructors and TAs in the Cognito group bank-reviewers mark
          questions valid, needs edit, or retire. Students do not see
          unvalidated items. This sign-in is not in that group.
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Validate bank</h1>
        <p className="text-muted-foreground text-sm">
          CLF and AIF items stay out of Practice until you mark them valid.
          Highlighted options are the stored key.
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
        <Button type="button" disabled={busy} onClick={() => void loadQueue()}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          Load queue
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not update the bank</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No items in this view. Load the queue after the ingest has landed.
        </p>
      ) : null}

      {items.map((item) => {
        const correct = new Set(item.correctIndexes ?? [])
        return (
          <Card key={item.id}>
            <CardHeader>
              <CardTitle className="text-base">{item.stem}</CardTitle>
              <CardDescription>
                {item.cert.toUpperCase()}
                {item.sourceFile ? ` · ${item.sourceFile}` : ''}
                {item.questionNumber ? ` · #${item.questionNumber}` : ''}
                {item.multiSelect ? ' · Choose more than one' : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              {(item.options ?? []).map((option, index) => (
                <p
                  key={`${item.id}-${index}`}
                  className={
                    correct.has(index)
                      ? 'bg-muted rounded-md px-3 py-2 text-sm'
                      : 'px-3 py-2 text-sm'
                  }
                >
                  {correct.has(index) ? <Badge className="mr-2">Key</Badge> : null}
                  {option}
                </p>
              ))}
              {item.tags?.length ? (
                <p className="text-muted-foreground text-xs">
                  Tags: {item.tags.join(', ')}
                </p>
              ) : null}
              {item.explanations?.[0] ? (
                <p className="text-sm">{item.explanations[0]}</p>
              ) : null}
              <Label htmlFor={`notes-${item.id}`}>Review note</Label>
              <textarea
                id={`notes-${item.id}`}
                rows={2}
                className="border-input bg-background rounded-md border px-3 py-2 text-sm"
                value={notes[item.id] ?? ''}
                onChange={(event) =>
                  setNotes((current) => ({
                    ...current,
                    [item.id]: event.target.value,
                  }))
                }
              />
            </CardContent>
            <CardFooter className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy} onClick={() => void decide(item.id, 'valid')}>
                Valid
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void decide(item.id, 'needs_edit')}
              >
                Needs edit
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void decide(item.id, 'retire')}
              >
                Retire
              </Button>
            </CardFooter>
          </Card>
        )
      })}
    </div>
  )
}
