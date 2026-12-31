import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useStudentProfile } from '@/auth/student-profile-context'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PermanentQuestionBadge } from '@/components/bank/PermanentQuestionBadge'
import { ReportQuestionButton } from '@/components/bank/ReportQuestionButton'
import { examReviewHeading } from '../../shared/examReview.ts'
import { DomainFeedback } from '@/components/DomainFeedback'
import { ExamBreakdown } from '@/components/ExamBreakdown'
import { dataClient } from '@/lib/amplifyData'
import { listStudyMaterials } from '@/lib/listAll'
import { selectRagContext } from '@/lib/ragContext'
import {
  AI_PRACTICE_NOTICE,
  VERIFIED_BANK_NOTICE,
  bankDrawStudentError,
  currencyDrawNote,
  launchFromSearch,
} from '@/lib/practiceLaunch'
import { logTimer, logTimerFailure } from '../../shared/jeopardy/timerLog.ts'
import { clampQuestionCount } from '@/lib/studentProfile'
import { reportCaught, reportError } from '@/lib/errorLog'
import { scrollToLocationHash } from '@/lib/hashScroll'
import { track as trackEvent } from '@/lib/telemetry'
import { inferTopicsFromScope } from '@/lib/topics'
import {
  CERT_TRACKS,
  domainFromScope,
  domainNumberForItem,
  domainsForTrack,
  findDomain,
  FULL_EXAM_QUESTIONS,
  scopeFromDomain,
  type CertTrackId,
} from '../../shared/domains.ts'
import { weakDomains } from '../../shared/readiness.ts'
import type { Schema } from '../../amplify/data/resource'
import { requireRemappedIndexes } from '../../shared/bankReview.ts'
import { sanitizeBankText } from '../../shared/questionBank.ts'
import {
  correctOptionText,
  formatSelectedOptions,
  isObjectiveCorrect,
  isObjectiveType,
  parseMultiSelectAnswer,
  scoreAttempt,
} from '../../shared/grading.ts'

function clampInt(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

function sanitizeDigitDraft(raw: string): string {
  return raw.replace(/\D/g, '')
}

function commitIntDraft(
  raw: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const digits = sanitizeDigitDraft(raw)
  if (!digits) return fallback
  return clampInt(Number(digits), min, max, fallback)
}

type Material = Schema['Material']['type']

type Question = {
  id: string
  type: 'multiple_choice' | 'written' | 'true_false' | 'multi_select'
  stem: string
  options?: string[]
  /** 0-based answer key (validated server-side). */
  correctIndex?: number
  correctIndexes?: number[]
  /** Bank grade returned with the score. Results use this label. */
  serverCorrect?: boolean
  correctAnswer?: string
  /** Text keys for History rescoring after option shuffle. */
  correctAnswers?: string[]
  rubric?: string
  rubricPoints?: string[]
  explanation?: string
  /** Verbatim course-text span that supports the key / rubric. */
  evidenceQuote?: string
  /** Present when the bank item already has an explicit domain. */
  domainNumber?: number | null
  tags?: string[]
  permanentLabel?: string
  examNumber?: number
}

type KeyAudit = { verified: number; removed: number; requested?: number }

type AuditResult = { id: string; verified: boolean; reason?: string }

type ScenarioStep = {
  id: string
  prompt: string
  expectedPoints?: string
  evidenceQuotes?: string[]
}

type VerifiedScenario = {
  vignette: string
  steps: ScenarioStep[]
  verified: boolean
  verificationNotes?: string
}

type WrittenGrade = {
  id: string
  score: number
  feedback: string
  pointsMet?: string[]
  pointsPartial?: string[]
  pointsMissed?: string[]
  criticalError?: boolean
}

type Phase = 'setup' | 'taking' | 'results'

/** Drop any key the draw response might still contain. Scoring loads it after submit. */
function withoutAnswerKey(question: Question): Question {
  return {
    id: question.id,
    type: question.type,
    stem: question.stem,
    options: question.options,
    domainNumber: question.domainNumber,
    tags: question.tags,
    permanentLabel: question.permanentLabel,
    examNumber: question.examNumber,
  }
}

function explicitDomain(question: Question, track: CertTrackId): number | null {
  return domainNumberForItem({
    cert: track,
    domainNumber: question.domainNumber,
    tags: question.tags,
  })
}

async function attachBankKeys(
  questions: Question[],
  answers: Record<string, string>,
  token: string,
  scope: string,
  track: CertTrackId,
): Promise<{
  questions: Question[]
  scorePercent: number
  mcCorrect: number
  mcTotal: number
  saved: boolean
}> {
  const { data, errors } = await dataClient.mutations.gradeBankAttempt({
    answersJson: JSON.stringify(
      questions.map((question) => ({
        id: question.id,
        answer: answers[question.id] ?? '',
      })),
    ),
    drawToken: token,
    scope: scope.trim(),
    topicsJson: JSON.stringify([track === 'aif' ? 'AIF-C01' : 'CLF-C02']),
    questionsJson: JSON.stringify(
      questions.map((question) => ({
        id: question.id,
        type: question.type,
        stem: question.stem,
        options: question.options ?? [],
        domainNumber: explicitDomain(question, track),
      })),
    ),
  })
  if (errors?.length) {
    throw new Error(errors.map((item) => item.message).join('; '))
  }
  const payload =
    typeof data === 'string'
      ? (JSON.parse(data) as {
          results?: Array<{
            id?: string
            correct?: boolean
            correctAnswers?: string[]
            explanation?: string
          }>
          scorePercent?: number
          mcCorrect?: number
          mcTotal?: number
          attemptId?: string | null
        })
      : ((data ?? {}) as {
          results?: Array<{
            id?: string
            correct?: boolean
            correctAnswers?: string[]
            explanation?: string
          }>
          scorePercent?: number
          mcCorrect?: number
          mcTotal?: number
          attemptId?: string | null
        })
  const byId = new Map(
    (payload.results ?? [])
      .filter((row) => typeof row.id === 'string')
      .map((row) => [row.id as string, row]),
  )
  if (byId.size !== questions.length) {
    throw new Error(
      'Grading returned an incomplete key set. Start the practice set again.',
    )
  }
  const scored = questions.map((question, index) => {
    const row = byId.get(question.id)
    if (!row) {
      throw new Error(
        `Missing grade for question ${question.id}. Start the practice set again.`,
      )
    }
    const options = (question.options ?? []).map(sanitizeBankText)
    const correctAnswers = row.correctAnswers ?? []
    const correctIndexes = requireRemappedIndexes(options, correctAnswers)
    const multi =
      question.type === 'multi_select' || correctAnswers.length > 1
    return {
      ...question,
      stem: sanitizeBankText(question.stem),
      options,
      correctIndexes,
      correctIndex: multi ? undefined : correctIndexes[0],
      correctAnswer: multi ? undefined : correctAnswers[0],
      correctAnswers,
      serverCorrect: typeof row.correct === 'boolean' ? row.correct : undefined,
      explanation: row.explanation
        ? sanitizeBankText(row.explanation)
        : undefined,
      examNumber: index + 1,
    }
  })
  return {
    questions: scored,
    scorePercent: Number(payload.scorePercent ?? 0),
    mcCorrect: Number(payload.mcCorrect ?? 0),
    mcTotal: Number(payload.mcTotal ?? scored.length),
    saved: Boolean(payload.attemptId),
  }
}

type PracticeMode = 'practice' | 'scenario'

export function PracticeTestPage() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const { profile } = useStudentProfile()
  const [materials, setMaterials] = useState<Material[]>([])
  const [track, setTrack] = useState<CertTrackId>('clf')
  const [domainNumber, setDomainNumber] = useState(1)
  const [scope, setScope] = useState(() =>
    scopeFromDomain(findDomain('clf', 1)!),
  )
  const [questionCount, setQuestionCount] = useState(5)
  const [questionCountDraft, setQuestionCountDraft] = useState('5')
  const [questionCountEditing, setQuestionCountEditing] = useState(false)
  const appliedProfileDefaults = useRef(false)
  const [examMode, setExamMode] = useState(false)
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(0)
  const [timeLimitDraft, setTimeLimitDraft] = useState('0')
  const [timeLimitEditing, setTimeLimitEditing] = useState(false)
  const [practiceMode] = useState<PracticeMode>('practice')
  const [questionSource, setQuestionSource] = useState<'bank' | 'generate'>(
    'bank',
  )
  const [showAiPractice, setShowAiPractice] = useState(false)
  const [practiceLength, setPracticeLength] = useState<'drill' | 'full'>('drill')
  const linkedScope = Boolean(searchParams.get('scope')?.trim())
  const [showMoreOptions, setShowMoreOptions] = useState(linkedScope)
  const [preserveLinkedScope, setPreserveLinkedScope] = useState(linkedScope)
  const [phase, setPhase] = useState<Phase>('setup')
  const [busy, setBusy] = useState(false)
  const [contextLoading, setContextLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Progress text for long steps (neutral, not an error). */
  const [status, setStatus] = useState<string | null>(null)
  const [questions, setQuestions] = useState<Question[]>([])
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [usedSample, setUsedSample] = useState(false)
  const [contextUsed, setContextUsed] = useState('')
  const [retrievalMode, setRetrievalMode] = useState<
    'semantic' | 'enhanced-lexical' | 'sample'
  >('sample')
  const [contextTopics, setContextTopics] = useState<string[]>([])
  const [retrievalNote, setRetrievalNote] = useState<string | null>(null)
  const [keyAudit, setKeyAudit] = useState<KeyAudit | null>(null)
  const [writtenGrades, setWrittenGrades] = useState<WrittenGrade[]>([])
  const [mcCorrect, setMcCorrect] = useState(0)
  const [mcTotal, setMcTotal] = useState(0)
  const [scorePercent, setScorePercent] = useState(0)
  const [vignette, setVignette] = useState('')
  const [scenarioPack, setScenarioPack] = useState<VerifiedScenario[]>([])
  const [scenarioIndex, setScenarioIndex] = useState(0)
  const [scenarioVerified, setScenarioVerified] = useState(false)
  const [scenarioChapter, setScenarioChapter] = useState<string | undefined>()
  const [verificationNotes, setVerificationNotes] = useState<string | undefined>()
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [drawToken, setDrawToken] = useState<string | null>(null)
  const [showIncorrectOnly, setShowIncorrectOnly] = useState(false)
  const autoSubmitRef = useRef(false)
  const submitRef = useRef<
    ((opts?: { forcePartial?: boolean }) => Promise<void>) | null
  >(null)

  const currentScenarioQuestions = useMemo(() => {
    if (practiceMode !== 'scenario' || scenarioPack.length === 0) {
      return questions
    }
    const prefix = `v${scenarioIndex + 1}_`
    return questions.filter((q) => q.id.startsWith(prefix))
  }, [practiceMode, scenarioPack.length, scenarioIndex, questions])

  // Scroll on first mount and hash navigation only. Practice mounts after the
  // auth check, and retry-until-mounted waits for the breakdown card. Do not
  // re-run when `phase` returns to setup; that would jump away from the form.
  useEffect(() => {
    let stop = scrollToLocationHash(location.hash || window.location.hash)
    const onHashChange = () => {
      stop()
      stop = scrollToLocationHash(window.location.hash)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => {
      stop()
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [location.hash])

  useEffect(() => {
    const scopeParam = searchParams.get('scope')
    if (scopeParam?.trim()) {
      setScope(scopeParam.trim())
      const match = domainFromScope(scopeParam)
      if (match) {
        setTrack(match.track)
        setDomainNumber(match.number)
      }
    }
    const launch = launchFromSearch(searchParams)
    if (launch.questionSource === 'generate') {
      setQuestionSource('generate')
      setShowAiPractice(true)
    }
    const countParam = searchParams.get('count')
    if (countParam) {
      const next = clampInt(Number(countParam), 3, 15, 5)
      setQuestionCount(next)
      setQuestionCountDraft(String(next))
    }
  }, [searchParams])

  useEffect(() => {
    if (appliedProfileDefaults.current || !profile) return
    if (searchParams.get('count')) {
      appliedProfileDefaults.current = true
      return
    }
    if (typeof profile.defaultQuestionCount === 'number') {
      const next = clampQuestionCount(profile.defaultQuestionCount)
      setQuestionCount(next)
      setQuestionCountDraft(String(next))
    }
    appliedProfileDefaults.current = true
  }, [profile, searchParams])


  useEffect(() => {
    void (async () => {
      setContextLoading(true)
      try {
        const mats = await listStudyMaterials()
        setMaterials(mats)
      } catch (err) {
        setMaterials([])
        setError(
          err instanceof Error
            ? `Could not load materials: ${err.message}`
            : 'Could not load materials',
        )
      }
      setContextLoading(false)
    })()
  }, [])

  const readyCount = useMemo(
    () =>
      materials.filter(
        (m) => m.extractStatus === 'ready' && (m.extractedText?.trim()?.length ?? 0) > 0,
      ).length,
    [materials],
  )

  useEffect(() => {
    if (phase !== 'taking' || !examMode || !timeLimitMinutes || secondsLeft == null) {
      return
    }
    if (secondsLeft <= 0) {
      if (!autoSubmitRef.current) {
        autoSubmitRef.current = true
        logTimer('info', 'PracticeTestPage.examTimer', 'expired', {
          timerDurationSec: timeLimitMinutes * 60,
        })
        void Promise.resolve(submitRef.current?.({ forcePartial: true })).catch((err) => {
          logTimerFailure('PracticeTestPage.examTimer', err, {
            timerDurationSec: timeLimitMinutes * 60,
          })
          reportCaught('practice-exam-timer', err)
        })
      }
      return
    }
    const id = window.setTimeout(() => {
      setSecondsLeft((s) => (s == null ? s : s - 1))
    }, 1000)
    return () => window.clearTimeout(id)
  }, [phase, examMode, timeLimitMinutes, secondsLeft])

  async function gradeWritten(
    written: Question[],
    context: string,
  ): Promise<WrittenGrade[]> {
    if (written.length === 0) return []
    const items = written.map((q) => ({
      id: q.id,
      stem: q.stem,
      rubric: q.rubric ?? '',
      rubricPoints: q.rubricPoints,
      answer: answers[q.id] ?? '',
    }))
    const { data, errors } = await dataClient.mutations.gradeWrittenAnswers({
      context,
      itemsJson: JSON.stringify(items),
    })
    if (errors?.length) {
      throw new Error(errors.map((e) => e.message).join('; '))
    }
    const payload =
      typeof data === 'string'
        ? (JSON.parse(data) as { grades?: WrittenGrade[] })
        : ((data ?? {}) as { grades?: WrittenGrade[] })
    const byId = new Map<string, WrittenGrade>()
    for (const g of Array.isArray(payload.grades) ? payload.grades : []) {
      const id = String(g.id ?? '').trim()
      if (!id) continue
      const scoreNum = Number(g.score)
      if (!Number.isFinite(scoreNum)) continue
      byId.set(id, {
        id,
        score: Math.min(100, Math.max(0, Math.round(scoreNum))),
        feedback: String(g.feedback ?? ''),
        pointsMet: Array.isArray(g.pointsMet) ? g.pointsMet : undefined,
        pointsPartial: Array.isArray(g.pointsPartial) ? g.pointsPartial : undefined,
        pointsMissed: Array.isArray(g.pointsMissed) ? g.pointsMissed : undefined,
        criticalError: g.criticalError === true,
      })
    }
    // Never score a missing grade as 0: fail so the student can resubmit.
    const missing = written.filter((q) => !byId.has(q.id))
    if (missing.length > 0) {
      throw new Error(
        `Grading did not return a score for ${missing.length} written answer(s). Your answers are kept — submit again.`,
      )
    }
    return written.map((q) => byId.get(q.id)!)
  }

  async function finishAttempt(opts: {
    questions: Question[]
    grades: WrittenGrade[]
    correct: number
    objectiveCount: number
    overall: number
    writtenAvg: number | null
    writtenCount: number
    mode: 'practice' | 'exam' | 'scenario'
    vignetteText?: string
    verified?: boolean
    chapter?: string
    vignettes?: string[]
    verificationNotes?: string
    alreadySaved?: boolean
  }) {
    const topics = [
      ...new Set([...inferTopicsFromScope(scope), ...contextTopics]),
    ].slice(0, 10)
    const elapsedSeconds =
      startedAt != null ? Math.max(0, Math.round((Date.now() - startedAt) / 1000)) : undefined

    const payloadJson = JSON.stringify({
      questions: opts.questions.map((question, index) => ({
        ...question,
        examNumber: question.examNumber ?? index + 1,
      })),
      answers,
      grades: opts.grades,
      usedSample,
      topics,
      questionSource,
      retrieval: questionSource === 'bank' ? 'bank' : retrievalMode,
      mode: opts.mode,
      examMode: examMode || opts.mode === 'exam',
      timeLimitMinutes: timeLimitMinutes > 0 ? timeLimitMinutes : undefined,
      elapsedSeconds,
      vignette: opts.vignetteText,
      verified: opts.verified,
      chapter: opts.chapter,
      vignettes: opts.vignettes,
      verificationNotes: opts.verificationNotes,
      gradingVersion: 2,
      keyAudit: keyAudit ?? undefined,
      retrievalNote: retrievalNote ?? undefined,
      ...(questionSource === 'bank' && drawToken ? { drawToken } : {}),
    })

    if (!opts.alreadySaved) {
      const { errors: saveErrors } = await dataClient.models.Attempt.create({
        scope: scope.trim(),
        questionCount: opts.questions.length,
        scorePercent: Math.round(opts.overall * 10) / 10,
        mcCorrect: opts.correct,
        mcTotal: opts.objectiveCount,
        writtenAvgScore: opts.writtenAvg ?? undefined,
        writtenTotal: opts.writtenCount,
        usedSampleContext: usedSample,
        payloadJson,
        topicsJson: JSON.stringify(topics),
        completedAt: new Date().toISOString(),
      })
      if (saveErrors?.length) {
        throw new Error(saveErrors.map((e) => e.message).join('; '))
      }
    }

    setMcCorrect(opts.correct)
    setMcTotal(opts.objectiveCount)
    setWrittenGrades(opts.grades)
    setScorePercent(Math.round(opts.overall * 10) / 10)
    setPhase('results')
  }

  async function onGenerate(
    event: FormEvent,
    source: 'bank' | 'generate' = 'bank',
  ) {
    event.preventDefault()
    setQuestionSource(source)
    setError(null)
    const committedCount = questionCountEditing
      ? commitIntDraft(questionCountDraft, 3, 15, questionCount)
      : clampInt(questionCount, 3, 15, 5)
    const committedMinutes = timeLimitEditing
      ? commitIntDraft(timeLimitDraft, 0, 180, timeLimitMinutes)
      : clampInt(timeLimitMinutes, 0, 180, 0)
    logTimer('info', 'PracticeTestPage.onGenerate', 'time_limit_committed', {
      timerDurationSec: committedMinutes * 60,
      draft: timeLimitDraft,
    })
    setQuestionCount(committedCount)
    setQuestionCountDraft(String(committedCount))
    setQuestionCountEditing(false)
    setTimeLimitMinutes(committedMinutes)
    setTimeLimitDraft(String(committedMinutes))
    setTimeLimitEditing(false)
    if (!scope.trim()) {
      if (source === 'generate') setShowAiPractice(true)
      else setShowMoreOptions(true)
      setError('Add a scope or topic before starting practice.')
      return
    }
    setBusy(true)
    autoSubmitRef.current = false
    try {
      setKeyAudit(null)
      if (source === 'bank') {
        const currencyWaitMessages = [
          'Hold on while we check that these questions match current AWS documentation…',
          'Checking official sources…',
          'Almost ready…',
        ]
        let waitTick = 0
        setStatus(currencyWaitMessages[0] ?? 'Loading validated questions…')
        const waitStarted = Date.now()
        const waitTimer = window.setInterval(() => {
          waitTick += 1
          const elapsedSec = Math.floor((Date.now() - waitStarted) / 1000)
          const label =
            currencyWaitMessages[waitTick % currencyWaitMessages.length] ??
            currencyWaitMessages[0]
          setStatus(`${label} (${elapsedSec}s)`)
        }, 2500)
        const fullExam = practiceLength === 'full'
        // The deployed draw accepts cert, count, and form. Do not send the
        // selected domain: there is no argument for it, and filtering this
        // random sample on the client would drop untagged questions.
        let payload: {
          questions?: Question[]
          available?: number
          drawToken?: string
          complete?: boolean
          currencyChecked?: number
          currencyCached?: number
          currencyUnchecked?: number
          currencyValidate?: boolean
        }
        try {
          const { data, errors } = await dataClient.queries.drawValidBankQuestions({
            cert: track,
            count: fullExam ? FULL_EXAM_QUESTIONS : committedCount,
            ...(fullExam ? { form: 'full' } : {}),
          })
          if (errors?.length) {
            throw new Error(errors.map((item) => item.message).join('; '))
          }
          payload =
            typeof data === 'string'
              ? (JSON.parse(data) as typeof payload)
              : ((data ?? {}) as typeof payload)
        } finally {
          window.clearInterval(waitTimer)
        }
        const next = (payload.questions ?? []).map(withoutAnswerKey)
        const blocker = bankDrawStudentError({
          form: fullExam ? 'full' : 'drill',
          available: payload.available,
          complete: payload.complete,
          drawn: next.length,
          currencyValidate: payload.currencyValidate,
        })
        if (blocker) throw new Error(blocker)
        if (!payload.drawToken) {
          throw new Error('Practice draw did not include a grading token. Start again.')
        }
        setDrawToken(payload.drawToken)
        setQuestions(
          next.map((question, index) => ({
            ...question,
            examNumber: index + 1,
          })),
        )
        setAnswers({})
        setWrittenGrades([])
        setUsedSample(false)
        setContextUsed('')
        setRetrievalMode('enhanced-lexical')
        setContextTopics([track === 'aif' ? 'AIF-C01' : 'CLF-C02'])
        setRetrievalNote(
          currencyDrawNote({
            currencyValidate: payload.currencyValidate,
            checked: payload.currencyChecked,
            cached: payload.currencyCached,
            unchecked: payload.currencyUnchecked,
          }),
        )
        setVignette('')
        setScenarioPack([])
        setPhase('taking')
        setStartedAt(Date.now())
        if (examMode && committedMinutes > 0) {
          logTimer('info', 'PracticeTestPage.examTimer', 'started', {
            timerDurationSec: committedMinutes * 60,
          })
          setSecondsLeft(committedMinutes * 60)
        } else {
          setSecondsLeft(null)
        }
        setStatus(null)
        trackEvent('practice_test_generated', {
          mode: examMode ? 'exam' : 'practice',
          source: 'bank',
          questionCount: next.length,
          examMode,
        })
        return
      }
      setStatus('Searching your study materials…')
      const selected = await selectRagContext(materials, scope)
      setRetrievalNote(
        selected.retrieval === 'semantic'
          ? null
          : `Keyword fallback: ${selected.fallbackReason ?? 'semantic search unavailable'}`,
      )
      setUsedSample(selected.usedSample)
      setContextUsed(selected.context)
      setRetrievalMode(selected.retrieval)
      setContextTopics(selected.topics)
      if (!selected.context.trim()) {
        const retrieval = selected.fallbackReason?.trim()
        reportError({
          message: retrieval
            ? `AI practice had no course text. ${retrieval}`
            : 'AI practice had no course text.',
          componentHint: 'practice.generate',
        })
        throw new Error(
          'Add study materials on the Materials page before generating. This app does not fill in sample notes.',
        )
      }

      const safeCount = committedCount
      setQuestionCount(safeCount)

      setStatus('Writing multiple-choice questions from the course text…')
      const { data, errors } = await dataClient.mutations.generatePracticeTest({
        scope: scope.trim(),
        questionCount: safeCount,
        mcPercent: 100,
        context: selected.context,
        courseFormat: true,
      })
      if (errors?.length) {
        throw new Error(errors.map((e) => e.message).join('; '))
      }

      const payload =
        typeof data === 'string'
          ? (JSON.parse(data) as {
              questions?: Question[]
              generation?: { audited?: boolean; verifiedCount?: number }
            })
          : ((data ?? {}) as {
              questions?: Question[]
              generation?: { audited?: boolean; verifiedCount?: number }
            })

      const generated = Array.isArray(payload.questions)
        ? payload.questions
        : []
      if (generated.length === 0) {
        throw new Error('No questions were generated. Try a broader scope.')
      }

      // The server already audited keys when generation.audited is true.
      // Older backends still need the separate verify call.
      const objectiveForAudit = generated.filter((q) => isObjectiveType(q.type))
      let nextQuestions = generated
      if (payload.generation?.audited) {
        setKeyAudit({
          verified: payload.generation.verifiedCount ?? generated.length,
          removed: 0,
          requested: safeCount,
        })
      } else if (objectiveForAudit.length > 0) {
        setStatus('Verifying answer keys against the course text…')
        const audit = await dataClient.mutations.verifyPracticeTest({
          context: selected.context,
          questionsJson: JSON.stringify(
            objectiveForAudit.map((q) => ({
              id: q.id,
              type: q.type,
              stem: q.stem,
              options: q.options,
              correctIndex: q.correctIndex,
            })),
          ),
        })
        if (audit.errors?.length) {
          throw new Error(
            `Answer-key verification failed: ${audit.errors.map((e) => e.message).join('; ')}. Try again.`,
          )
        }
        const auditPayload =
          typeof audit.data === 'string'
            ? (JSON.parse(audit.data) as { results?: AuditResult[] })
            : ((audit.data ?? {}) as { results?: AuditResult[] })
        const verifiedIds = new Set(
          (auditPayload.results ?? []).filter((r) => r.verified).map((r) => r.id),
        )
        nextQuestions = generated.filter(
          (q) => !isObjectiveType(q.type) || verifiedIds.has(q.id),
        )
        const removed = generated.length - nextQuestions.length
        setKeyAudit({ verified: verifiedIds.size, removed, requested: safeCount })
        if (nextQuestions.length < Math.min(3, safeCount)) {
          throw new Error(
            `Only ${nextQuestions.length} question(s) passed independent answer-key verification. Try again or narrow the scope to one domain.`,
          )
        }
      }

      setVignette('')
      setScenarioPack([])
      setScenarioIndex(0)
      setScenarioVerified(false)
      setScenarioChapter(undefined)
      setVerificationNotes(undefined)
      setQuestions(nextQuestions)
      setAnswers({})
      setWrittenGrades([])
      setStartedAt(Date.now())
      if (examMode && committedMinutes > 0) {
        logTimer('info', 'PracticeTestPage.examTimer', 'started', {
          timerDurationSec: committedMinutes * 60,
        })
      }
      setSecondsLeft(
        examMode && committedMinutes > 0 ? committedMinutes * 60 : null,
      )
      trackEvent('practice_test_generated', {
        mode: examMode ? 'exam' : 'practice',
        questionCount: nextQuestions.length,
        examMode,
        courseFormat: true,
      })
      setPhase('taking')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Generation failed'
      if (!message.startsWith('Add study materials')) {
        reportError({
          message,
          stack: err instanceof Error ? err.stack : undefined,
          componentHint: 'practice.generate',
        })
      }
      setError(message)
    } finally {
      setStatus(null)
      setBusy(false)
    }
  }

  async function onSubmitTest(opts?: { forcePartial?: boolean }) {
    setError(null)

    const isScenarioPack =
      practiceMode === 'scenario' && scenarioPack.length > 0
    const onLastVignette =
      !isScenarioPack || scenarioIndex >= scenarioPack.length - 1

    if (isScenarioPack && !onLastVignette && !opts?.forcePartial) {
      setError('Finish all scenarios in the pack before submitting.')
      return
    }

    // Exam timer mid-pack: only score vignettes the student has reached.
    const questionsToScore =
      isScenarioPack && opts?.forcePartial && !onLastVignette
        ? questions.filter((q) => {
            const maxShown = scenarioIndex + 1
            for (let i = 1; i <= maxShown; i += 1) {
              if (q.id.startsWith(`v${i}_`)) return true
            }
            return false
          })
        : questions

    if (isScenarioPack && !opts?.forcePartial) {
      const unanswered = questionsToScore.some((q) => {
        const raw = (answers[q.id] ?? '').trim()
        if (q.type === 'multi_select') {
          return parseMultiSelectAnswer(raw).length === 0
        }
        return !raw
      })
      if (unanswered) {
        setError('Answer each step before submitting.')
        return
      }
    }

    setBusy(true)
    try {
      const written = questionsToScore.filter((q) => q.type === 'written')
      setStatus(
        written.length > 0
          ? 'Grading your written answers against the course text…'
          : 'Scoring your answers…',
      )
      const grades = await gradeWritten(written, contextUsed)
      let scoredQuestions = questionsToScore
      let correct = 0
      let objectiveCount = 0
      let overall = 0
      let writtenAvg: number | null = null
      let alreadySaved = false
      if (questionSource === 'bank') {
        if (!drawToken) {
          throw new Error('This practice set expired. Start again.')
        }
        const graded = await attachBankKeys(
          questionsToScore,
          answers,
          drawToken,
          scope,
          track,
        )
        scoredQuestions = graded.questions
        setQuestions(scoredQuestions)
        correct = graded.mcCorrect
        objectiveCount = graded.mcTotal
        overall = graded.scorePercent
        alreadySaved = graded.saved
      } else {
        const score = scoreAttempt(scoredQuestions, answers, grades)
        correct = score.objectiveCorrect
        objectiveCount = score.objectiveTotal
        overall = score.overall
        writtenAvg = score.writtenAvg
      }

      const mode: 'practice' | 'exam' | 'scenario' =
        practiceMode === 'scenario'
          ? 'scenario'
          : examMode
            ? 'exam'
            : 'practice'

      const vignettesScored =
        mode === 'scenario' && scenarioPack.length > 0
          ? scenarioPack
              .slice(
                0,
                opts?.forcePartial && !onLastVignette
                  ? scenarioIndex + 1
                  : scenarioPack.length,
              )
              .map((s) => s.vignette)
          : undefined

      await finishAttempt({
        questions: scoredQuestions,
        grades,
        correct,
        objectiveCount,
        overall,
        writtenAvg,
        writtenCount: written.length,
        mode,
        vignetteText:
          vignettesScored?.[0] || vignette || undefined,
        verified: mode === 'scenario' ? scenarioVerified : undefined,
        chapter: mode === 'scenario' ? scenarioChapter : undefined,
        vignettes: vignettesScored,
        verificationNotes:
          mode === 'scenario' ? verificationNotes : undefined,
        alreadySaved,
      })
      if (mode === 'scenario') {
        trackEvent('scenario_completed', {
          questionCount: questionsToScore.length,
          packSize: vignettesScored?.length || scenarioPack.length || 1,
          verified: scenarioVerified,
          partial: Boolean(opts?.forcePartial && !onLastVignette),
          scorePercent: Math.round(overall * 10) / 10,
        })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Submit failed'
      reportError({
        message,
        stack: err instanceof Error ? err.stack : undefined,
        componentHint: 'practice.submit',
      })
      setError(message)
    } finally {
      setStatus(null)
      setBusy(false)
    }
  }

  submitRef.current = onSubmitTest

  function setAnswer(id: string, value: string) {
    setAnswers((prev) => ({ ...prev, [id]: value }))
  }

  function formatTimer(total: number) {
    const m = Math.floor(total / 60)
    const s = total % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  const sourceWeakness =
    searchParams.get('source') === 'weakness' && preserveLinkedScope
  const bankFullExam = practiceLength === 'full'

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Practice Test</h1>
        <p className="text-muted-foreground text-sm">
          {sourceWeakness
            ? 'Linked from your weak topics. The drill below is still a random sample of valid questions. It is not filtered to one domain yet.'
            : 'Start a drill or a full exam from the verified bank.'}
        </p>
      </div>

      {phase === 'setup' ? (
        <p className="text-muted-foreground text-sm">{VERIFIED_BANK_NOTICE}</p>
      ) : null}

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : status ? (
        <Alert role="status" aria-live="polite">
          <AlertTitle className="flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {status}
          </AlertTitle>
          <AlertDescription>
            This can take up to about 30 seconds.
          </AlertDescription>
        </Alert>
      ) : null}

      {phase === 'setup' ? (
        <>
        <Card>
          <CardHeader>
            <CardTitle>Start practice</CardTitle>
            <CardDescription>
              Scored practice uses the verified bank only. A full exam hides
              feedback until you submit.
            </CardDescription>
          </CardHeader>
          <form
            onSubmit={(event) => {
              void onGenerate(event, 'bank')
            }}
          >
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="track">Cert track</Label>
                <select
                  id="track"
                  className="border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm outline-none focus-visible:ring-2"
                  value={track}
                  onChange={(e) => {
                    const next = e.target.value as CertTrackId
                    const domain = domainsForTrack(next)[0]
                    setTrack(next)
                    setDomainNumber(domain.number)
                    if (preserveLinkedScope) return
                    if (bankFullExam) {
                      const code =
                        CERT_TRACKS.find((item) => item.id === next)?.code ??
                        'CLF-C02'
                      setScope(`${code} full practice exam`)
                    } else {
                      setScope(scopeFromDomain(domain))
                    }
                  }}
                >
                  {CERT_TRACKS.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code} {item.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                  <Label htmlFor="practice-length">Practice length</Label>
                  <select
                    id="practice-length"
                    className="border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm outline-none focus-visible:ring-2"
                    value={practiceLength}
                    onChange={(e) => {
                      const next = e.target.value as 'drill' | 'full'
                      setPracticeLength(next)
                      if (next === 'full') {
                        setPreserveLinkedScope(false)
                        const code =
                          CERT_TRACKS.find((item) => item.id === track)?.code ??
                          'CLF-C02'
                        setScope(`${code} full practice exam`)
                        setQuestionCount(FULL_EXAM_QUESTIONS)
                        setExamMode(true)
                        setTimeLimitMinutes(90)
                      } else {
                        setQuestionCount((count) => clampInt(count, 3, 15, 5))
                        setTimeLimitMinutes(0)
                        if (!preserveLinkedScope) {
                          const domain = findDomain(track, domainNumber)
                          if (domain) setScope(scopeFromDomain(domain))
                        }
                      }
                    }}
                  >
                    <option value="drill">Short drill, up to 15 questions</option>
                    <option value="full">
                      Full exam, 65 questions, 90 minutes
                    </option>
                  </select>
                  {practiceLength === 'full' ? (
                    <p className="text-muted-foreground text-xs">
                      Raw practice percent only. This is not an official AWS
                      scaled score.{' '}
                      <a
                        href="#official-exam-breakdown"
                        className="text-foreground underline underline-offset-2"
                      >
                        See how the official exam is weighted and scored
                      </a>
                      .
                    </p>
                  ) : null}
                </div>

              {!showMoreOptions && scope.trim() ? (
                <p className="text-muted-foreground text-sm">
                  <span className="text-foreground font-medium">Scope: </span>
                  {scope.length > 120 ? `${scope.slice(0, 118)}…` : scope}
                </p>
              ) : null}

              <div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2"
                  aria-expanded={showMoreOptions}
                  onClick={() => setShowMoreOptions((open) => !open)}
                >
                  {showMoreOptions ? 'Hide options' : 'More options'}
                </Button>
              </div>

              {showMoreOptions ? (
                <div className="border-border space-y-4 rounded-md border p-3">
                  {bankFullExam ? null : (
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="domain">Domain</Label>
                      <select
                        id="domain"
                        className="border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm outline-none focus-visible:ring-2"
                        value={domainNumber}
                        onChange={(e) => {
                          const number = Number(e.target.value)
                          const domain = findDomain(track, number)
                          if (!domain) return
                          setPreserveLinkedScope(false)
                          setDomainNumber(domain.number)
                          setScope(scopeFromDomain(domain))
                        }}
                      >
                        {domainsForTrack(track).map((domain) => (
                          <option key={domain.number} value={domain.number}>
                            {domain.number}. {domain.title} ({domain.weight}%)
                          </option>
                        ))}
                      </select>
                      <p className="text-muted-foreground text-xs">
                        Labels the attempt. The draw is still a random sample of
                        valid questions. It is not filtered to this domain yet.
                      </p>
                    </div>
                  )}

                  <div className="flex flex-col gap-2">
                    <Label htmlFor="scope">Scope / topics</Label>
                    <textarea
                      id="scope"
                      required
                      rows={3}
                      className="border-input bg-background focus-visible:ring-ring min-h-20 w-full rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2"
                      value={scope}
                      onChange={(e) => {
                        const next = e.target.value
                        setPreserveLinkedScope(false)
                        setScope(next)
                        const match = domainFromScope(next)
                        if (match) {
                          setTrack(match.track)
                          setDomainNumber(match.number)
                        }
                      }}
                    />
                  </div>

                  {!bankFullExam ? (
                    <div className="flex flex-col gap-2 sm:max-w-xs">
                      <Label htmlFor="count">Number of questions</Label>
                      <Input
                        id="count"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        min={3}
                        max={15}
                        value={
                          questionCountEditing
                            ? questionCountDraft
                            : String(questionCount)
                        }
                        onFocus={() => {
                          setQuestionCountDraft(String(questionCount))
                          setQuestionCountEditing(true)
                        }}
                        onChange={(e) => {
                          setQuestionCountEditing(true)
                          setQuestionCountDraft(sanitizeDigitDraft(e.target.value))
                        }}
                        onBlur={() => {
                          const next = commitIntDraft(
                            questionCountDraft,
                            3,
                            15,
                            questionCount,
                          )
                          setQuestionCount(next)
                          setQuestionCountDraft(String(next))
                          setQuestionCountEditing(false)
                        }}
                      />
                    </div>
                  ) : null}

                  <label className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={bankFullExam || examMode}
                      disabled={bankFullExam}
                      onChange={(e) => setExamMode(e.target.checked)}
                    />
                    Exam mode (hide feedback until submit)
                  </label>
                  <div className="flex flex-col gap-2 sm:max-w-xs">
                    <Label htmlFor="timer">Time limit (minutes, 0 = none)</Label>
                    <Input
                      id="timer"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      min={0}
                      max={180}
                      disabled={bankFullExam || !examMode}
                      value={
                        bankFullExam
                          ? '90'
                          : timeLimitEditing
                            ? timeLimitDraft
                            : String(timeLimitMinutes)
                      }
                      onFocus={() => {
                        setTimeLimitDraft(String(timeLimitMinutes))
                        setTimeLimitEditing(true)
                      }}
                      onChange={(e) => {
                        setTimeLimitEditing(true)
                        setTimeLimitDraft(sanitizeDigitDraft(e.target.value))
                      }}
                      onBlur={() => {
                        const next = commitIntDraft(
                          timeLimitDraft,
                          0,
                          180,
                          timeLimitMinutes,
                        )
                        logTimer('info', 'PracticeTestPage.timeLimit', 'committed', {
                          draft: timeLimitDraft,
                          timerDurationSec: next * 60,
                        })
                        setTimeLimitMinutes(next)
                        setTimeLimitDraft(String(next))
                        setTimeLimitEditing(false)
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </CardContent>
            <CardFooter>
              <Button type="submit" disabled={busy}>
                {busy && questionSource !== 'generate'
                  ? 'Loading…'
                  : practiceLength === 'full'
                    ? 'Start 65-question exam'
                    : 'Start bank practice'}
              </Button>
            </CardFooter>
          </form>
        </Card>

        <ExamBreakdown track={track} />

        <Card>
          <CardHeader>
            <CardTitle>AI practice</CardTitle>
            <CardDescription>{AI_PRACTICE_NOTICE}</CardDescription>
          </CardHeader>
          {showAiPractice ? (
            <form
              onSubmit={(event) => {
                void onGenerate(event, 'generate')
              }}
            >
              <CardContent className="flex flex-col gap-4">
                <p className="text-muted-foreground text-sm">
                  {contextLoading
                    ? 'Loading materials…'
                    : readyCount === 0
                      ? 'Add files on Materials before generating. This does not draw the verified bank.'
                      : `${readyCount} material(s) ready. Generated questions are not scored for readiness.`}
                </p>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="ai-scope">Scope / topics</Label>
                  <textarea
                    id="ai-scope"
                    required
                    rows={3}
                    className="border-input bg-background focus-visible:ring-ring min-h-20 w-full rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2"
                    value={scope}
                    onChange={(e) => {
                      setPreserveLinkedScope(false)
                      setScope(e.target.value)
                    }}
                  />
                </div>
                {profile?.selfWeakTopics?.trim() ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-fit"
                    onClick={() => setScope(profile.selfWeakTopics!.trim())}
                  >
                    Use my focus areas
                  </Button>
                ) : null}
                <div className="flex flex-col gap-2 sm:max-w-xs">
                  <Label htmlFor="ai-count">Number of questions</Label>
                  <Input
                    id="ai-count"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    min={3}
                    max={15}
                    value={
                      questionCountEditing
                        ? questionCountDraft
                        : String(questionCount)
                    }
                    onFocus={() => {
                      setQuestionCountDraft(String(questionCount))
                      setQuestionCountEditing(true)
                    }}
                    onChange={(e) => {
                      setQuestionCountEditing(true)
                      setQuestionCountDraft(sanitizeDigitDraft(e.target.value))
                    }}
                    onBlur={() => {
                      const next = commitIntDraft(
                        questionCountDraft,
                        3,
                        15,
                        questionCount,
                      )
                      setQuestionCount(next)
                      setQuestionCountDraft(String(next))
                      setQuestionCountEditing(false)
                    }}
                  />
                </div>
              </CardContent>
              <CardFooter className="flex flex-wrap gap-2">
                <Button type="submit" variant="secondary" disabled={busy || contextLoading}>
                  {contextLoading ? 'Loading context…' : busy ? 'Writing…' : 'Generate AI practice'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setShowAiPractice(false)
                    setQuestionSource('bank')
                  }}
                >
                  Hide
                </Button>
              </CardFooter>
            </form>
          ) : (
            <CardFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShowAiPractice(true)
                  const next = questionCountEditing
                    ? commitIntDraft(questionCountDraft, 3, 15, questionCount)
                    : clampInt(questionCount, 3, 15, 5)
                  setQuestionCount(next)
                  setQuestionCountDraft(String(next))
                  setQuestionCountEditing(false)
                  if (practiceLength === 'full' && !preserveLinkedScope) {
                    const domain = findDomain(track, domainNumber)
                    if (domain) setScope(scopeFromDomain(domain))
                  }
                }}
              >
                AI practice (not from the verified bank)
              </Button>
            </CardFooter>
          )}
        </Card>
        </>
      ) : null}

      {phase === 'taking' ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void onSubmitTest()
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            {questionSource === 'bank' ? (
              <Badge variant="secondary">Verified bank</Badge>
            ) : usedSample ? (
              <Badge variant="outline">Using sample context</Badge>
            ) : (
              <Badge variant="outline">AI practice</Badge>
            )}
            {keyAudit ? (
              <Badge
                variant="secondary"
                title="Every answer key was matched to course text and independently re-answered from it. Questions that failed were removed."
              >
                Answer keys verified
                {keyAudit.requested && questions.length < keyAudit.requested
                  ? ` · ${questions.length} of ${keyAudit.requested} questions passed`
                  : ''}
              </Badge>
            ) : null}
            {retrievalNote && questionSource !== 'bank' ? (
              <Badge variant="outline" title={retrievalNote}>
                Keyword fallback
              </Badge>
            ) : null}
            {examMode ? <Badge>Exam mode</Badge> : null}
            {practiceMode === 'scenario' ? (
              <Badge variant="outline">Scenario</Badge>
            ) : null}
            {practiceMode === 'scenario' && scenarioVerified ? (
              <Badge variant="secondary">Checked against course material</Badge>
            ) : null}
            {practiceMode === 'scenario' && scenarioPack.length > 1 ? (
              <Badge variant="outline">
                Scenario {scenarioIndex + 1} of {scenarioPack.length}
              </Badge>
            ) : null}
            {secondsLeft != null ? (
              <Badge variant={secondsLeft <= 60 ? 'destructive' : 'secondary'}>
                Time left {formatTimer(secondsLeft)}
              </Badge>
            ) : null}
          </div>
          <p className="text-muted-foreground text-sm">
            {questionSource === 'bank' ? VERIFIED_BANK_NOTICE : AI_PRACTICE_NOTICE}
          </p>
          {questionSource === 'bank' && retrievalNote ? (
            <p className="text-muted-foreground text-xs" role="status">
              {retrievalNote}
            </p>
          ) : null}

          {vignette ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Exam scenario</CardTitle>
                {scenarioVerified ? (
                  <CardDescription>
                    Automated grounding check passed
                    {scenarioChapter ? ` · Chapter ${scenarioChapter}` : ''}
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm">{vignette}</p>
              </CardContent>
            </Card>
          ) : null}

          {examMode ? (
            <Alert>
              <AlertTitle>Exam in progress</AlertTitle>
              <AlertDescription>
                Correctness and explanations stay hidden until you submit.
              </AlertDescription>
            </Alert>
          ) : null}

          {(practiceMode === 'scenario'
            ? currentScenarioQuestions
            : questions
          ).map((q, index) => {
            const packIndex = questions.findIndex((row) => row.id === q.id)
            return (
            <Card key={q.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <PermanentQuestionBadge label={q.permanentLabel} />
                </div>
                <CardTitle className="text-base">
                  {examReviewHeading({
                    examNumber:
                      q.examNumber ?? (packIndex >= 0 ? packIndex + 1 : index + 1),
                    index: packIndex >= 0 ? packIndex : index,
                    total: questions.length,
                    permanentLabel: q.permanentLabel,
                  })}
                </CardTitle>
                <p className="text-sm">{q.stem}</p>
                <CardDescription className="capitalize">
                  {q.type.replace('_', ' ')}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {q.type === 'written' ? (
                  <textarea
                    required
                    rows={4}
                    className="border-input bg-background focus-visible:ring-ring w-full rounded-md border px-3 py-2 text-sm outline-none focus-visible:ring-2"
                    value={answers[q.id] ?? ''}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                  />
                ) : q.type === 'multi_select' ? (
                  (q.options ?? []).map((option) => {
                    const selected = parseMultiSelectAnswer(answers[q.id] ?? '')
                    return (
                      <label
                        key={option}
                        className="border-border hover:bg-muted/40 flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          value={option}
                          checked={selected.includes(option)}
                          onChange={(event) => {
                            const next = event.target.checked
                              ? [...selected, option]
                              : selected.filter((item) => item !== option)
                            setAnswer(q.id, JSON.stringify(next))
                          }}
                        />
                        {option}
                      </label>
                    )
                  })
                ) : (
                  (q.options ?? []).map((option) => (
                    <label
                      key={option}
                      className="border-border hover:bg-muted/40 flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <input
                        type="radio"
                        name={q.id}
                        required
                        value={option}
                        checked={(answers[q.id] ?? '') === option}
                        onChange={() => setAnswer(q.id, option)}
                      />
                      {option}
                    </label>
                  ))
                )}
              </CardContent>
            </Card>
            )
          })}
          <div className="flex flex-wrap gap-2">
            {practiceMode === 'scenario' &&
            scenarioIndex < scenarioPack.length - 1 ? (
              <Button
                type="button"
                disabled={busy}
                onClick={() => {
                  const unanswered = currentScenarioQuestions.some(
                    (q) => !(answers[q.id] ?? '').trim(),
                  )
                  if (unanswered) {
                    setError('Answer each step before the next scenario.')
                    return
                  }
                  setError(null)
                  const next = scenarioIndex + 1
                  setScenarioIndex(next)
                  setVignette(scenarioPack[next]?.vignette ?? '')
                  setVerificationNotes(
                    scenarioPack[next]?.verificationNotes ?? verificationNotes,
                  )
                }}
              >
                Next scenario
              </Button>
            ) : (
              <Button type="submit" disabled={busy}>
                {busy ? 'Scoring…' : 'Submit answers'}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPhase('setup')
                setQuestions([])
                setAnswers({})
                setWrittenGrades([])
                setVignette('')
                setScenarioPack([])
                setScenarioIndex(0)
                setScenarioVerified(false)
                setScenarioChapter(undefined)
                setVerificationNotes(undefined)
                setSecondsLeft(null)
                setStartedAt(null)
                setError(null)
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {phase === 'results' ? (
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Results</CardTitle>
              <CardDescription>
                Overall score {scorePercent}% · Objective {mcCorrect}/{mcTotal}
                {writtenGrades.length
                  ? ` · Written avg ${Math.round(
                      writtenGrades.reduce((s, g) => s + g.score, 0) /
                        writtenGrades.length,
                    )}%`
                  : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="text-muted-foreground text-sm">
              <p>
                {questionSource === 'bank'
                  ? VERIFIED_BANK_NOTICE
                  : AI_PRACTICE_NOTICE}
              </p>
              <p className="mt-2">Attempt saved to your history.</p>
              {practiceLength === 'full' ? (
                <div className="mt-2 space-y-2">
                  <p>
                    This percent is a practice estimate. It is not an official
                    AWS score, and it does not mean you will pass the
                    certification exam.
                  </p>
                  <DomainFeedback
                    weakDomains={weakDomains(
                      questions.flatMap((question) =>
                        typeof question.serverCorrect === 'boolean'
                          ? [
                              {
                                domainNumber: explicitDomain(question, track),
                                correct: question.serverCorrect,
                              },
                            ]
                          : [],
                      ),
                      track,
                    )}
                    taggedQuestionCount={
                      questions.filter(
                        (question) =>
                          typeof question.serverCorrect === 'boolean' &&
                          explicitDomain(question, track) != null,
                      ).length
                    }
                  />
                </div>
              ) : null}
            </CardContent>
            <CardFooter>
              <Button
                type="button"
                onClick={() => {
                  setPhase('setup')
                  setSecondsLeft(null)
                  setStartedAt(null)
                  setShowIncorrectOnly(false)
                }}
              >
                New practice test
              </Button>
            </CardFooter>
          </Card>

          {scenarioVerified ? (
            <Badge variant="secondary" className="w-fit">
              Checked against course material
              {scenarioChapter ? ` · Chapter ${scenarioChapter}` : ''}
            </Badge>
          ) : null}

          {(scenarioPack.length > 0
            ? scenarioPack.map((s) => s.vignette)
            : vignette
              ? [vignette]
              : []
          ).map((text, i) => (
            <Card key={`vignette-${i}`}>
              <CardHeader>
                <CardTitle className="text-base">
                  {scenarioPack.length > 1
                    ? `Scenario ${i + 1}`
                    : 'Scenario'}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm">{text}</p>
              </CardContent>
            </Card>
          ))}

          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={showIncorrectOnly}
              onChange={(event) => setShowIncorrectOnly(event.target.checked)}
            />
            Show incorrect only
          </label>

          {questions.map((q, index) => {
            const grade = writtenGrades.find((g) => g.id === q.id)
            const givenRaw = (answers[q.id] ?? '').trim()
            const given =
              q.type === 'multi_select'
                ? formatSelectedOptions(q.options ?? [], givenRaw)
                : givenRaw
            const expected = correctOptionText(q)
            const isObjective = isObjectiveType(q.type)
            const objectiveOk = isObjective
              ? typeof q.serverCorrect === 'boolean'
                ? q.serverCorrect
                : isObjectiveCorrect(givenRaw, q) === true
              : false
            if (showIncorrectOnly && isObjective && objectiveOk) return null
            return (
              <Card key={q.id}>
                <CardHeader>
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <PermanentQuestionBadge label={q.permanentLabel} />
                  </div>
                  <CardTitle className="text-base">
                    {examReviewHeading({
                      examNumber: q.examNumber ?? index + 1,
                      index,
                      total: questions.length,
                      permanentLabel: q.permanentLabel,
                    })}
                  </CardTitle>
                  <p className="text-sm">{q.stem}</p>
                  <CardDescription>
                    Your answer: {given || '—'}
                    {isObjective ? (
                      <>
                        {' '}
                        · Correct: {expected || '—'}{' '}
                        <Badge variant={objectiveOk ? 'secondary' : 'destructive'}>
                          {objectiveOk ? 'Correct' : 'Incorrect'}
                        </Badge>
                      </>
                    ) : null}
                  </CardDescription>
                </CardHeader>
                <CardContent className="text-sm">
                  {q.options?.length ? (
                    <ul className="text-muted-foreground mb-2 list-disc space-y-1 pl-5">
                      {q.options.map((option) => (
                        <li key={option}>{option}</li>
                      ))}
                    </ul>
                  ) : null}
                  {grade ? (
                    <div className="space-y-1">
                      <p>
                        Written score {grade.score}/100 — {grade.feedback}
                      </p>
                      {grade.pointsMet?.length ? (
                        <p className="text-muted-foreground text-xs">
                          Met: {grade.pointsMet.join('; ')}
                        </p>
                      ) : null}
                      {grade.pointsPartial?.length ? (
                        <p className="text-muted-foreground text-xs">
                          Partial: {grade.pointsPartial.join('; ')}
                        </p>
                      ) : null}
                      {grade.pointsMissed?.length ? (
                        <p className="text-muted-foreground text-xs">
                          Missed: {grade.pointsMissed.join('; ')}
                        </p>
                      ) : null}
                      {grade.criticalError ? (
                        <p className="text-destructive text-xs">
                          Capped at 50: answer contained a critical error.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {q.explanation ? (
                    <p className="text-muted-foreground mt-2">{q.explanation}</p>
                  ) : null}
                  {q.evidenceQuote ? (
                    <p className="text-muted-foreground mt-2 border-l-2 pl-2 text-xs italic">
                      Course text: “{q.evidenceQuote}”
                    </p>
                  ) : null}
                  {questionSource === 'bank' ? (
                    <div className="mt-2">
                      <ReportQuestionButton
                        itemId={q.id}
                        permanentLabel={q.permanentLabel}
                        drawToken={drawToken}
                      />
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
