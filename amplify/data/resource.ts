import { type ClientSchema, a, defineData } from '@aws-amplify/backend'
import { bankReview } from '../functions/bank-review/resource'
import { cohortProgress } from '../functions/cohort-progress/resource'
import { jeopardy } from '../functions/jeopardy/resource'
import { weeklyQuiz } from '../functions/weekly-quiz/resource'
import { xaiStudy } from '../functions/xai-study/resource'

const schema = a.schema({
  Material: a
    .model({
      filename: a.string().required(),
      contentType: a.string().required(),
      sizeBytes: a.integer().required(),
      s3Key: a.string().required(),
      extractedText: a.string(),
      extractStatus: a.enum(['pending', 'ready', 'failed']),
      extractError: a.string(),
      uploadedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  Attempt: a
    .model({
      scope: a.string().required(),
      questionCount: a.integer().required(),
      scorePercent: a.float().required(),
      mcCorrect: a.integer().required(),
      mcTotal: a.integer().required(),
      writtenAvgScore: a.float(),
      writtenTotal: a.integer().required(),
      usedSampleContext: a.boolean().required(),
      payloadJson: a.string().required(),
      /** JSON array of topic/chapter tags for weakness analytics */
      topicsJson: a.string(),
      completedAt: a.datetime().required(),
      /** official-bank or generated. Cohort reports still scan payloadJson until the GSI can be added in place. */
      source: a.string(),
    })
    .authorization((allow) => [allow.owner()]),

  TutorThread: a
    .model({
      title: a.string().required(),
      messagesJson: a.string().required(),
      usedSampleContext: a.boolean().required(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  Flashcard: a
    .model({
      front: a.string().required(),
      back: a.string().required(),
      topic: a.string().required(),
      sourceType: a.enum(['material', 'attempt', 'manual', 'bank']),
      sourceId: a.string(),
      ease: a.float().required(),
      intervalDays: a.float().required(),
      repetitions: a.integer().required(),
      dueAt: a.datetime().required(),
      createdAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  /** RAG chunk + embedding vector (owner-isolated). Full chapter text stays in S3. */
  CourseChunk: a
    .model({
      chapter: a.string().required(),
      source: a.string().required(),
      tier: a.string(),
      text: a.string().required(),
      embeddingJson: a.string().required(),
      charStart: a.integer(),
      charEnd: a.integer(),
      chunkKey: a.string().required(),
    })
    .authorization((allow) => [allow.owner()]),

  /**
   * Shared class library. Any signed-in student can read.
   * Publish is Instructors and TAs only (bank-reviewers). Attempts,
   * tutor threads, and flashcards stay owner-private.
   */
  ClassMaterial: a
    .model({
      filename: a.string().required(),
      contentType: a.string().required(),
      sizeBytes: a.integer().required(),
      s3Key: a.string().required(),
      extractedText: a.string(),
      extractStatus: a.enum(['pending', 'ready', 'failed']),
      extractError: a.string(),
      uploadedAt: a.datetime().required(),
    })
    .authorization((allow) => [
      allow.group('bank-reviewers'),
      allow.authenticated().to(['read']),
    ]),

  /** Shared class RAG chunks (authenticated read; bank-reviewers write). */
  ClassChunk: a
    .model({
      chapter: a.string().required(),
      source: a.string().required(),
      tier: a.string(),
      text: a.string().required(),
      embeddingJson: a.string().required(),
      charStart: a.integer(),
      charEnd: a.integer(),
      chunkKey: a.string().required(),
    })
    .authorization((allow) => [
      allow.group('bank-reviewers'),
      allow.authenticated().to(['read']),
    ]),

  /** Client-captured runtime errors (owner-isolated; no secrets). */
  ErrorLog: a
    .model({
      message: a.string().required(),
      stack: a.string(),
      route: a.string(),
      componentHint: a.string(),
      userAgent: a.string(),
      createdAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  /** Lightweight feature-usage analytics (owner-isolated). */
  UsageEvent: a
    .model({
      eventName: a.string().required(),
      metadataJson: a.string(),
      route: a.string(),
      createdAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  /** User feature ideas (owner-isolated list). */
  FeatureRequest: a
    .model({
      title: a.string().required(),
      description: a.string().required(),
      status: a.enum(['open', 'done']),
      createdAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  /**
   * Owner-private study identity + preferences (not shared with classmates).
   * One logical row per owner; client upserts via list-then-update/create.
   */
  StudentProfile: a
    .model({
      preferredName: a.string().required(),
      /** Student-entered first name. Used only when school sign-in sends no given_name. */
      givenName: a.string(),
      textScale: a.enum(['normal', 'large', 'xl']),
      defaultQuestionCount: a.integer(),
      tutorGreetByName: a.boolean(),
      tutorAskAboutTests: a.boolean(),
      /** 1 = struggling … 5 = confident */
      courseConfidence: a.integer(),
      selfWeakTopics: a.string(),
      notesForTutor: a.string(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  /**
   * Shared CLF/AIF bank. Reviewers in the Cognito group bank-reviewers
   * read items, update status, and correct the answer key. Students do
   * not get model access; the drawValidBankQuestions query returns
   * status=valid items without the key.
   */
  BankItem: a
    .model({
      cert: a.string().required(),
      sourceFile: a.string().required(),
      questionNumber: a.integer().required(),
      /** Immutable cite number within cert (CLF-0001). Never reuse after retire. */
      permanentNumber: a.integer(),
      stem: a.string().required(),
      optionsJson: a.string().required(),
      correctIndexesJson: a.string().required(),
      multiSelect: a.boolean().required(),
      explanationsJson: a.string(),
      whyCorrect: a.string(),
      wrongOptionReasonsJson: a.string(),
      tagsJson: a.string(),
      domainNumber: a.integer(),
      status: a.enum(['pending_review', 'valid', 'needs_edit', 'retire']),
      sourceRepo: a.string(),
      sourceCommit: a.string(),
      notes: a.string(),
      reviewedBy: a.string(),
      /** Official docs URL from currency validation (also mirrored in notes). */
      sourceUrl: a.string(),
      /** Last Bedrock currency pass. Fresh for CURRENCY_TTL_MS (180 days). */
      currencyValidatedAt: a.datetime(),
      /** Model id used for the last currency pass. */
      currencyModel: a.string(),
      /** Set when a currency check disagrees. Students cannot draw the item until staff clear it. */
      currencyQuarantined: a.boolean(),
      currencyRejectReason: a.string(),
      studentReportCount: a.integer(),
      missCount: a.integer(),
      attemptCount: a.integer(),
      /** JSON map of option index to how often students picked that wrong choice. */
      wrongOptionCountsJson: a.string(),
    })
    .secondaryIndexes((index) => [
      index('cert').sortKeys(['status']).queryField('listBankItemsByCert'),
    ])
    .authorization((allow) => [allow.group('bank-reviewers')]),

  /**
   * Staff score summary. The group check is repeated in the Lambda.
   * Attempt stays owner-private so question text is not readable here.
   */
  cohortProgressReport: a
    .query()
    .returns(a.json())
    .authorization((allow) => [allow.group('cohort-reports')])
    .handler(a.handler.function(cohortProgress)),

  /**
   * Staff CloudWatch snapshot: alarm states and 8-hour service metrics.
   * No student identifiers. The group check is repeated in the Lambda.
   */
  cohortHealthReport: a
    .query()
    .returns(a.json())
    .authorization((allow) => [allow.group('cohort-reports')])
    .handler(a.handler.function(cohortProgress)),

  drawValidBankQuestions: a
    .query()
    .arguments({
      cert: a.string().required(),
      count: a.integer().required(),
      form: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(bankReview)),

  /**
   * Deterministic flashcard drafts from status=valid bank items only.
   * Returns front/back/topic/sourceId — not options, indexes, or raw keys.
   */
  drawFlashcardsFromBank: a
    .mutation()
    .arguments({
      cert: a.string().required(),
      count: a.integer(),
      /** Optional public exam-guide domain number (1–5). */
      domainNumber: a.integer(),
      topicHint: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(bankReview)),

  /**
   * Scores a bank attempt after submit. The draw query does not include
   * the key; this mutation returns correct option text and the explanation.
   */
  gradeBankAttempt: a
    .mutation()
    .arguments({
      answersJson: a.string().required(),
      drawToken: a.string().required(),
      scope: a.string(),
      questionsJson: a.string(),
      topicsJson: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(bankReview)),

  listBankReviewQueue: a
    .query()
    .arguments({
      cert: a.string().required(),
      status: a.string(),
      limit: a.integer(),
      flagged: a.boolean(),
      offset: a.integer(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(bankReview)),

  /**
   * Student flag from exam review. Increments a staff-only count.
   * Does not change status or show other students' reports.
   */
  reportBankItem: a
    .mutation()
    .arguments({
      itemId: a.string(),
      permanentLabel: a.string(),
      drawToken: a.string().required(),
      reason: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(bankReview)),

  setBankItemStatus: a
    .mutation()
    .arguments({
      id: a.string().required(),
      status: a.string().required(),
      notes: a.string(),
      /** JSON array of indexes into the choices. Omitted leaves the key unchanged. */
      correctIndexesJson: a.string(),
      /** JSON array of choice text. Same length as the stored choices. Omitted leaves the text unchanged. */
      optionsJson: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(bankReview)),

  /** Owner-private study check-ins (external exams, weekly feel, focus requests). */
  StudyCheckIn: a
    .model({
      kind: a.enum(['external_exam', 'weekly_feel', 'focus_request']),
      feeling: a.string().required(),
      relatedScope: a.string(),
      scoreOrOutcome: a.string(),
      createdAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.owner()]),

  generatePracticeTest: a
    .mutation()
    .arguments({
      scope: a.string().required(),
      questionCount: a.integer().required(),
      mcPercent: a.integer().required(),
      context: a.string().required(),
      courseFormat: a.boolean(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  gradeWrittenAnswers: a
    .mutation()
    .arguments({
      context: a.string().required(),
      itemsJson: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  tutorChat: a
    .mutation()
    .arguments({
      message: a.string().required(),
      context: a.string().required(),
      historyJson: a.string(),
      /** Compact owner-private personalization summary (no email/secrets). */
      studentContext: a.string(),
      /** JSON catalog of [src-N] sources for citation resolution. */
      sourcesJson: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  generateFlashcards: a
    .mutation()
    .arguments({
      context: a.string().required(),
      count: a.integer(),
      topicHint: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  /**
   * Exam scenario pack (situation plus ordered short-answer steps).
   * Mutation name stays generateClinicalScenario so existing clients keep working.
   * Server generate→verify→retry; only verified scenarios are returned (fail closed).
   */
  generateClinicalScenario: a
    .mutation()
    .arguments({
      scope: a.string().required(),
      context: a.string().required(),
      /** Pack size 1–5 (default 1). */
      count: a.integer(),
      /** Optional chapter label for prompting (e.g. "12"). */
      chapter: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  /**
   * Independent blind audit of objective answer keys. generatePracticeTest
   * also runs this audit before returning items, so a skipped client call
   * cannot serve an unaudited multiple-choice question.
   */
  verifyPracticeTest: a
    .mutation()
    .arguments({
      context: a.string().required(),
      questionsJson: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  /** Server-side semantic retrieval over the full (100%) course index in S3. */
  retrieveCourseContext: a
    .mutation()
    .arguments({
      query: a.string().required(),
      maxChars: a.integer(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  /** Returns a query embedding vector (Titan v2). */
  embedQuery: a
    .mutation()
    .arguments({
      query: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(xaiStudy)),

  JeopardyEvent: a.customType({
    sessionId: a.string().required(),
    stateVersion: a.integer().required(),
    phase: a.string().required(),
    eventType: a.string().required(),
  }),

  JeopardyTournament: a
    .model({
      title: a.string().required(),
      cert: a.string().required(),
      leadHostSub: a.string().required(),
      coHostSubsJson: a.string(),
      status: a.enum(['draft', 'heats', 'grading', 'finals', 'finished']),
      roomCount: a.integer().required(),
      advancePerRoom: a.integer().required(),
      deckMode: a.enum(['mirrored', 'distinct', 'shared']),
      finalsScoreMode: a.enum(['reset']),
      spectatorMode: a.enum(['live']),
      finalsSessionId: a.string(),
      finalistSubsJson: a.string(),
      championSubsJson: a.string(),
      deckSeed: a.string().required(),
      stateVersion: a.integer().required(),
      createdAt: a.datetime().required(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  JeopardyTournamentEntry: a
    .model({
      tournamentId: a.string().required(),
      studentSub: a.string().required(),
      displayName: a.string().required(),
      heatSessionId: a.string(),
      roomLabel: a.string(),
      heatScore: a.integer().required(),
      heatAnswered: a.integer().required(),
      heatCorrect: a.integer().required(),
      qualified: a.boolean(),
      finalsScore: a.integer(),
      seedRank: a.integer(),
    })
    .identifier(['tournamentId', 'studentSub'] as const)
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  JeopardySession: a
    .model({
      joinCode: a.string(),
      hostSub: a.string().required(),
      coHostSubsJson: a.string(),
      cert: a.string().required(),
      tournamentId: a.string(),
      roomRole: a.enum(['standalone', 'heat', 'finals']),
      roomLabel: a.string(),
      taSub: a.string(),
      deckSeed: a.string(),
      deckMode: a.enum(['mirrored', 'distinct', 'shared']),
      finalistSubsJson: a.string(),
      status: a.enum(['lobby', 'active', 'tiebreak', 'finished']),
      phase: a.enum(['lobby', 'setup', 'open', 'discuss', 'reveal', 'finished']),
      rosterLockedAt: a.datetime(),
      currentRound: a.integer(),
      usedBankItemIdsJson: a.string(),
      pendingDomainNumber: a.integer(),
      pendingTierIndex: a.integer(),
      pendingPointValue: a.integer(),
      tiebreakSubsJson: a.string(),
      tiebreakChoicePending: a.boolean(),
      winnerSubsJson: a.string(),
      stateVersion: a.integer().required(),
      rosterCount: a.integer(),
      pendingRoundSetupAt: a.datetime(),
      timerEnabled: a.boolean(),
      timerDurationSec: a.integer(),
      createdAt: a.datetime().required(),
      finishedAt: a.datetime(),
    })
    .secondaryIndexes((index) => [index('tournamentId')])
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  JeopardyJoinCode: a
    .model({
      joinCode: a.string().required(),
      sessionId: a.string().required(),
      createdAt: a.datetime().required(),
    })
    .identifier(['joinCode'] as const)
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  JeopardyParticipant: a
    .model({
      sessionId: a.string().required(),
      studentSub: a.string().required(),
      displayName: a.string().required(),
      hidden: a.boolean(),
      score: a.integer().required(),
      currentStreak: a.integer().required(),
      bestStreak: a.integer().required(),
      lastGradedRound: a.integer(),
      lastRoundDelta: a.integer(),
      joinedAt: a.datetime().required(),
      lastSeenAt: a.datetime(),
    })
    .identifier(['sessionId', 'studentSub'])
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  JeopardyRound: a
    .model({
      sessionId: a.string().required(),
      roundNumber: a.integer().required(),
      domainNumber: a.integer(),
      boardDomainNumber: a.integer(),
      tierIndex: a.integer(),
      pointValue: a.integer().required(),
      clueValue: a.integer(),
      isTiebreaker: a.boolean().required(),
      eligibleSubsJson: a.string(),
      bankItemId: a.string(),
      questionJson: a.string(),
      keyJson: a.string(),
      phase: a.enum(['open', 'discuss', 'reveal']),
      voteCountsJson: a.string(),
      voided: a.boolean(),
      openedAt: a.datetime(),
      lockedAt: a.datetime(),
      revealedAt: a.datetime(),
      roundEndsAt: a.datetime(),
      reviewFlagJson: a.string(),
    })
    .identifier(['sessionId', 'roundNumber'])
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  JeopardySubmission: a
    .model({
      sessionId: a.string().required(),
      roundStudent: a.string().required(),
      studentRound: a.string().required(),
      answerJson: a.string(),
      submittedAt: a.datetime(),
      correct: a.boolean(),
      pointsAwarded: a.integer(),
      credited: a.boolean(),
    })
    .identifier(['sessionId', 'roundStudent'])
    .secondaryIndexes((index) => [
      index('sessionId').sortKeys(['studentRound']),
    ])
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  createJeopardySession: a
    .mutation()
    .arguments({ cert: a.string().required() })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  joinJeopardySession: a
    .mutation()
    .arguments({
      joinCode: a.string().required(),
      displayName: a.string(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(jeopardy)),

  getJeopardyDomainBoard: a
    .query()
    .arguments({ sessionId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  setJeopardyRoundSetup: a
    .mutation()
    .arguments({
      sessionId: a.string().required(),
      domainNumber: a.integer().required(),
      tierIndex: a.integer(),
      pointValue: a.integer(),
      expectedStateVersion: a.integer().required(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  advanceJeopardySession: a
    .mutation()
    .arguments({
      sessionId: a.string().required(),
      action: a.string().required(),
      expectedStateVersion: a.integer().required(),
      domainNumber: a.integer(),
      tierIndex: a.integer(),
      pointValue: a.integer(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  submitJeopardyAnswer: a
    .mutation()
    .arguments({
      sessionId: a.string().required(),
      answerIndexesJson: a.string().required(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(jeopardy)),

  getJeopardyState: a
    .query()
    .arguments({ sessionId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(jeopardy)),

  getJeopardyMissedReview: a
    .query()
    .arguments({ sessionId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(jeopardy)),

  renameJeopardyParticipant: a
    .mutation()
    .arguments({
      sessionId: a.string().required(),
      studentSub: a.string().required(),
      displayName: a.string(),
      hidden: a.boolean(),
      expectedStateVersion: a.integer().required(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  configureJeopardyTimer: a
    .mutation()
    .arguments({
      sessionId: a.string().required(),
      timerEnabled: a.boolean(),
      timerDurationSec: a.integer(),
      expectedStateVersion: a.integer().required(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  flagJeopardyQuestion: a
    .mutation()
    .arguments({
      sessionId: a.string().required(),
      note: a.string(),
      expectedStateVersion: a.integer().required(),
    })
    .returns(a.ref('JeopardyEvent'))
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  createJeopardyTournament: a
    .mutation()
    .arguments({
      title: a.string().required(),
      cert: a.string().required(),
      advancePerRoom: a.integer(),
      deckMode: a.string(),
      roomCount: a.integer(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  createTournamentRoom: a
    .mutation()
    .arguments({
      tournamentId: a.string().required(),
      roomLabel: a.string().required(),
      taSub: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  claimTournamentRoom: a
    .mutation()
    .arguments({
      tournamentId: a.string().required(),
      sessionId: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  getJeopardyTournament: a
    .query()
    .arguments({ tournamentId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(jeopardy)),

  computeTournamentQualifiers: a
    .mutation()
    .arguments({ tournamentId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  closeTournamentHeats: a
    .mutation()
    .arguments({ tournamentId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  openTournamentFinals: a
    .mutation()
    .arguments({ tournamentId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(jeopardy)),

  onJeopardySessionEvent: a
    .subscription()
    .for([
      a.ref('createJeopardySession'),
      a.ref('joinJeopardySession'),
      a.ref('setJeopardyRoundSetup'),
      a.ref('advanceJeopardySession'),
      a.ref('submitJeopardyAnswer'),
      a.ref('renameJeopardyParticipant'),
      a.ref('configureJeopardyTimer'),
      a.ref('flagJeopardyQuestion'),
    ])
    .arguments({ sessionId: a.string().required() })
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.custom({ entry: './jeopardy-subscription.js' })),

  CohortMember: a
    .model({
      cohortId: a.string().required(),
      username: a.string().required(),
      studentSub: a.string(),
      status: a.enum(['active', 'withdrawn']),
      ttl: a.integer(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  CurriculumWeek: a
    .model({
      cohortId: a.string().required(),
      week: a.integer().required(),
      sourceCommit: a.string().required(),
      filesJson: a.string().required(),
      skippedJson: a.string().required(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  WeeklyQuizJob: a
    .model({
      cohortId: a.string().required(),
      week: a.integer().required(),
      status: a.enum(['queued', 'running', 'ready', 'failed']),
      daysJson: a.string().required(),
      tokenUse: a.integer().required(),
      error: a.string(),
      createdAt: a.datetime().required(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  WeeklyQuizQuestion: a
    .model({
      cohortId: a.string().required(),
      week: a.integer().required(),
      jobId: a.string().required(),
      prompt: a.string().required(),
      options: a.json().required(),
      correctOptionId: a.string().required(),
      explanations: a.json().required(),
      sourceFile: a.string().required(),
      sourceQuote: a.string(),
      sourceCommit: a.string().required(),
      day: a.string().required(),
      topic: a.string().required(),
      status: a.enum(['draft', 'approved', 'rejected', 'voided']),
      flags: a.string().array(),
      reviewerSub: a.string(),
      createdAt: a.datetime().required(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  WeeklyQuizRelease: a
    .model({
      cohortId: a.string().required(),
      week: a.integer().required(),
      status: a.enum(['open', 'closed']),
      frozenJson: a.string().required(),
      voidedIdsJson: a.string().required(),
      releasedAt: a.datetime().required(),
      closedAt: a.datetime(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  WeeklyQuizAttempt: a
    .model({
      cohortId: a.string().required(),
      releaseId: a.string().required(),
      week: a.integer().required(),
      studentSub: a.string().required(),
      orderJson: a.string().required(),
      answersJson: a.string().required(),
      correct: a.integer().required(),
      total: a.integer().required(),
      submitted: a.boolean().required(),
      submittedAt: a.datetime(),
      ttl: a.integer(),
      updatedAt: a.datetime().required(),
    })
    .authorization((allow) => [allow.group('bank-reviewers')])
    .disableOperations(['queries', 'mutations', 'subscriptions']),

  listWeeklyQuizWeeks: a
    .query()
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  weeklyQuizCurriculumFiles: a
    .query()
    .arguments({ week: a.integer().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  weeklyQuizWeekStatus: a
    .query()
    .arguments({ week: a.integer().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  startWeeklyQuizGeneration: a
    .mutation()
    .arguments({ week: a.integer().required(), retryDay: a.string() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  weeklyQuizGenerationStatus: a
    .query()
    .arguments({ jobId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  listWeeklyQuizQuestions: a
    .query()
    .arguments({ week: a.integer().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  reviewWeeklyQuizQuestion: a
    .mutation()
    .arguments({
      questionId: a.string().required(),
      action: a.string().required(),
      editsJson: a.string(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  regenerateWeeklyQuizQuestion: a
    .mutation()
    .arguments({ questionId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  releaseWeeklyQuiz: a
    .mutation()
    .arguments({ week: a.integer().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  closeWeeklyQuiz: a
    .mutation()
    .arguments({ releaseId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  reopenWeeklyQuiz: a
    .mutation()
    .arguments({ releaseId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  voidWeeklyQuizQuestion: a
    .mutation()
    .arguments({
      releaseId: a.string().required(),
      questionId: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.group('bank-reviewers')])
    .handler(a.handler.function(weeklyQuiz)),

  weeklyQuizStaffDashboard: a
    .query()
    .arguments({ week: a.integer() })
    .returns(a.json())
    .authorization((allow) => [allow.group('cohort-reports')])
    .handler(a.handler.function(weeklyQuiz)),

  exportWeeklyQuizCsv: a
    .query()
    .arguments({ week: a.integer() })
    .returns(a.json())
    .authorization((allow) => [allow.group('cohort-reports')])
    .handler(a.handler.function(weeklyQuiz)),

  weeklyQuizHome: a
    .query()
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(weeklyQuiz)),

  startWeeklyQuizAttempt: a
    .mutation()
    .arguments({ releaseId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(weeklyQuiz)),

  saveWeeklyQuizAnswer: a
    .mutation()
    .arguments({
      releaseId: a.string().required(),
      questionId: a.string().required(),
      optionId: a.string().required(),
    })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(weeklyQuiz)),

  submitWeeklyQuizAttempt: a
    .mutation()
    .arguments({ releaseId: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(weeklyQuiz)),

  weeklyQuizHistory: a
    .query()
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(weeklyQuiz)),
})

export type Schema = ClientSchema<typeof schema>

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
  logging: {
    fieldLogLevel: 'error',
    excludeVerboseContent: true,
    retention: '1 month',
  },
})
