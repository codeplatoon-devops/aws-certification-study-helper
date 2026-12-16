/** Study modes that shape the tutor’s reply for every student. */

export const TUTOR_MODE_IDS = [
  'ask',
  'explain',
  'quiz',
  'compare',
  'weak_topics',
  'walk_miss',
] as const

export type TutorModeId = (typeof TUTOR_MODE_IDS)[number]

export type TutorMode = {
  id: TutorModeId
  label: string
  shortHint: string
  placeholder: string
  /** Optional starter text dropped into an empty composer when the mode is picked. */
  composerSeed?: string
}

export const TUTOR_MODES: TutorMode[] = [
  {
    id: 'ask',
    label: 'Ask',
    shortHint: 'Open question',
    placeholder: 'Ask about a CLF or AIF topic…',
  },
  {
    id: 'explain',
    label: 'Explain',
    shortHint: 'Clear walkthrough',
    placeholder: 'Name a concept to explain (for example, VPC peering)…',
    composerSeed: 'Explain this concept in plain language for an AWS cert student: ',
  },
  {
    id: 'quiz',
    label: 'Quiz me',
    shortHint: 'Multiple choice',
    placeholder: 'Topic to quiz (for example, S3 storage classes)…',
    composerSeed: 'Quiz me with one multiple-choice question on: ',
  },
  {
    id: 'compare',
    label: 'Compare',
    shortHint: 'Two services',
    placeholder: 'Compare two services (for example, SQS vs SNS)…',
    composerSeed: 'Compare these two AWS services for the exam: ',
  },
  {
    id: 'weak_topics',
    label: 'Weak topics',
    shortHint: 'From my profile',
    placeholder: 'Coach me on my weak topics…',
  },
  {
    id: 'walk_miss',
    label: 'Walk a miss',
    shortHint: 'Missed practice item',
    placeholder: 'Paste a missed question, or use Explain from Practice…',
    composerSeed:
      'Walk me through this missed practice item. Tell me why the keyed answer is right and what I likely misunderstood:\n\n',
  },
]

export function tutorModeById(id: string | null | undefined): TutorMode {
  return TUTOR_MODES.find((mode) => mode.id === id) ?? TUTOR_MODES[0]!
}

export function isTutorModeId(value: string): value is TutorModeId {
  return (TUTOR_MODE_IDS as readonly string[]).includes(value)
}

/**
 * Mode instructions are injected into the course context window so a
 * web-only deploy can expand tutor usefulness without a Lambda schema change.
 */
export function buildTutorModeBlock(
  modeId: TutorModeId,
  opts: {
    weakTopics?: string | null
    scopeHint?: string | null
  } = {},
): string {
  const weak = opts.weakTopics?.trim() || ''
  const scope = opts.scopeHint?.trim() || ''
  const shared = [
    '### Tutor mode instructions (follow for this turn)',
    '- Stay inside the course material, validated bank notes, and official AWS documentation excerpts in this chat.',
    '- If personal Materials are empty but official AWS documentation excerpts are present, teach or quiz from those excerpts and cite them. Do not refuse solely because Materials is empty.',
    '- Prefer short, scannable markdown: short headings, bullet lists, bold key terms.',
    '- End with 1–2 follow-up suggestions a student can tap.',
    '- When useful, put a concrete practice topic label in citedTopics (for example a domain or service name).',
  ]

  switch (modeId) {
    case 'explain':
      return [
        ...shared,
        '- Mode: Explain. Teach the concept step by step.',
        '- Structure: What it is → Why it matters on the exam → Common mix-ups → One memory tip.',
        scope ? `- Focus scope hint from the student: ${scope}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    case 'quiz':
      return [
        ...shared,
        '- Mode: Quiz me. Ask exactly ONE multiple-choice question with four options labeled A–D.',
        '- Ground the stem and the keyed answer in the provided notes or official AWS documentation excerpts in this chat. Do not invent AWS facts.',
        '- If official AWS documentation excerpts cover the topic, quiz from them even when personal Materials are empty.',
        '- After the options, do NOT reveal the answer yet. Ask the student to reply with a letter.',
        '- When the student already answered with A/B/C/D in recent chat, grade that letter, explain briefly, then offer another question on the same topic.',
        scope ? `- Quiz topic hint: ${scope}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    case 'compare':
      return [
        ...shared,
        '- Mode: Compare. Contrast two AWS services or features the student named.',
        '- Use a short markdown table or two bullet columns: When to use A, When to use B, Exam trap.',
        '- If only one service was named, ask which second service to compare.',
        scope
          ? `- Navigation focus (use as one side of the compare if helpful): ${scope}`
          : null,
      ]
        .filter(Boolean)
        .join('\n')
    case 'weak_topics':
      return [
        ...shared,
        '- Mode: Weak topics. Coach from the student’s private weak-topic list and recent misses in personalization.',
        weak
          ? `- Student-reported weak topics: ${weak}`
          : '- No self-reported weak topics yet. Prefer recent practice misses or weak areas already listed in the student personalization block. Only ask which CLF/AIF domain feels weakest if that block has no practice record.',
        '- Open with the highest-priority gap, then one short check question (multiple choice).',
      ].join('\n')
    case 'walk_miss':
      return [
        ...shared,
        '- Mode: Walk through a miss. The student is reviewing a practice item they got wrong.',
        '- When the student asks about a recent miss (or pastes one), explain the concept using any official AWS excerpt or Source URL in the message or personalization block, contrast their choice with the correct one, and suggest one targeted practice drill. Cite the source.',
        '- Prefer facts already listed under Recent practice misses or in the Explain hand-off message over inventing a key.',
        '- Do not invent an answer key or AWS facts that are not in the message, materials, or linked official docs.',
        '- Official items are multiple choice — do not ask for a free-response rewrite of the stem.',
      ].join('\n')
    case 'ask':
    default:
      return [
        ...shared,
        '- Mode: Ask. Answer the student’s question directly and concisely.',
        scope ? `- Optional focus from navigation: ${scope}` : null,
      ]
        .filter(Boolean)
        .join('\n')
  }
}

/** Prefill the composer when switching modes (weak topics use profile text). */
export function composerSeedForMode(
  modeId: TutorModeId,
  opts: { weakTopics?: string | null; scopeHint?: string | null } = {},
): string {
  const mode = tutorModeById(modeId)
  if (modeId === 'weak_topics') {
    const weak = opts.weakTopics?.trim()
    if (weak) {
      return `Help me strengthen these weak topics: ${weak}`
    }
    return 'Help me strengthen weak areas from my recent practice misses, then quiz me.'
  }
  if (modeId === 'ask' && opts.scopeHint?.trim()) {
    return `Help me study: ${opts.scopeHint.trim()}`
  }
  const seed = mode.composerSeed ?? ''
  if (
    seed &&
    opts.scopeHint?.trim() &&
    (modeId === 'explain' || modeId === 'quiz' || modeId === 'compare')
  ) {
    return `${seed}${opts.scopeHint.trim()}`
  }
  return seed
}

/** Same 24k window the Lambda keeps for course context. */
export const TUTOR_CONTEXT_CHAR_LIMIT = 24_000

/**
 * Prepend mode instructions without pushing course text out of the Lambda window.
 */
export function joinModeAndCourseContext(
  modeBlock: string,
  courseContext: string,
  limit = TUTOR_CONTEXT_CHAR_LIMIT,
): string {
  const sep = '\n\n'
  const room = Math.max(0, limit - modeBlock.length - sep.length)
  return `${modeBlock}${sep}${courseContext.slice(0, room)}`
}

/**
 * Decide whether a mode chip may rewrite the composer.
 * - Empty composer → apply (including clearing to blank Ask).
 * - Composer still equals the last auto-seed we applied → swap/clear for the new mode.
 * - Anything else → leave the student’s typed draft alone.
 */
export function shouldReplaceComposerDraft(
  currentDraft: string | null | undefined,
  nextSeed: string,
  lastAppliedSeed: string | null | undefined,
): boolean {
  const current = (currentDraft ?? '').trim()
  const next = (nextSeed ?? '').trim()
  const last = (lastAppliedSeed ?? '').trim()
  if (!current) return true
  if (last && current === last) return true
  if (next && current === next) return true
  return false
}

/** @deprecated Use shouldReplaceComposerDraft so mode switches can replace prior seeds. */
export function shouldApplyComposerSeed(
  currentDraft: string | null | undefined,
  seed: string,
): boolean {
  return shouldReplaceComposerDraft(currentDraft, seed, null)
}
