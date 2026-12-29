import { useMemo, useRef, type ReactNode } from 'react'
import {
  AccumulationChartComponent,
  AccumulationLegend,
  AccumulationSeriesCollectionDirective,
  AccumulationSeriesDirective,
  AccumulationTooltip,
  Category,
  ChartComponent,
  ColumnSeries,
  Inject as ChartInject,
  Legend,
  LineSeries,
  PieSeries,
  SeriesCollectionDirective,
  SeriesDirective,
  Tooltip,
} from '@syncfusion/ej2-react-charts'
import {
  ColumnDirective,
  ColumnsDirective,
  Filter,
  GridComponent,
  Inject as GridInject,
  Page,
  Sort,
  type KeyboardEventArgs,
  type RecordClickEventArgs,
} from '@syncfusion/ej2-react-grids'
import {
  ClipboardList,
  LifeBuoy,
  Minus,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react'
import { useReports } from '@/components/layout/reports-context'
import { CohortHealthPanel } from '@/components/reports/CohortHealthPanel'
import { WeeklyQuizReportsPanel } from '@/components/reports/WeeklyQuizReportsPanel'
import { useTheme } from '@/components/theme-context'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  Tooltip as TooltipRoot,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { StudentReport } from '../../shared/cohortReport.ts'

type GridRow = {
  ownerKey: string
  displayName: string
  attemptCount: number
  avgScore: number | null
  latestScore: number | null
  lastActivity: Date | null
  weakestDomain: string
  status: string
}

function formatScore(value: number | null): string {
  if (value == null) return 'n/a'
  return `${value}%`
}

function formatWhen(value: string | null): string {
  if (!value) return 'No attempts'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'No attempts'
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function trendText(value: number | null, unit: string): string | null {
  if (value == null) return null
  const sign = value > 0 ? '+' : ''
  return `${sign}${value} ${unit} vs the previous 7 days`
}

function StatusBadge(props: GridRow) {
  const support = props.status === 'Needs support'
  return (
    <span
      className={cn(
        'inline-flex min-h-6 items-center rounded-full px-2.5 text-xs font-medium',
        support
          ? 'bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-100'
          : 'bg-emerald-100 text-emerald-950 dark:bg-emerald-500/20 dark:text-emerald-100',
      )}
    >
      {props.status}
    </span>
  )
}

function Trend({ value, unit }: { value: number | null; unit: string }) {
  const label = trendText(value, unit)
  if (!label || value == null) {
    return <span className="text-xs text-slate-500">No prior week to compare</span>
  }
  const Icon = value > 0 ? TrendingUp : value < 0 ? TrendingDown : Minus
  const tone =
    value > 0
      ? 'text-emerald-700 dark:text-emerald-300'
      : value < 0
        ? 'text-rose-700 dark:text-rose-300'
        : 'text-slate-600 dark:text-slate-300'
  return (
    <TooltipRoot>
      <TooltipTrigger
        className={cn('inline-flex min-h-11 items-center gap-1 text-xs font-medium', tone)}
        aria-label={label}
      >
        <Icon className="size-4" aria-hidden />
        {value > 0 ? '+' : ''}
        {value} {unit}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </TooltipRoot>
  )
}

function StatCard({
  title,
  value,
  detail,
  icon: Icon,
  dominant = false,
  trend,
  trendUnit,
  wash,
}: {
  title: string
  value: string
  detail: string
  icon: typeof Users
  dominant?: boolean
  trend?: number | null
  trendUnit?: string
  wash: string
}) {
  return (
    <article
      className={cn(
        'relative flex h-full flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(15,23,42,0.08)] dark:border-border dark:bg-card',
        wash,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{title}</p>
        <span className="flex size-11 items-center justify-center rounded-xl bg-white/80 text-primary shadow-sm dark:bg-brand-muted dark:text-brand-muted-foreground">
          <Icon className="size-5" aria-hidden />
        </span>
      </div>
      <div className="mt-6">
        <p className={cn('font-semibold tracking-tight', dominant ? 'text-5xl' : 'text-3xl')}>
          {value}
        </p>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{detail}</p>
        {trendUnit ? (
          <div className="mt-3">
            <Trend value={trend ?? null} unit={trendUnit} />
          </div>
        ) : null}
      </div>
    </article>
  )
}

function Surface({
  title,
  description,
  children,
  className,
}: {
  title: string
  description: string
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'rounded-2xl border border-slate-200/80 bg-gradient-to-b from-brand-muted via-white to-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] dark:border-border dark:from-brand-muted dark:via-card dark:to-card',
        className,
      )}
    >
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{description}</p>
      <div className="mt-4">{children}</div>
    </section>
  )
}

export function CohortReportsPage() {
  const { scheme } = useTheme()
  const chartTheme = scheme === 'dark' ? 'Fluent2Dark' : 'Fluent2'
  const { report, loading, error, query, selectedOwnerKey, setSelectedOwnerKey, reload } =
    useReports()
  const gridRef = useRef<GridComponent | null>(null)

  const rows = useMemo<GridRow[]>(() => {
    const needle = query.trim().toLowerCase()
    return (report?.students ?? [])
      .filter((student) =>
        needle ? student.displayName.toLowerCase().includes(needle) : true,
      )
      .map((student) => ({
        ownerKey: student.ownerKey,
        displayName: student.displayName,
        attemptCount: student.attemptCount,
        avgScore: student.avgScore,
        latestScore: student.latestScore,
        lastActivity: student.lastActivity ? new Date(student.lastActivity) : null,
        weakestDomain: student.weakestDomain ?? 'n/a',
        status: student.needsSupport ? 'Needs support' : 'On track',
      }))
  }, [report, query])

  const selected: StudentReport | null =
    report?.students.find((student) => student.ownerKey === selectedOwnerKey) ?? null

  function openRow(ownerKey: string | undefined) {
    if (ownerKey) setSelectedOwnerKey(ownerKey)
  }

  if (loading) {
    return (
      <div aria-busy="true" className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <p className="sr-only">Loading cohort report</p>
        <div className="h-44 animate-pulse rounded-2xl bg-white lg:col-span-5 dark:bg-card" />
        <div className="grid gap-6 sm:grid-cols-3 lg:col-span-7">
          <div className="h-44 animate-pulse rounded-2xl bg-white dark:bg-card" />
          <div className="h-44 animate-pulse rounded-2xl bg-white dark:bg-card" />
          <div className="h-44 animate-pulse rounded-2xl bg-white dark:bg-card" />
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-white lg:col-span-8 dark:bg-card" />
        <div className="h-80 animate-pulse rounded-2xl bg-white lg:col-span-4 dark:bg-card" />
      </div>
    )
  }

  if (error || !report) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-200 bg-white p-8 shadow-sm dark:border-rose-500/30 dark:bg-card"
      >
        <h1 className="text-xl font-semibold">The cohort report could not be loaded</h1>
        <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-300">
          {error ?? 'The report was empty.'}
        </p>
        <Button className="mt-6 h-11" onClick={reload}>
          Try again
        </Button>
      </div>
    )
  }

  const weekPoints = report.weeklySeries.filter((point) => point.avgScore != null)
  const bandPoints = report.scoreBands
    .filter((band) => band.count > 0)
    .map((band) => ({
      ...band,
      color:
        band.id === 'under60'
          ? '#e11d48'
          : band.id === 'mid'
            ? '#d97706'
            : band.id === 'high'
              ? '#059669'
              : '#64748b',
    }))
  const empty = report.studentCount === 0

  return (
    <TooltipProvider>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-5">
          <StatCard
            dominant
            title="Cohort average"
            value={formatScore(report.cohortAvgScore)}
            detail="Mean of each student's average score."
            icon={TrendingUp}
            trend={report.scoreTrend}
            trendUnit="pts"
            wash="bg-gradient-to-br from-brand-muted via-white to-white dark:from-brand-muted dark:via-card dark:to-card"
          />
        </div>
        <div className="grid gap-6 sm:grid-cols-3 lg:col-span-7">
          <StatCard
            title="Students practicing"
            value={String(report.studentsWithAttempts)}
            detail={`of ${report.studentCount} with a profile or attempt`}
            icon={Users}
            wash="bg-gradient-to-b from-sky-50/80 to-white dark:from-sky-500/10 dark:to-card"
          />
          <StatCard
            title="Attempts, 7 days"
            value={String(report.attemptsLast7Days)}
            detail="Practice tests finished in the last week."
            icon={ClipboardList}
            trend={report.attemptTrend}
            trendUnit="tests"
            wash="bg-gradient-to-b from-violet-50/80 to-white dark:from-violet-500/10 dark:to-card"
          />
          <StatCard
            title="Needs support"
            value={String(report.needsSupportCount)}
            detail="Average under 70%, or no attempt in 14 days."
            icon={LifeBuoy}
            wash="bg-gradient-to-b from-amber-50/90 to-white dark:from-amber-500/10 dark:to-card"
          />
        </div>

        <div className="lg:col-span-8">
          <Surface
            title="Score over time"
            description="Average score by week, oldest to newest."
          >
            {weekPoints.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No scored attempts in the last eight weeks.
              </p>
            ) : (
              <ChartComponent
                key={`cohort-weeks-${scheme}`}
                id="cohort-score-trend"
                theme={chartTheme}
                background="transparent"
                height="280px"
                legendSettings={{ visible: false }}
                tooltip={{ enable: true }}
                accessibility={{
                  accessibilityRole: 'img',
                  accessibilityDescription:
                    'Line chart of the cohort average score by week, from 0 to 100 percent.',
                }}
                primaryXAxis={{
                  valueType: 'Category',
                  majorGridLines: { width: 0 },
                  labelStyle: { size: '11px' },
                }}
                primaryYAxis={{
                  minimum: 0,
                  maximum: 100,
                  interval: 20,
                  labelFormat: '{value}%',
                }}
              >
                <ChartInject services={[LineSeries, Category, Tooltip, Legend]} />
                <SeriesCollectionDirective>
                  <SeriesDirective
                    dataSource={weekPoints}
                    xName="label"
                    yName="avgScore"
                    name="Average"
                    type="Line"
                    width={2.5}
                    fill="#4f46e5"
                    marker={{ visible: true, width: 8, height: 8 }}
                  />
                </SeriesCollectionDirective>
              </ChartComponent>
            )}
          </Surface>
        </div>

        <div className="lg:col-span-4">
          <Surface title="Score bands" description="Students grouped by their average.">
            {bandPoints.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No students to chart yet.
              </p>
            ) : (
              <AccumulationChartComponent
                key={`cohort-bands-${scheme}`}
                id="cohort-score-bands"
                theme={chartTheme}
                background="transparent"
                height="280px"
                legendSettings={{ visible: true, position: 'Bottom' }}
                tooltip={{ enable: true }}
                enableSmartLabels
                accessibility={{
                  accessibilityRole: 'img',
                  accessibilityDescription:
                    'Pie chart of students by score band: under 60, 60 to 79, 80 to 100, and no attempts.',
                }}
              >
                <ChartInject services={[PieSeries, AccumulationLegend, AccumulationTooltip]} />
                <AccumulationSeriesCollectionDirective>
                  <AccumulationSeriesDirective
                    dataSource={bandPoints}
                    xName="label"
                    yName="count"
                    type="Pie"
                    innerRadius="58%"
                    pointColorMapping="color"
                  />
                </AccumulationSeriesCollectionDirective>
              </AccumulationChartComponent>
            )}
          </Surface>
        </div>

        <div className="lg:col-span-12">
          <Surface
            title="Domains"
            description="Average score for each exam domain that has tagged questions."
          >
            {report.domainAverages.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Domain scores appear after students finish a practice test.
              </p>
            ) : (
              <ChartComponent
                key={`cohort-domains-${scheme}`}
                id="cohort-domain-averages"
                theme={chartTheme}
                background="transparent"
                height="300px"
                legendSettings={{ visible: false }}
                tooltip={{ enable: true }}
                accessibility={{
                  accessibilityRole: 'img',
                  accessibilityDescription:
                    'Bar chart of average score by CLF and AIF exam domain, from 0 to 100 percent.',
                }}
                primaryXAxis={{
                  valueType: 'Category',
                  majorGridLines: { width: 0 },
                  labelRotation: -35,
                  labelStyle: { size: '11px' },
                }}
                primaryYAxis={{
                  minimum: 0,
                  maximum: 100,
                  interval: 20,
                  labelFormat: '{value}%',
                }}
              >
                <ChartInject services={[ColumnSeries, Category, Tooltip, Legend]} />
                <SeriesCollectionDirective>
                  <SeriesDirective
                    dataSource={report.domainAverages}
                    xName="shortLabel"
                    yName="avgScore"
                    tooltipMappingName="label"
                    name="Average"
                    type="Column"
                    fill="#4f46e5"
                    cornerRadius={{ topLeft: 6, topRight: 6 }}
                  />
                </SeriesCollectionDirective>
              </ChartComponent>
            )}
          </Surface>
        </div>

        <div className="lg:col-span-12">
          <Surface
            title="Students"
            description="Select a row for that student's score trend. Question text stays private."
          >
            <p className="sr-only" aria-live="polite">
              {rows.length === 1 ? '1 student shown' : `${rows.length} students shown`}
            </p>
            {empty ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No student profiles or attempts yet.
              </p>
            ) : rows.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No students match that search.
              </p>
            ) : (
              <GridComponent
                key={query}
                cssClass="cohort-grid"
                dataSource={rows}
                allowPaging
                allowSorting
                allowFiltering
                filterSettings={{ type: 'Menu' }}
                pageSettings={{ pageSize: 8 }}
                height="460"
                ref={gridRef}
                recordClick={(args: RecordClickEventArgs) => {
                  openRow((args.rowData as GridRow | undefined)?.ownerKey)
                }}
                keyPressed={(args: KeyboardEventArgs) => {
                  if (args.key !== 'Enter') return
                  const row = gridRef.current?.getSelectedRecords()[0] as GridRow | undefined
                  if (!row?.ownerKey) return
                  args.cancel = true
                  openRow(row.ownerKey)
                }}
              >
                <ColumnsDirective>
                  <ColumnDirective field="displayName" headerText="Student" width="180" />
                  <ColumnDirective
                    field="attemptCount"
                    headerText="Attempts"
                    width="120"
                    textAlign="Right"
                  />
                  <ColumnDirective
                    field="avgScore"
                    headerText="Average"
                    width="120"
                    textAlign="Right"
                    format="N1"
                  />
                  <ColumnDirective
                    field="latestScore"
                    headerText="Latest"
                    width="110"
                    textAlign="Right"
                    format="N1"
                  />
                  <ColumnDirective
                    field="lastActivity"
                    headerText="Last activity"
                    width="160"
                    type="date"
                    format={{ type: 'date', format: 'MMM d, yyyy' }}
                  />
                  <ColumnDirective field="weakestDomain" headerText="Weakest domain" width="240" />
                  <ColumnDirective
                    field="status"
                    headerText="Status"
                    width="150"
                    template={StatusBadge}
                  />
                </ColumnsDirective>
                <GridInject services={[Page, Sort, Filter]} />
              </GridComponent>
            )}
            <p className="mt-4 text-xs text-slate-600 dark:text-slate-300">
              Study aid for instructors. Scores and domains only. Question text and written
              answers stay with each student.
            </p>
          </Surface>
        </div>

        <div className="lg:col-span-12">
          <WeeklyQuizReportsPanel />
        </div>

        <div className="lg:col-span-12">
          <CohortHealthPanel />
        </div>
      </div>

      <Sheet
        open={selected != null}
        onOpenChange={(open) => {
          if (!open) setSelectedOwnerKey(null)
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {selected ? (
            <>
              <SheetHeader>
                <SheetTitle>{selected.displayName}</SheetTitle>
                <SheetDescription>
                  {selected.needsSupport ? 'Needs support' : 'On track'}
                  {' · '}
                  {selected.attemptCount} attempt{selected.attemptCount === 1 ? '' : 's'}
                  {' · last '}
                  {formatWhen(selected.lastActivity)}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-4 px-4 pb-6">
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-white/5">
                    <dt className="text-slate-600 dark:text-slate-300">Average</dt>
                    <dd className="text-lg font-semibold">{formatScore(selected.avgScore)}</dd>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-white/5">
                    <dt className="text-slate-600 dark:text-slate-300">Latest</dt>
                    <dd className="text-lg font-semibold">{formatScore(selected.latestScore)}</dd>
                  </div>
                </dl>
                {selected.recentScores.length === 0 ? (
                  <p className="text-sm text-slate-600 dark:text-slate-300">No attempts yet.</p>
                ) : (
                  <ChartComponent
                    key={`student-${selected.ownerKey}-${scheme}`}
                    id="cohort-student-trend"
                    theme={chartTheme}
                    background="transparent"
                    height="200px"
                    legendSettings={{ visible: false }}
                    tooltip={{ enable: true }}
                    accessibility={{
                      accessibilityRole: 'img',
                      accessibilityDescription: `Line chart of recent scores for ${selected.displayName}.`,
                    }}
                    primaryXAxis={{
                      valueType: 'Category',
                      majorGridLines: { width: 0 },
                      labelStyle: { size: '10px' },
                    }}
                    primaryYAxis={{ minimum: 0, maximum: 100, labelFormat: '{value}%' }}
                  >
                    <ChartInject services={[LineSeries, Category, Tooltip, Legend]} />
                    <SeriesCollectionDirective>
                      <SeriesDirective
                        dataSource={selected.recentScores.map((point) => ({
                          label: new Date(point.completedAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          }),
                          score: point.score,
                        }))}
                        xName="label"
                        yName="score"
                        type="Line"
                        fill="#4f46e5"
                        marker={{ visible: true, width: 7, height: 7 }}
                      />
                    </SeriesCollectionDirective>
                  </ChartComponent>
                )}
                {selected.domainAverages.length > 0 ? (
                  <ul className="divide-y divide-slate-200 text-sm dark:divide-white/10">
                    {selected.domainAverages.map((domain) => (
                      <li key={domain.key} className="flex items-center justify-between gap-3 py-2">
                        <span className="min-w-0 truncate">{domain.label}</span>
                        <span className="font-medium">{domain.avgScore}%</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    No domain scores yet.
                    {selected.weakestDomain ? ` Weakest: ${selected.weakestDomain}.` : ''}
                  </p>
                )}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  )
}
