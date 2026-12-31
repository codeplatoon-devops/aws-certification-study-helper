export const VERIFIED_BANK_NOTICE =
  'Questions drawn from the verified bank (status = valid).'

export const AI_PRACTICE_NOTICE =
  'AI practice (not from the verified bank). This score is not used for readiness.'

const FULL_EXAM_CURRENCY_SHORT =
  'This full exam could not be filled with currency-checked questions. Try a shorter drill or ask a TA.'
const FULL_EXAM_BANK_SHORT =
  'This full exam could not be filled from the verified bank. Try a shorter drill or ask a TA.'

/** Student-facing block when a verified-bank draw cannot start. */
export function bankDrawStudentError(input: {
  form: 'full' | 'drill'
  available?: number
  complete?: boolean
  drawn: number
  currencyValidate?: boolean
}): string | null {
  const available = Number(input.available)
  const poolEmpty = Number.isFinite(available) && available <= 0
  const noneDrawn = input.drawn <= 0
  if (
    input.form === 'full' &&
    (poolEmpty || noneDrawn || input.complete === false || input.drawn !== 65)
  ) {
    return input.currencyValidate === false
      ? FULL_EXAM_BANK_SHORT
      : FULL_EXAM_CURRENCY_SHORT
  }
  if (poolEmpty || noneDrawn) {
    return 'Not enough validated questions yet — ask a TA.'
  }
  return null
}

function plural(n: number) {
  return `${n} question${n === 1 ? '' : 's'}`
}

/** Docs-currency summary for a verified-bank draw, or null when off. */
export function currencyDrawNote(input: {
  currencyValidate?: boolean
  checked?: number
  cached?: number
  unchecked?: number
}): string | null {
  if (!input.currencyValidate) return null
  const checked = Number(input.checked) || 0
  const cached = Number(input.cached) || 0
  const unchecked = Number(input.unchecked) || 0
  const parts: string[] = []
  if (checked > 0) parts.push(`${plural(checked)} re-checked against current AWS docs`)
  if (cached > 0) parts.push(`${plural(cached)} already current`)
  if (unchecked > 0) {
    parts.push(
      `${plural(unchecked)} still instructor-validated but not yet re-checked against current docs`,
    )
  }
  return parts.length > 0 ? `${parts.join('; ')}.` : null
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
