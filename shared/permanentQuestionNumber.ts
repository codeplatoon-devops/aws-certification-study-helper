/**
 * Immutable human-readable question numbers per cert track (CLF-0001, AIF-0042).
 * Assignments live in question-banks/permanent-number-registry.json.
 */

import type { CertTrack } from './questionBank.ts'

export const PERMANENT_CERT_PREFIX: Record<CertTrack, string> = {
  clf: 'CLF',
  aif: 'AIF',
}

export function formatPermanentQuestionLabel(
  cert: CertTrack,
  permanentNumber: number,
): string {
  if (!Number.isInteger(permanentNumber) || permanentNumber < 1) {
    throw new Error(`invalid permanentNumber: ${permanentNumber}`)
  }
  return `${PERMANENT_CERT_PREFIX[cert]}-${String(permanentNumber).padStart(4, '0')}`
}

export function parsePermanentQuestionLabel(
  label: string,
): { cert: CertTrack; permanentNumber: number } | null {
  const match = label.trim().match(/^(CLF|AIF)-(\d{1,6})$/i)
  if (!match) return null
  const cert = match[1].toLowerCase() as CertTrack
  const permanentNumber = Number(match[2])
  if (!Number.isInteger(permanentNumber) || permanentNumber < 1) return null
  return { cert, permanentNumber }
}

export function permanentLabelFromStored(
  cert: CertTrack,
  permanentNumber: number | null | undefined,
): string | undefined {
  if (permanentNumber == null || !Number.isInteger(permanentNumber) || permanentNumber < 1) {
    return undefined
  }
  return formatPermanentQuestionLabel(cert, permanentNumber)
}