/**
 * The practice bank and a student's uploaded notes are different stores.
 * The tutor must not treat an empty Materials page as a missing bank.
 */
export const TUTOR_BANK_RULE =
  'The validated CLF-C02 and AIF-C01 practice bank is on the Practice page. This chat does not hold the full question text or the answer keys. An empty Materials page means personal notes are not uploaded. It does not mean the practice bank is missing. Do not tell the student to upload the question repository. Point to Materials only for their own files.'

export const TUTOR_OFFICIAL_DOCS_RULE =
  'When this chat includes excerpts labeled as official AWS documentation or validated bank notes with Source: https://docs.aws.amazon.com (or aws.amazon.com) links — including live/official excerpts tagged with Source URLs — teach and quiz from those excerpts and cite them; do not invent facts; if nothing relevant is present, say so. Personal Materials are optional when those official excerpts cover the topic. Only refuse when neither personal materials nor those official excerpts support the answer — do not invent AWS facts from memory.'

export function validatedBankNotice(): string {
  return `### Tool: validated_practice_bank\n${TUTOR_BANK_RULE}\n${TUTOR_OFFICIAL_DOCS_RULE}`
}

export function emptyMaterialsNote(): string {
  return '### Tool: search_course_materials\nNo personal files are uploaded. If official AWS documentation excerpts appear in this chat above, use those for teaching and quiz items and cite them. Exam practice drills also live on the Practice page. Do not describe the practice bank as missing.'
}
