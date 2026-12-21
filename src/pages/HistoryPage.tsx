import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ColumnDirective,
  ColumnsDirective,
  Filter,
  GridComponent,
  Inject,
  Page,
  Sort,
  type KeyboardEventArgs,
  type RecordClickEventArgs,
} from '@syncfusion/ej2-react-grids'
import { Button } from '@/components/ui/button'
import {
  listAttempts,
  parseAttemptPayload,
  type Attempt,
} from '@/lib/attempts'
import {
  attemptToMarkdown,
  copyText,
  downloadText,
} from '@/lib/exportAttempt'
import { attemptDate } from '@/lib/attemptDate'
import { reportCaught } from '@/lib/errorLog'
import { track } from '@/lib/telemetry'
import { isOfficialBankAttempt } from '../../shared/readiness.ts'

type Row = {
  id: string
  completedAt: Date | null
  scope: string
  scorePercent: number
  questionCount: number
  mcSummary: string
  counted: string
}

function toRows(attempts: Attempt[]): Row[] {
  return attempts.map((a) => ({
    id: a.id!,
    completedAt: attemptDate(a.completedAt),
    scope: a.scope,
    scorePercent: a.scorePercent,
    questionCount: a.questionCount,
    mcSummary: `${a.mcCorrect}/${a.mcTotal}`,
    counted: isOfficialBankAttempt(a) ? 'Bank' : 'AI practice',
  }))
}

export function HistoryPage() {
  const navigate = useNavigate()
  const gridRef = useRef<GridComponent | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [exportMsg, setExportMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const list = await listAttempts(100)
        if (!cancelled) {
          setAttempts(list)
          setRows(toRows(list))
        }
      } catch (err) {
        if (!cancelled) {
          reportCaught('history.load', err)
          setError(err instanceof Error ? err.message : 'Failed to load history')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function exportLatest() {
    const latest = attempts[0]
    if (!latest) return
    const md = attemptToMarkdown(latest, parseAttemptPayload(latest))
    try {
      await copyText(md)
      track('export_clicked', { method: 'copy', source: 'history' })
      setExportMsg('Latest attempt copied as Markdown')
    } catch {
      downloadText(`attempt-latest.md`, md)
      track('export_clicked', { method: 'download', source: 'history' })
      setExportMsg('Download started for latest attempt')
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">History</h1>
          <p className="text-muted-foreground text-sm">
            Full attempt grid for your account. The Counts column marks
            verified-bank scores. AI practice is saved here and left out of
            readiness. Click a row, or select it and press Enter, for detail.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/progress"
            className="border-input bg-background hover:bg-muted inline-flex h-8 items-center rounded-md border px-3 text-sm"
          >
            Back to progress
          </Link>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={attempts.length === 0}
            onClick={() => void exportLatest()}
          >
            Copy latest as Markdown
          </Button>
        </div>
      </div>
      {exportMsg ? (
        <p className="text-muted-foreground text-sm">{exportMsg}</p>
      ) : null}

      {error ? <p className="text-destructive text-sm">{error}</p> : null}
      {loading ? (
        <p className="text-muted-foreground text-sm">Loading attempts…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No attempts yet.{' '}
          <Link className="text-primary underline-offset-2 hover:underline" to="/practice">
            Start a practice test
          </Link>
          .
        </p>
      ) : (
        <GridComponent
          cssClass="history-grid"
          dataSource={rows}
          allowPaging
          allowSorting
          allowFiltering
          filterSettings={{ type: 'Menu' }}
          pageSettings={{ pageSize: 10 }}
          ref={gridRef}
          recordClick={(args: RecordClickEventArgs) => {
            const id = (args.rowData as Row | undefined)?.id
            if (id) navigate(`/history/${id}`)
          }}
          keyPressed={(args: KeyboardEventArgs) => {
            // Arrow keys move the selection, so opening a row waits for Enter.
            // Cancelling stops the Grid's own Enter action (move to the next row).
            if (args.key !== 'Enter') return
            const row = gridRef.current?.getSelectedRecords()[0] as Row | undefined
            if (!row?.id) return
            args.cancel = true
            navigate(`/history/${row.id}`)
          }}
          height="420"
        >
          <ColumnsDirective>
            <ColumnDirective
              field="completedAt"
              headerText="Date"
              width="190"
              type="dateTime"
              format={{ type: 'dateTime', format: 'MMM d, yyyy, h:mm a' }}
            />
            <ColumnDirective field="scope" headerText="Scope" width="280" />
            <ColumnDirective
              field="scorePercent"
              headerText="Score %"
              width="110"
              textAlign="Right"
            />
            <ColumnDirective
              field="questionCount"
              headerText="Questions"
              width="110"
              textAlign="Right"
            />
            <ColumnDirective
              field="mcSummary"
              headerText="MC"
              width="90"
              textAlign="Center"
              allowFiltering={false}
            />
            <ColumnDirective
              field="counted"
              headerText="Counts"
              width="120"
            />
          </ColumnsDirective>
          <Inject services={[Page, Sort, Filter]} />
        </GridComponent>
      )}
    </div>
  )
}
