export function formatRoundNumber(round: number): string {
  return String(round).padStart(4, '0')
}

export function roundStudentKey(roundNumber: number, studentSub: string): string {
  return `${formatRoundNumber(roundNumber)}#${studentSub}`
}

export function studentRoundKey(studentSub: string, roundNumber: number): string {
  return `${studentSub}#${formatRoundNumber(roundNumber)}`
}