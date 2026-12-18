export const VERIFIED_BANK_NOTICE =
  'Questions drawn from the verified bank (status = valid).'

export const AI_PRACTICE_NOTICE =
  'AI practice (not from the verified bank). This score is not used for readiness.'

const FULL_EXAM_SHORT =
  'Not enough validated questions for a full exam yet — try a shorter drill or ask a TA.'

/** Student-facing block when a verified-bank draw cannot start. */
export function bankDrawStudentError(input: {
  form: 'full' | 'drill'
  available?: number
  complete?: boolean
  drawn: number
}): string | null {
  const available = Number(input.available)
  const poolEmpty = Number.isFinite(available) && available <= 0
  const noneDrawn = input.drawn <= 0
  if (
    input.form === 'full' &&
    (poolEmpty || noneDrawn || input.complete === false || input.drawn !== 65)
  ) {
    return FULL_EXAM_SHORT
  }
  if (poolEmpty || noneDrawn) {
    return 'Not enough validated questions yet — ask a TA.'
  }
  return null
}

/** Search params that should leave the validated-bank default. */
export function launchFromSearch(params: URLSearchParams): {
  questionSource: 'generate' | null
  practiceMode: null
} {
  if (params.get('mode') === 'scenario') {
    return { questionSource: 'generate', practiceMode: null }
  }
  return { questionSource: null, practiceMode: null }
}
