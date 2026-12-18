/**
 * Pure helpers for Flashcards generation pickers (topic, materials, attempts).
 * Relative imports only — npm test has no Vite `@/` alias.
 */
import { attemptDate } from './attemptDate.ts'
import { isSharedClassKey } from './classLibrary.ts'
import type { CertDomain, CertTrackId } from '../../shared/domains.ts'
import {
  CERT_TRACKS,
  findDomain,
  domainsForTrack,
} from '../../shared/domains.ts'

export const CUSTOM_TOPIC_VALUE = '__custom__'

export type FlashcardMaterialSource = 'personal' | 'class'

export type FlashcardMaterialOption = {
  id: string
  filename: string
  extractedText: string
  source: FlashcardMaterialSource
}

export type FlashcardAttemptLabelInput = {
  scope?: string | null
  scorePercent?: number | null
  questionCount?: number | null
  completedAt?: string | null
}

type MaterialLike = {
  id?: string | null
  filename?: string | null
  extractedText?: string | null
  extractStatus?: string | null
  s3Key?: string | null
}

function isReadyWithText(m: MaterialLike): boolean {
  return (
    m.extractStatus === 'ready' && (m.extractedText?.trim()?.length ?? 0) > 0
  )
}

/** Compact topic string for generateFlashcards (not the full Practice scope blurb). */
export function topicHintFromDomain(domain: CertDomain): string {
  const track = CERT_TRACKS.find((item) => item.id === domain.track)
  const code = track?.code ?? domain.track.toUpperCase()
  return `${code} Domain ${domain.number}: ${domain.title}`
}

export function defaultDomainForTrack(track: CertTrackId): CertDomain {
  const first = domainsForTrack(track)[0]
  if (first) return first
  const fallback = findDomain('clf', 1)
  if (!fallback) {
    throw new Error('CERT_DOMAINS is missing CLF domain 1')
  }
  return fallback
}

/**
 * Materials ready for generation (same gate as Practice).
 * Class library wins on duplicate filenames (same rule as listStudyMaterials).
 * Pass personal rows already filtered with rowsForPersonalMaterials.
 */
export function usableMaterialsForFlashcards(
  personal: ReadonlyArray<MaterialLike>,
  shared: ReadonlyArray<MaterialLike>,
): FlashcardMaterialOption[] {
  const byName = new Map<string, FlashcardMaterialOption>()

  for (const m of personal) {
    if (!isReadyWithText(m)) continue
    const id = m.id?.trim()
    if (!id) continue
    const text = m.extractedText!.trim()
    const filename = (m.filename ?? id).trim() || id
    byName.set(filename.toLowerCase(), {
      id,
      filename,
      extractedText: text,
      source: isSharedClassKey(m.s3Key) ? 'class' : 'personal',
    })
  }

  for (const m of shared) {
    if (!isReadyWithText(m)) continue
    const id = m.id?.trim()
    if (!id) continue
    const text = m.extractedText!.trim()
    const filename = (m.filename ?? id).trim() || id
    byName.set(filename.toLowerCase(), {
      id,
      filename,
      extractedText: text,
      source: 'class',
    })
  }

  return [...byName.values()].sort((a, b) =>
    a.filename.localeCompare(b.filename, undefined, { sensitivity: 'base' }),
  )
}

export function flashcardMaterialLabel(row: FlashcardMaterialOption): string {
  const tag = row.source === 'class' ? 'class library' : 'personal'
  return `${row.filename} (${tag})`
}

/** History-style option label so similar scopes stay distinguishable. */
export function flashcardAttemptLabel(
  attempt: FlashcardAttemptLabelInput,
  options?: { locale?: string; timeZone?: string },
): string {
  const when = attemptDate(attempt.completedAt)
  const datePart = when
    ? when.toLocaleString(options?.locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
      })
    : 'Unknown date'
  const scope = (attempt.scope ?? 'Practice').trim() || 'Practice'
  const scopeShort = scope.length > 48 ? `${scope.slice(0, 45)}…` : scope
  const score =
    typeof attempt.scorePercent === 'number' && Number.isFinite(attempt.scorePercent)
      ? `${Math.round(attempt.scorePercent)}%`
      : '—'
  const count =
    typeof attempt.questionCount === 'number' && Number.isFinite(attempt.questionCount)
      ? attempt.questionCount
      : null
  const countPart = count != null ? `${count} question${count === 1 ? '' : 's'}` : null
  return [datePart, scopeShort, score, countPart].filter(Boolean).join(' · ')
}
