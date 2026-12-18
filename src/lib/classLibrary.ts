import {
  isBankReviewer,
  type BankIdentity,
} from '../../shared/bankReview.ts'

export const CLASS_LIBRARY_PREFIX = 'class-library/'
export const PRIVATE_MATERIAL_PREFIX = 'private/materials/'

/** Student-facing empty state. Nothing has been published for the class. */
export const CLASS_LIBRARY_EMPTY_MESSAGE = 'No shared class materials yet.'

/**
 * Instructors and TAs (Cognito bank-reviewers) may publish. Students only
 * read the class library and upload private materials.
 */
export function canPublishClassLibrary(
  identity: BankIdentity | null | undefined,
): boolean {
  return isBankReviewer(identity)
}

export function isSharedClassKey(s3Key: string | null | undefined): boolean {
  return (s3Key ?? '').startsWith(CLASS_LIBRARY_PREFIX)
}

export function isPrivateMaterialKey(s3Key: string | null | undefined): boolean {
  return (s3Key ?? '').startsWith(PRIVATE_MATERIAL_PREFIX)
}

/** Class-library rows stay out of the private list. */
export function rowsForPersonalMaterials<T extends { s3Key?: string | null }>(
  rows: readonly T[],
): T[] {
  return rows.filter((row) => !isSharedClassKey(row.s3Key))
}

/** Private uploads stay out of the shared class list. */
export function rowsForClassLibrary<T extends { s3Key?: string | null }>(
  rows: readonly T[],
): T[] {
  return rows.filter((row) => !isPrivateMaterialKey(row.s3Key))
}
