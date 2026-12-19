import { Logger } from '@aws-lambda-powertools/logger'

export function studyLogger(serviceName: string): Logger {
  return new Logger({ serviceName })
}
