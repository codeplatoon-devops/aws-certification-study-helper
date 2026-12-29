export function memberId(cohortId: string, username: string): string {
  return `${cohortId}#${username.toLowerCase()}`
}

export function weekId(cohortId: string, week: number): string {
  return `${cohortId}#${week}`
}

export function attemptId(releaseId: string, studentSub: string): string {
  return `${releaseId}#${studentSub}`
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}
