import type { Schema } from '../../amplify/data/resource'
import type { Attempt } from '@/lib/attempts'
import {
  collectRecentMisses,
  formatRecentMissToolBlock,
} from '@/lib/attemptMisses'
import { buildPersonalizationSummary, type EarlierChat } from '@/lib/personalization'
import { joinTutorContext, studentFocusBlock } from '@/lib/tutorContext'
import {
  emptyMaterialsNote,
  validatedBankNotice,
} from '../../shared/tutorBankNotice.ts'
import { selectRagContext, type RagSelection } from '@/lib/ragContext'
import {
  excerptLooksCutOff,
  searchOfficialKnowledge,
} from '../../shared/officialKnowledge.ts'
import { searchOfficialAwsDocs } from '../../shared/officialDocsSearch.ts'
import {
  COHORT_SCHEDULE_VISIBLE,
  loadCycleSchedule,
  pickStudyNow,
  scopeFromSession,
} from '@/lib/schedule'
import type { StudentProfile, StudyCheckIn } from '@/lib/studentProfile'
import {
  createSourceIdFactory,
  materialsHref,
  type TutorSource,
} from '@/lib/tutorSources'

type Material = Schema['Material']['type']
type CourseChunk = Schema['CourseChunk']['type']

export type TutorToolBundle = {
  context: string
  studentContext: string
  sources: TutorSource[]
  usedSample: boolean
  retrieval: RagSelection['retrieval']
  toolsUsed: string[]
  studyNowScope: string | null
}

function withTaggedSources(rag: RagSelection): {
  context: string
  sources: TutorSource[]
} {
  // Prefer sources already attached by selectRagContext when present.
  if (rag.sources && rag.sources.length > 0) {
    return { context: rag.context, sources: rag.sources }
  }
  // Legacy untagged context — wrap as a single course blob.
  const nextId = createSourceIdFactory()
  const id = nextId()
  const source: TutorSource = {
    id,
    kind: rag.usedSample ? 'supplement' : 'course',
    label: rag.usedSample ? 'Sample study context' : 'Course materials',
    detail: rag.topics.slice(0, 4).join(', ') || undefined,
    excerpt: rag.context.slice(0, 400),
    href: '/materials',
  }
  return {
    context: `[${id}] ${rag.context}`,
    sources: [source],
  }
}

/**
 * Client-side Tutor tools (course search, study-now, student focus, official gap-fill).
 * Commercial textbooks and unofficial exam dumps are not included.
 */
export async function runTutorTools(opts: {
  message: string
  materials: Material[]
  profile: StudentProfile | null
  checkIns: StudyCheckIn[]
  recentAttempts: Attempt[]
  addressAs?: string
  earlierChats?: EarlierChat[]
}): Promise<TutorToolBundle> {
  const toolsUsed: string[] = []
  const sources: TutorSource[] = []
  const blocks: string[] = []

  // Tool: search_course_materials
  toolsUsed.push('search_course_materials')
  const rag = await selectRagContext(opts.materials, opts.message)
  const tagged = rag.context.trim()
    ? withTaggedSources(rag)
    : { context: '', sources: [] as TutorSource[] }
  for (const s of tagged.sources) sources.push(s)
  const maxSrc = sources.reduce((max, s) => {
    const n = Number(String(s.id).replace(/^src-/, ''))
    return Number.isFinite(n) && n > max ? n : max
  }, 0)
  const nextId = createSourceIdFactory(maxSrc + 1)
  const materialsEmpty = !tagged.context.trim()
  // Pull more official-doc facts when personal uploads are empty so Quiz/Explain
  // can still ground on AWS documentation instead of refusing.
  const bankFacts = searchOfficialKnowledge(opts.message, materialsEmpty ? 5 : 3)
  const uploadCutOff = excerptLooksCutOff(tagged.context)
  if (bankFacts.length > 0) {
    toolsUsed.push('search_official_aws_docs')
    const lines = bankFacts.map((fact) => {
      const id = nextId()
      sources.push({
        id,
        kind: 'external',
        label: `Official AWS docs (${fact.cert.toUpperCase()})`,
        detail: 'Approved AWS documentation excerpt for study grounding',
        excerpt: fact.fact,
        href: fact.sourceUrl,
      })
      return `[${id}] ${fact.fact}\nSource: ${fact.sourceUrl}`
    })
    blocks.push(
      `### Tool: search_official_aws_docs\nOfficial AWS documentation excerpts (and validated bank notes grounded in those docs). Prefer these when an upload is missing, empty, or cut off. Quiz and explain from these excerpts and cite them. Do not invent a definition from a word fragment or from model memory.\n${lines.join('\n')}`,
    )
  }
  // Tool: search_live_official_aws_docs (curated allowlisted index; offline by default)
  // Runs when the static bank catalog is thin or uploads are empty/truncated.
  // Distinct tool name from search_official_aws_docs so telemetry stays honest.
  const needLiveDocs =
    bankFacts.length < 2 || materialsEmpty || uploadCutOff
  if (needLiveDocs) {
    const liveDocs = await searchOfficialAwsDocs(opts.message, 3, {
      offlineOnly: true,
      excludeUrls: bankFacts.map((fact) => fact.sourceUrl),
    })
    if (liveDocs.length > 0) {
      toolsUsed.push('search_live_official_aws_docs')
      const liveLines = liveDocs.map((doc) => {
        const id = nextId()
        sources.push({
          id,
          kind: 'external',
          label: doc.title
            ? `Official AWS docs — ${doc.title}`
            : 'Official AWS documentation',
          detail: 'Allowlisted AWS documentation excerpt (curated index)',
          excerpt: doc.fact,
          href: doc.sourceUrl,
        })
        return `[${id}] ${doc.fact}\nSource: ${doc.sourceUrl}`
      })
      blocks.push(
        `### Tool: search_live_official_aws_docs\nAllowlisted official AWS documentation excerpts for topics where the static bank catalog or personal upload is thin. Cite these Source URLs. Do not invent AWS facts outside these excerpts.\n${liveLines.join('\n')}`,
      )
    }
  }
  blocks.push(validatedBankNotice())
  blocks.push(
    tagged.context
      ? `### Tool: search_course_materials (${rag.retrieval})\n${
          uploadCutOff
            ? bankFacts.length > 0
              ? 'TRUNCATED UPLOAD: this excerpt stops before the sentence ends. Do not present the cut-off text as the full answer. Complete it from the validated bank notes above.\n'
              : 'TRUNCATED UPLOAD: this excerpt stops before the sentence ends. Do not invent the missing words.\n'
            : ''
        }${tagged.context}`
      : emptyMaterialsNote(),
  )

  // Tool: get_study_now (paramedic Cycle calendar; hidden for AWS cert practice)
  let studyNowScope: string | null = null
  if (COHORT_SCHEDULE_VISIBLE) {
    toolsUsed.push('get_study_now')
    try {
      const schedule = await loadCycleSchedule()
      if (schedule) {
        const study = pickStudyNow(schedule)
        const focus = study.focus
        if (focus) {
          studyNowScope = scopeFromSession(focus)
          const id = nextId()
          const summary = [
            `Cycle ${schedule.cycle}`,
            `Today (${study.today}): ${focus.date} — ${focus.label}`,
            focus.chapters.length
              ? `Chapters: ${focus.chapters.slice(0, 8).join(', ')}`
              : null,
            focus.topics.length ? `Topics: ${focus.topics.join(', ')}` : null,
            study.upcoming.length > 1
              ? `Upcoming: ${study.upcoming
                  .slice(0, 4)
                  .map((s) => `${s.date} ${s.label}`)
                  .join('; ')}`
              : null,
          ]
            .filter(Boolean)
            .join('\n')
          sources.push({
            id,
            kind: 'schedule',
            label: `Cycle ${schedule.cycle} schedule — ${focus.label}`,
            detail: focus.date,
            excerpt: summary.slice(0, 500),
            href: '/dashboard',
          })
          blocks.push(`### Tool: get_study_now\n[${id}]\n${summary}`)
        } else {
          blocks.push('### Tool: get_study_now\nNo upcoming session found.')
        }
      } else {
        blocks.push('### Tool: get_study_now\nSchedule not loaded.')
      }
    } catch {
      blocks.push('### Tool: get_study_now\nSchedule unavailable.')
    }
  }

  // Tool: recent_miss (up to 3 structured misses with citable sources)
  const recentMisses = collectRecentMisses(opts.recentAttempts)
  if (recentMisses.length > 0) {
    toolsUsed.push('recent_miss')
    const missTool = formatRecentMissToolBlock(recentMisses, nextId)
    for (const s of missTool.sources) sources.push(s)
    blocks.push(missTool.block)
  }

  // Tool: get_student_focus
  toolsUsed.push('get_student_focus')
  const studentContext = buildPersonalizationSummary({
    profile: opts.profile,
    checkIns: opts.checkIns,
    recentAttempts: opts.recentAttempts,
    addressAs: opts.addressAs,
    earlierChats: opts.earlierChats,
    // Detail lives in Tool: recent_miss — keep personalization to a pointer.
    embedMissDetails: recentMisses.length === 0,
  })
  let focusBlock = studentFocusBlock(null)
  if (studentContext) {
    const id = nextId()
    sources.push({
      id,
      kind: 'profile',
      label: 'Your study profile / check-ins',
      detail: 'Owner-private Settings data',
      excerpt: studentContext.slice(0, 400),
      href: '/settings',
    })
    focusBlock = studentFocusBlock(id)
  }

  // studentContext is a separate tutorChat argument, placed before this slice.
  // Repeating it here would push course text out of the 24000-character window.
  const context = joinTutorContext(focusBlock, blocks)

  return {
    context,
    studentContext,
    sources,
    usedSample: rag.usedSample,
    retrieval: rag.retrieval,
    toolsUsed,
    studyNowScope,
  }
}

/** Re-export helper for building course source rows from a chunk. */
export function courseSourceFromChunk(
  id: string,
  chunk: CourseChunk,
  excerpt: string,
): TutorSource {
  const chapterLabel =
    String(chunk.chapter) === '0'
      ? 'Course extras'
      : `Chapter ${chunk.chapter}`
  const filename = chunk.source || 'course-material'
  return {
    id,
    kind: 'course',
    label: `${filename} (${chapterLabel})`,
    detail: chapterLabel,
    excerpt: excerpt.slice(0, 500),
    href: materialsHref(filename),
  }
}
