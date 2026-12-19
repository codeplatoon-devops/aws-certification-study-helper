import type { CohortHealthReport } from '../../shared/cohortHealth.ts'

export function readHealthReport(data: unknown): CohortHealthReport {
  const value = typeof data === 'string' ? JSON.parse(data) : data
  if (!value || typeof value !== 'object' || !('alarms' in value) || !('healthy' in value)) {
    throw new Error('The health snapshot was empty.')
  }
  return value as CohortHealthReport
}

export function formatMetric(value: number | null, suffix = ''): string {
  if (value == null) return 'n/a'
  const rounded = Number.isInteger(value) ? String(value) : value.toFixed(1)
  return suffix ? `${rounded}${suffix}` : rounded
}

export function formatLatency(ms: number | null): string {
  if (ms == null) return 'n/a'
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.round(ms)} ms`
}
