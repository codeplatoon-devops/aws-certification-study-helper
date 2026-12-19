/** Shared Lambda settings. Runtime 22 matches the live functions; pin it. */
export const studyFunctionDefaults = {
  runtime: 22 as const,
  architecture: 'arm64' as const,
  logging: {
    format: 'json' as const,
    level: 'info' as const,
    retention: '1 month' as const,
  },
}

export function powertoolsEnv(serviceName: string): Record<string, string> {
  return {
    POWERTOOLS_SERVICE_NAME: serviceName,
    POWERTOOLS_METRICS_NAMESPACE: 'AwsCertStudy',
    POWERTOOLS_LOG_LEVEL: 'INFO',
  }
}
