import { useEffect, useMemo, useState } from 'react'
import { Activity, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { dataClient } from '@/lib/amplifyData'
import {
  formatLatency,
  formatMetric,
  readHealthReport,
} from '@/lib/cohortHealth'
import { cn } from '@/lib/utils'
import {
  HEALTH_ALARMS,
  buildHealthReport,
  type AlarmState,
  type CohortHealthReport,
} from '../../../shared/cohortHealth.ts'

function previewHealth(): CohortHealthReport | null {
  if (!import.meta.env.DEV) return null
  if (!/^\/reports\/preview\//.test(window.location.pathname)) return null
  return buildHealthReport({
    generatedAt: '2026-12-19T17:00:00.000Z',
    alarms: HEALTH_ALARMS.map((alarm) => ({
      name: `aws-cert-study-foxtrot-${alarm.id}`,
      state: alarm.id === 'tutor-chat-timeouts' ? 'ALARM' : 'OK',
      description: alarm.label,
    })),
    metrics: {
      tutorInvocations: 42,
      tutorErrors: 1,
      tutorChatP99Ms: 1800,
      tutorTimeouts: 3,
      bankInvocations: 28,
      bankErrors: 0,
      bankDrawP99Ms: 940,
      currencyRejected: 2,
      pretokenErrors: 0,
      staffGroupOnStudent: 0,
      directoryLookupFailed: 0,
      staffGroupAddFailed: 0,
      bedrockThrottles: 0,
      weeklyQuizInvocations: 6,
      weeklyQuizErrors: 0,
      weeklyQuizGenerateErrors: 0,
      weeklyQuizSubmitFailed: 0,
      weeklyQuizGenerationFailed: 0,
    },
  })
}

function stateLabel(state: AlarmState): string {
  if (state === 'ALARM') return 'Alarm'
  if (state === 'OK') return 'OK'
  return 'No data'
}

function Metric({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-3 dark:border-border dark:bg-card">
      <p className="text-xs text-slate-600 dark:text-slate-300">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-tight">{value}</p>
    </div>
  )
}

export function CohortHealthPanel() {
  const preview = useMemo(() => previewHealth(), [])
  const [report, setReport] = useState<CohortHealthReport | null>(preview)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(preview == null)

  useEffect(() => {
    if (preview) return
    let cancelled = false
    ;(async () => {
      try {
        const { data, errors } = await dataClient.queries.cohortHealthReport()
        if (errors?.length) {
          throw new Error(errors.map((item) => item.message).join(' '))
        }
        const next = readHealthReport(data)
        if (!cancelled) {
          setReport(next)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setReport(null)
          setError(err instanceof Error ? err.message : 'Could not load app health')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [preview])

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-gradient-to-b from-brand-muted via-white to-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.04)] dark:border-border dark:from-brand-muted dark:via-card dark:to-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">App health</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Last 8 hours of tutor, question bank, sign-in, Jeopardy, weekly quiz, and Bedrock. Instructors and TAs only.
          </p>
        </div>
        {report ? (
          <Badge variant={report.healthy ? 'secondary' : 'destructive'} className="h-7 px-3">
            {report.healthy ? (
              <ShieldCheck className="size-3.5" />
            ) : (
              <ShieldAlert className="size-3.5" />
            )}
            {report.healthy
              ? `${report.okCount} alarms OK`
              : `${report.alarmCount} alarm${report.alarmCount === 1 ? '' : 's'} firing`}
          </Badge>
        ) : null}
      </div>

      {loading ? (
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-300" aria-busy="true">
          Loading app health…
        </p>
      ) : null}

      {error ? (
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-300" role="status">
          App health is unavailable on this build. Scores above are unchanged.
        </p>
      ) : null}

      {report ? (
        <div className="mt-5 flex flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Tutor calls, 8 h" value={formatMetric(report.tutor.invocations)} />
            <Metric label="Tutor chat p99" value={formatLatency(report.tutor.chatP99Ms)} />
            <Metric label="Tutor timeouts" value={formatMetric(report.tutor.timeouts)} />
            <Metric label="Bank draws p99" value={formatLatency(report.bank.drawP99Ms)} />
            <Metric label="Bank errors" value={formatMetric(report.bank.errors)} />
            <Metric label="Currency rejected" value={formatMetric(report.bank.currencyRejected)} />
            <Metric label="Sign-in errors" value={formatMetric(report.signIn.errors)} />
            <Metric
              label="Student with staff group"
              value={formatMetric(report.signIn.staffGroupOnStudent)}
            />
            <Metric
              label="Weekly quiz calls, 8 h"
              value={formatMetric(report.weeklyQuiz.invocations)}
            />
            <Metric
              label="Quiz submit failures"
              value={formatMetric(report.weeklyQuiz.submitFailed)}
            />
            <Metric
              label="Quiz generation failures"
              value={formatMetric(report.weeklyQuiz.generationFailed)}
            />
          </div>

          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {report.alarms.map((alarm) => (
              <li
                key={alarm.id}
                className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-3 py-2 dark:border-border dark:bg-card"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{alarm.label}</span>
                  <span className="block text-xs text-slate-600 dark:text-slate-300">{alarm.area}</span>
                </span>
                <span
                  className={cn(
                    'inline-flex min-h-6 items-center rounded-full px-2.5 text-xs font-medium',
                    alarm.state === 'ALARM'
                      ? 'bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-100'
                      : alarm.state === 'OK'
                        ? 'bg-emerald-100 text-emerald-950 dark:bg-emerald-500/20 dark:text-emerald-100'
                        : 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200',
                  )}
                >
                  {stateLabel(alarm.state)}
                </span>
              </li>
            ))}
          </ul>

          <p className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Activity className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Logs and X-Ray traces stay in CloudWatch. This panel shows alarm state and service
            metrics only. Directory lookup failures: {formatMetric(report.signIn.directoryLookupFailed)}.
            Bedrock throttles: {formatMetric(report.bedrock.throttles)}.
          </p>
        </div>
      ) : null}
    </section>
  )
}
