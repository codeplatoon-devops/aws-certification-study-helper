import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Category,
  ChartComponent,
  ColumnSeries,
  Inject,
  Legend,
  LineSeries,
  SeriesCollectionDirective,
  SeriesDirective,
  Tooltip,
} from '@syncfusion/ej2-react-charts'
import { useTheme } from '@/components/theme-context'
import { DomainFeedback } from '@/components/DomainFeedback'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { attemptStats, listAttempts, type Attempt } from '@/lib/attempts'
import { dataClient } from '@/lib/amplifyData'
import { reportCaught } from '@/lib/errorLog'
import { buildProgressMap, type ProgressRow } from '@/lib/progress'
import { buildTopicBreakdown } from '@/lib/topics'
import {
  buildWeakDomainExplainSeed,
  saveTutorExplainSeed,
} from '@/lib/tutorSeed'
import { cn } from '@/lib/utils'
import { CERT_TRACKS } from '../../shared/domains.ts'
import { isOfficialBankAttempt, readinessSummary } from '../../shared/readiness.ts'
import type { Schema } from '../../amplify/data/resource'

type Flashcard = Schema['Flashcard']['type']

async function listFlashcards(): Promise<Flashcard[]> {
  const rows: Flashcard[] = []
  let nextToken: string | null | undefined
  do {
    const result = await dataClient.models.Flashcard.list({
      limit: 100,
      nextToken: nextToken ?? undefined,
    })
    if (result.errors?.length) {
      throw new Error(result.errors.map((e) => e.message).join('; '))
    }
    rows.push(...(result.data ?? []))
    nextToken = result.nextToken
  } while (nextToken)
  return rows
}

/** Plain-language note when recent scores beat earlier ones. */
function improvementMessage(attempts: Attempt[]): string | null {
  const scored = attempts
    .filter((a) => typeof a.scorePercent === 'number' && a.completedAt)
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  if (scored.length < 4) return null
  const recent = scored.slice(0, 3)
  const earlier = scored.slice(3, 6)
  if (earlier.length === 0) return null
  const avg = (rows: Attempt[]) =>
    rows.reduce((sum, a) => sum + (a.scorePercent ?? 0), 0) / rows.length
  const delta = Math.round(avg(recent) - avg(earlier))
  if (delta >= 5) {
    return `Your recent practice scores are about ${delta} points higher than earlier attempts. That is real progress — keep the same study rhythm.`
  }
  if (delta <= -5) {
    return `Recent scores are a bit lower than earlier ones. Use the weak topics below to focus the next practice set.`
  }
  return null
}

/** Beginner-friendly readiness sentence for a track. */
function readinessLanguage(
  code: string,
  examCount: number,
  estimate: number | null,
): string {
  if (examCount === 0) {
    return `Take a full ${code} practice exam (65 questions) to start building a readiness picture.`
  }
  if (estimate == null) {
    return `${examCount} of 10 full practice exams done. Finish more full exams so we can give a readiness estimate.`
  }
  if (estimate >= 80) {
    return `${estimate}% average on your latest 10 full exams. You are looking prepared for the real ${code} exam — keep reviewing weak domains.`
  }
  if (estimate >= 70) {
    return `${estimate}% average on your latest 10 full exams. You are close. Focus on the weak domains below before scheduling the real exam.`
  }
  return `${estimate}% average on your latest 10 full exams. Keep practicing full exams and the weak domains below before you book the real ${code} exam.`
}

export function ProgressPage() {
  const navigate = useNavigate()
  const { scheme } = useTheme()
  const chartTheme = scheme === 'dark' ? 'Fluent2Dark' : 'Fluent2'
  const [rows, setRows] = useState<ProgressRow[]>([])
  const [attempts, setAttempts] = useState<Attempt[]>([])
  const [filter, setFilter] = useState<'all' | 'studied' | 'weak'>('studied')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // Load all attempts for totals/readiness; flashcards are optional for
        // the chapter map so a cards failure must not blank score analytics.
        const attemptRows = await listAttempts(0)
        if (cancelled) return
        setAttempts(attemptRows)

        let cards: Flashcard[] = []
        try {
          cards = await listFlashcards()
        } catch (cardErr) {
          if (!cancelled) {
            setError(
              cardErr instanceof Error
                ? `Flashcards unavailable: ${cardErr.message}`
                : 'Flashcards unavailable',
            )
          }
        }
        if (!cancelled) {
          setRows(
            buildProgressMap(attemptRows.filter(isOfficialBankAttempt), cards),
          )
        }
      } catch (err) {
        if (!cancelled) {
          reportCaught('progress.load', err)
          setError(err instanceof Error ? err.message : 'Failed to load progress')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const visible = rows.filter((r) => {
    if (filter === 'all') return true
    if (filter === 'weak') return r.weak
    return r.attemptCount > 0 || r.dueCards > 0 || r.lastStudiedAt != null
  })

  const officialAttempts = attempts.filter(isOfficialBankAttempt)
  const stats = attemptStats(officialAttempts)
  const topicBreakdown = buildTopicBreakdown(officialAttempts)
  const improvement = improvementMessage(officialAttempts)
  const weakestTopic = topicBreakdown[0]?.topic ?? ''
  const weakDomainSeed = useMemo(
    () =>
      weakestTopic
        ? buildWeakDomainExplainSeed(
            attempts.filter(isOfficialBankAttempt),
            weakestTopic,
          )
        : null,
    [attempts, weakestTopic],
  )
  const chartData = [...officialAttempts]
    .reverse()
    .slice(-12)
    .map((a, i) => ({
      x: `${i + 1}`,
      label: new Date(a.completedAt ?? '').toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      }),
      score: a.scorePercent ?? 0,
    }))
  const topicChart = topicBreakdown.slice(0, 10).map((t) => ({
    topic: t.topic.length > 18 ? `${t.topic.slice(0, 16)}…` : t.topic,
    avgScore: t.avgScore,
  }))

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Progress</h1>
          <p className="text-muted-foreground text-sm">
            Verified-bank scores, weak topics, and recent attempts — private to your account.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {weakDomainSeed ? (
            <button
              type="button"
              className={cn(buttonVariants({ variant: 'outline' }))}
              onClick={() => {
                saveTutorExplainSeed(weakDomainSeed)
                navigate('/tutor?explain=1')
              }}
            >
              Explain my weakest domain
            </button>
          ) : null}
          <Link to="/practice" className={cn(buttonVariants())}>
            Practice
          </Link>
        </div>
      </div>

      {error ? <p className="text-destructive text-sm">{error}</p> : null}

      {!loading && improvement ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-100">
          {improvement}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Bank attempts</CardDescription>
            <CardTitle className="text-3xl">
              {loading ? '…' : stats.total}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Average bank score</CardDescription>
            <CardTitle className="text-3xl">
              {loading
                ? '…'
                : stats.averageScore == null
                  ? '—'
                  : `${stats.averageScore}%`}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Last bank score</CardDescription>
            <CardTitle className="text-3xl">
              {loading
                ? '…'
                : stats.lastScore == null
                  ? '—'
                  : `${stats.lastScore}%`}
            </CardTitle>
          </CardHeader>
          {stats.lastScope ? (
            <CardContent className="text-muted-foreground pt-0 text-xs">
              {stats.lastScope}
            </CardContent>
          ) : null}
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Exam readiness</CardTitle>
          <CardDescription>
            Verified-bank full exams only (65 questions). AI practice is not
            included. Not an official AWS score.{' '}
            <Link
              to="/practice#official-exam-breakdown"
              className="text-foreground underline underline-offset-2"
            >
              How the official exam is weighted and scored
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : (
            CERT_TRACKS.map((item) => {
              const summary = readinessSummary(attempts, item.id)
              return (
                <div key={item.id} className="space-y-2">
                  <p className="text-sm font-medium">
                    {item.code} {item.name}
                  </p>
                  <p className="text-sm">
                    {readinessLanguage(
                      item.code,
                      summary.examCount,
                      summary.estimate,
                    )}
                  </p>
                  <DomainFeedback
                    weakDomains={summary.weakDomains}
                    taggedQuestionCount={summary.taggedQuestionCount}
                  />
                </div>
              )
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Score trend</CardTitle>
          <CardDescription>
            Verified-bank scores only (newest on the right). AI practice is excluded.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : chartData.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No verified-bank attempts yet. Start a bank drill or full exam to see your trend.
            </p>
          ) : (
            <ChartComponent
              key={`score-trend-${scheme}`}
              id="score-trend"
              theme={chartTheme}
              background="transparent"
              accessibility={{
                accessibilityRole: 'img',
                accessibilityDescription:
                  'Line chart of recent practice test scores from 0 to 100 percent, oldest to newest.',
              }}
              primaryXAxis={{
                valueType: 'Category',
                labelStyle: { size: '11px' },
                majorGridLines: { width: 0 },
              }}
              primaryYAxis={{
                minimum: 0,
                maximum: 100,
                interval: 20,
                labelFormat: '{value}%',
                title: 'Score',
              }}
              tooltip={{ enable: true }}
              legendSettings={{ visible: false }}
              height="280px"
            >
              <Inject services={[LineSeries, Category, Tooltip, Legend]} />
              <SeriesCollectionDirective>
                <SeriesDirective
                  dataSource={chartData}
                  xName="label"
                  yName="score"
                  name="Score"
                  type="Line"
                  width={2}
                  marker={{ visible: true, width: 8, height: 8 }}
                />
              </SeriesCollectionDirective>
            </ChartComponent>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Weakness by topic</CardTitle>
          <CardDescription>
            Lower average scores first (from tagged practice attempts).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : topicBreakdown.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Complete a practice test to see topic performance.
            </p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartComponent
                key={`topic-weakness-${scheme}`}
                id="topic-weakness"
                theme={chartTheme}
                background="transparent"
                accessibility={{
                  accessibilityRole: 'img',
                  accessibilityDescription:
                    'Column chart of average score by topic, 0 to 100 percent, weakest topics first.',
                }}
                primaryXAxis={{
                  valueType: 'Category',
                  labelStyle: { size: '10px' },
                  majorGridLines: { width: 0 },
                }}
                primaryYAxis={{
                  minimum: 0,
                  maximum: 100,
                  interval: 20,
                  labelFormat: '{value}%',
                }}
                tooltip={{ enable: true }}
                legendSettings={{ visible: false }}
                height="260px"
              >
                <Inject services={[ColumnSeries, Category, Tooltip, Legend]} />
                <SeriesCollectionDirective>
                  <SeriesDirective
                    dataSource={topicChart}
                    xName="topic"
                    yName="avgScore"
                    name="Avg score"
                    type="Column"
                  />
                </SeriesCollectionDirective>
              </ChartComponent>
              <ul className="divide-border max-h-64 divide-y overflow-auto text-sm">
                {topicBreakdown.map((t) => (
                  <li
                    key={t.topic}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{t.topic}</p>
                      <p className="text-muted-foreground text-xs">
                        {t.attempts} attempt{t.attempts === 1 ? '' : 's'} ·{' '}
                        {t.totalQuestions} questions
                      </p>
                    </div>
                    <span className="font-mono text-sm">{t.avgScore}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Recent attempts</CardTitle>
            <CardDescription>
              Open an attempt for detail, or the full history grid.
            </CardDescription>
          </div>
          <Link
            to="/history"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
          >
            Full history
          </Link>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : attempts.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No practice history yet.{' '}
              <Link
                className="text-primary underline-offset-2 hover:underline"
                to="/practice"
              >
                Start a practice test
              </Link>
              .
            </p>
          ) : (
            <ul className="divide-border divide-y text-sm">
              {attempts.slice(0, 8).map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.scope}</p>
                    <p className="text-muted-foreground text-xs">
                      {a.completedAt
                        ? new Date(a.completedAt).toLocaleString()
                        : '—'}
                      {isOfficialBankAttempt(a)
                        ? ''
                        : ' · AI practice — not counted'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm">{a.scorePercent}%</span>
                    <Link
                      className="text-primary text-xs underline-offset-2 hover:underline"
                      to={`/history/${a.id}`}
                    >
                      View
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Chapter / topic map</CardTitle>
          <CardDescription>
            Coverage and last-studied signals. Weak = average under 70%.
          </CardDescription>
          <div className="flex flex-wrap gap-2 pt-2">
            {(
              [
                ['studied', 'Studied'],
                ['weak', 'Weak'],
                ['all', 'All chapters'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={cn(
                  buttonVariants({
                    variant: filter === key ? 'default' : 'outline',
                    size: 'sm',
                  }),
                )}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : visible.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No progress yet. Complete a practice test or review flashcards.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Topic</TableHead>
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="text-right">Avg</TableHead>
                  <TableHead className="text-right">Due cards</TableHead>
                  <TableHead>Last studied</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.slice(0, 80).map((r) => (
                  <TableRow key={r.key}>
                    <TableCell className="font-medium">
                      {r.label}
                      {r.weak ? (
                        <span className="text-destructive ml-2 text-xs">weak</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">{r.attemptCount}</TableCell>
                    <TableCell className="text-right">
                      {r.avgScore == null ? '—' : `${r.avgScore}%`}
                    </TableCell>
                    <TableCell className="text-right">{r.dueCards}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">
                      {r.lastStudiedAt
                        ? new Date(r.lastStudiedAt).toLocaleDateString()
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        className="text-primary text-xs underline-offset-2 hover:underline"
                        to={`/practice?scope=${encodeURIComponent(r.label)}`}
                      >
                        Practice
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
