/**
 * The practice bank and a student's uploaded notes are different stores.
 * The tutor must not treat an empty Materials page as a missing bank.
 */
export const TUTOR_BANK_RULE =
  'The validated CLF-C02 and AIF-C01 practice bank is on the Practice page. This chat does not hold the full question text or the answer keys. An empty Materials page means personal notes are not uploaded. It does not mean the practice bank is missing. Do not tell the student to upload the question repository. Point to Materials only for their own files.'

export function validatedBankNotice(): string {
  return `### Tool: validated_practice_bank\n${TUTOR_BANK_RULE}`
}

export function emptyMaterialsNote(): string {
  return '### Tool: search_course_materials\nNo personal files are uploaded. Exam practice uses the validated bank on Practice. Do not describe that bank as missing.'
}
