/**
 * CloudWatch metrics for the study Lambdas. Namespace AwsCertStudy, dimension
 * Function. JSON log format keeps the metric line parseable.
 */
export const METRIC_NAMESPACE = 'AwsCertStudy'

export type MetricUnit = 'Milliseconds' | 'Count'

export type EmfRecord = {
  _aws: {
    Timestamp: number
    CloudWatchMetrics: Array<{
      Namespace: string
      Dimensions: string[][]
      Metrics: Array<{ Name: string; Unit: MetricUnit }>
    }>
  }
  Function: string
} & Record<string, unknown>

export function buildEmfRecord(
  functionName: string,
  metricName: string,
  value: number,
  unit: MetricUnit,
  timestamp = Date.now(),
): EmfRecord {
  return {
    _aws: {
      Timestamp: timestamp,
      CloudWatchMetrics: [
        {
          Namespace: METRIC_NAMESPACE,
          Dimensions: [['Function']],
          Metrics: [{ Name: metricName, Unit: unit }],
        },
      ],
    },
    Function: functionName,
    [metricName]: value,
  }
}

type Writer = (line: string) => void

const stdoutWriter: Writer = (line) => {
  process.stdout.write(line)
}

export function emitMetric(
  functionName: string,
  metricName: string,
  value: number,
  unit: MetricUnit = 'Count',
  write: Writer = stdoutWriter,
): void {
  if (!Number.isFinite(value)) return
  try {
    write(`${JSON.stringify(buildEmfRecord(functionName, metricName, value, unit))}\n`)
  } catch {
    // Metrics must never fail a request.
  }
}
