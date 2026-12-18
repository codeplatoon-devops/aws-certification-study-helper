import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ChatUIComponent,
  MessageDirective,
  MessagesDirective,
  type MessageModel,
  type MessageSendEventArgs,
  type MessageToolbarSettingsModel,
  type UserModel,
} from '@syncfusion/ej2-react-interactive-chat'
import { useStudentProfile } from '@/auth/student-profile-context'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { dataClient } from '@/lib/amplifyData'
import { listAttempts } from '@/lib/attempts'
import { buildTopicBreakdown, weakTopicsScope } from '@/lib/topics'
import { isOfficialBankAttempt } from '../../shared/readiness.ts'
import { SUMMARY_ATTEMPT_LIMIT } from '@/lib/personalization'
import { listStudyMaterials } from '@/lib/listAll'
import { reportCaught } from '@/lib/errorLog'
import { track } from '@/lib/telemetry'
import {
  consumeTutorExplainSeed,
  formatExplainPrompt,
  handoffTopicFromExplainSeed,
} from '@/lib/tutorSeed'
import {
  resolveCitations,
  sourcesCatalogJson,
  type TutorCitation,
} from '@/lib/tutorSources'
import { runTutorTools } from '@/lib/tutorTools'
import {
  pickTutorHandoffTopic,
  tutorHandoffsForTopic,
  type TutorHandoffTopic,
} from '@/lib/tutorHandoffs'
import { tutorMarkdownToHtml } from '@/lib/tutorMarkdown'
import {
  TUTOR_MODES,
  buildTutorModeBlock,
  composerSeedForMode,
  joinModeAndCourseContext,
  shouldReplaceComposerDraft,
  tutorModeById,
  type TutorModeId,
} from '@/lib/tutorModes'
import {
  copyTutorMessage,
  decideTutorSend,
  formatMessageStamp,
  lockChatComposer,
  readChatDraft,
  restoreChatDraft,
  transcriptStillOpen,
} from '@/lib/tutorSendGate'
import type { Schema } from '../../amplify/data/resource'

type Material = Schema['Material']['type']
type TutorThread = Schema['TutorThread']['type']

type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  at: string
  citations?: TutorCitation[]
  toolsUsed?: string[]
}

function parseMessages(json: string): ChatMessage[] {
  try {
    const raw = JSON.parse(json) as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((m) => m && typeof m === 'object')
      .map((m) => {
        const row = m as Record<string, unknown>
        const citations = Array.isArray(row.citations)
          ? (row.citations as TutorCitation[])
          : undefined
        const toolsUsed = Array.isArray(row.toolsUsed)
          ? row.toolsUsed.map(String)
          : undefined
        return {
          role: row.role === 'assistant' ? 'assistant' : 'user',
          content: String(row.content ?? ''),
          at: String(row.at ?? new Date().toISOString()),
          citations,
          toolsUsed,
        } as ChatMessage
      })
      .filter((m) => m.content.trim())
  } catch {
    return []
  }
}

function CitationList({ citations }: { citations: TutorCitation[] }) {
  if (!citations.length) return null
  return (
    <div className="mt-2 space-y-2 border-t pt-2">
      <p className="text-muted-foreground text-[10px] uppercase tracking-wide">
        Sources
      </p>
      <ul className="flex flex-col gap-2">
        {citations.map((c) => {
          const isExternal = Boolean(c.href?.startsWith('http'))
          return (
            <li
              key={c.sourceId}
              className="bg-muted/30 rounded-md border px-2 py-1.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="text-[10px]">
                  {c.sourceId}
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {c.kind}
                </Badge>
                {c.href ? (
                  isExternal ? (
                    <a
                      href={c.href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-foreground font-medium underline underline-offset-2"
                    >
                      {c.label}
                    </a>
                  ) : (
                    <Link
                      to={c.href}
                      className="text-foreground font-medium underline underline-offset-2"
                    >
                      {c.label}
                    </Link>
                  )
                ) : (
                  <span className="text-foreground font-medium">{c.label}</span>
                )}
              </div>
              {c.note ? (
                <p className="text-muted-foreground mt-1">{c.note}</p>
              ) : null}
              {c.excerpt ? (
                <details className="mt-1">
                  <summary className="text-muted-foreground cursor-pointer">
                    View excerpt
                  </summary>
                  <p className="text-muted-foreground mt-1 max-h-32 overflow-auto whitespace-pre-wrap">
                    {c.excerpt}
                  </p>
                </details>
              ) : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const TUTOR_USER: UserModel = { id: 'tutor', user: 'Tutor' }

function messageKey(message: ChatMessage, index: number) {
  return `${message.at}-${index}`
}

export function TutorPage() {
  const [searchParams] = useSearchParams()
  const { profile, checkIns, chatName } = useStudentProfile()
  const [materials, setMaterials] = useState<Material[]>([])
  const [threads, setThreads] = useState<TutorThread[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [busy, setBusy] = useState(false)
  const [contextLoading, setContextLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [usedSample, setUsedSample] = useState(false)
  const [retrievalMode, setRetrievalMode] = useState<
    'semantic' | 'enhanced-lexical' | 'sample'
  >('sample')
  const [followUps, setFollowUps] = useState<string[]>([])
  const [lastTools, setLastTools] = useState<string[]>([])
  const [modeId, setModeId] = useState<TutorModeId>('ask')
  const [chatKey, setChatKey] = useState(0)
  const [handoff, setHandoff] = useState<TutorHandoffTopic | null>(null)
  const materialsRef = useRef<Material[]>([])
  const explainStarted = useRef(false)
  const profileRef = useRef(profile)
  const checkInsRef = useRef(checkIns)
  const messagesRef = useRef(messages)
  const activeIdRef = useRef(activeId)
  const busyRef = useRef(busy)
  const contextLoadingRef = useRef(true)
  const modeIdRef = useRef<TutorModeId>('ask')
  const scopeHintRef = useRef<string | null>(null)
  /** Domain/tag/scope from an explain seed so walk_miss can offer Practice. */
  const explainHandoffRef = useRef<string | null>(null)
  const computedWeakRef = useRef<string | null>(null)
  /** Last composer text we auto-seeded; used so mode chips can replace it. */
  const lastAppliedSeedRef = useRef('')
  const viewRef = useRef(0)
  const busyTokenRef = useRef(0)
  const chatRef = useRef<ChatUIComponent | null>(null)
  const sendRef = useRef<
    (
      text: string,
      prior: ChatMessage[],
      threadId: string | null,
      view: number,
    ) => Promise<void>
  >(async () => {})

  materialsRef.current = materials
  profileRef.current = profile
  checkInsRef.current = checkIns
  messagesRef.current = messages
  activeIdRef.current = activeId
  modeIdRef.current = modeId
  scopeHintRef.current =
    searchParams.get('scope')?.trim() || explainHandoffRef.current || null

  async function loadThreads() {
    const { data, errors } = await dataClient.models.TutorThread.list({
      limit: 50,
    })
    if (errors?.length) throw new Error(errors.map((e) => e.message).join('; '))
    const sorted = [...(data ?? [])].sort((a, b) =>
      (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
    )
    setThreads(sorted)
    return sorted
  }

  const releaseOpenConversation = useCallback(() => {
    viewRef.current += 1
    busyTokenRef.current += 1
    busyRef.current = false
    setBusy(false)
  }, [])

  const beginBusy = useCallback(() => {
    const token = busyTokenRef.current + 1
    busyTokenRef.current = token
    busyRef.current = true
    setBusy(true)
    return token
  }, [])

  const endBusy = useCallback((token: number) => {
    if (busyTokenRef.current !== token) return
    busyRef.current = false
    setBusy(false)
  }, [])

  async function sendMessage(
    text: string,
    prior: ChatMessage[],
    threadId: string | null,
    view: number,
  ) {
    const stillOpen = () => transcriptStillOpen(view, viewRef.current)
    const userMessage: ChatMessage = {
      role: 'user',
      content: text,
      at: new Date().toISOString(),
    }
    const pending: ChatMessage[] = [...prior, userMessage]
    if (stillOpen()) {
      setMessages(pending)
      setError(null)
    }

    let persisted = false
    try {
      let recentAttempts: Awaited<ReturnType<typeof listAttempts>> = []
      try {
        recentAttempts = await listAttempts(SUMMARY_ATTEMPT_LIMIT)
      } catch {
        recentAttempts = []
      }
      // Weak topics from verified-bank attempts only; fall back to what the
      // student said in their profile.
      computedWeakRef.current = weakTopicsScope(
        buildTopicBreakdown(recentAttempts.filter(isOfficialBankAttempt)),
      )
      const weakForTutor =
        computedWeakRef.current || profileRef.current?.selfWeakTopics

      const tools = await runTutorTools({
        message: text,
        materials: materialsRef.current,
        profile: profileRef.current,
        checkIns: checkInsRef.current,
        recentAttempts,
        addressAs: chatName,
        earlierChats: threads
          .filter((thread) => thread.id && thread.id !== threadId)
          .slice(0, 6)
          .map((thread) => ({
            title: thread.title ?? 'Tutor chat',
            updatedAt: thread.updatedAt,
            messagesJson: thread.messagesJson ?? '[]',
          })),
      })

      const modeBlock = buildTutorModeBlock(modeIdRef.current, {
        weakTopics: weakForTutor,
        scopeHint: scopeHintRef.current,
      })
      const context = joinModeAndCourseContext(modeBlock, tools.context)

      const { data, errors } = await dataClient.mutations.tutorChat({
        message: text,
        context,
        historyJson: JSON.stringify(
          prior.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        ),
        ...(tools.studentContext
          ? { studentContext: tools.studentContext }
          : {}),
        sourcesJson: sourcesCatalogJson(tools.sources),
      })
      if (errors?.length) throw new Error(errors.map((e) => e.message).join('; '))

      const payload =
        typeof data === 'string'
          ? (JSON.parse(data) as {
              reply?: string
              followUps?: string[]
              citedTopics?: string[]
              citations?: unknown
            })
          : ((data ?? {}) as {
              reply?: string
              followUps?: string[]
              citedTopics?: string[]
              citations?: unknown
            })

      const reply = String(payload.reply ?? '').trim()
      if (!reply) throw new Error('Empty tutor reply')

      const citations = resolveCitations(payload.citations, tools.sources)
      const handoffTopic = pickTutorHandoffTopic({
        citedTopics: Array.isArray(payload.citedTopics)
          ? payload.citedTopics.map(String)
          : [],
        scopeHint: scopeHintRef.current,
        weakTopics: weakForTutor,
        modeId: modeIdRef.current,
      })
      const withAssistant: ChatMessage[] = [
        ...pending,
        {
          role: 'assistant',
          content: reply,
          at: new Date().toISOString(),
          citations,
          toolsUsed: tools.toolsUsed,
        },
      ]
      const title =
        text.length > 48 ? `${text.slice(0, 45)}…` : text || 'Tutor chat'
      const messagesJson = JSON.stringify(withAssistant)
      const updatedAt = new Date().toISOString()
      let createdId: string | null = null

      if (threadId) {
        const { errors: upErr } = await dataClient.models.TutorThread.update({
          id: threadId,
          messagesJson,
          usedSampleContext: tools.usedSample,
          updatedAt,
        })
        if (upErr?.length) throw new Error(upErr.map((e) => e.message).join('; '))
      } else {
        const { data: created, errors: createErr } =
          await dataClient.models.TutorThread.create({
            title,
            messagesJson,
            usedSampleContext: tools.usedSample,
            updatedAt,
          })
        if (createErr?.length) {
          throw new Error(createErr.map((e) => e.message).join('; '))
        }
        createdId = created?.id ?? null
      }
      persisted = true

      if (stillOpen()) {
        setMessages(withAssistant)
        setUsedSample(tools.usedSample)
        setRetrievalMode(tools.retrieval)
        setLastTools(tools.toolsUsed)
        setFollowUps(
          Array.isArray(payload.followUps)
            ? payload.followUps.map(String).filter(Boolean)
            : [],
        )
        setHandoff(handoffTopic ? tutorHandoffsForTopic(handoffTopic) : null)
        if (!threadId) setActiveId(createdId)
      }
      track('tutor_message_sent', {
        messageLength: text.length,
        citationCount: citations.length,
        toolCount: tools.toolsUsed.length,
        mode: modeIdRef.current,
      })
      // Clear only after a successful send on this conversation. A failed send
      // restores the draft and must keep the marker; a stale success after
      // New chat / thread switch must not wipe a newer mode seed.
      if (stillOpen()) {
        lastAppliedSeedRef.current = ''
      }
    } catch (err) {
      if (!persisted && stillOpen()) {
        setMessages(prior)
        restoreChatDraft(chatRef.current?.element, text)
      }
      throw err
    }

    try {
      await loadThreads()
    } catch {
      // The reply is already saved. A stale sidebar is recoverable.
    }
  }

  useEffect(() => {
    contextLoadingRef.current = true
    void (async () => {
      setContextLoading(true)
      try {
        const mats = await listStudyMaterials()
        setMaterials(mats)
        await loadThreads()
      } catch (err) {
        reportCaught('tutor.load', err)
        setError(err instanceof Error ? err.message : 'Failed to load tutor')
      } finally {
        contextLoadingRef.current = false
        setContextLoading(false)
      }
    })()
  }, [])

  useEffect(() => {
    if (contextLoading || explainStarted.current) return
    if (searchParams.get('explain') !== '1') return
    const seed = consumeTutorExplainSeed()
    if (!seed) return
    explainStarted.current = true
    const prompt = formatExplainPrompt(seed)
    const handoffFocus = handoffTopicFromExplainSeed(seed)
    explainHandoffRef.current = handoffFocus
    if (handoffFocus) scopeHintRef.current = handoffFocus
    const token = beginBusy()
    setError(null)
    setModeId('walk_miss')
    viewRef.current += 1
    const view = viewRef.current
    setActiveId(null)
    setMessages([])
    setFollowUps([])
    setHandoff(null)
    setChatKey((key) => key + 1)
    void sendMessage(prompt, [], null, view)
      .catch((err) => {
        reportCaught('tutor.chat', err)
        setError(err instanceof Error ? err.message : 'Tutor request failed')
      })
      .finally(() => endBusy(token))
  }, [beginBusy, contextLoading, endBusy, searchParams])

  function applyComposerSeed(seed: string) {
    window.setTimeout(() => {
      const root = chatRef.current?.element
      const current = readChatDraft(root)
      if (
        !shouldReplaceComposerDraft(
          current,
          seed,
          lastAppliedSeedRef.current,
        )
      ) {
        return
      }
      restoreChatDraft(root, seed)
      lastAppliedSeedRef.current = seed.trim()
    }, 0)
  }

  useEffect(() => {
    if (explainStarted.current) return
    const scope = searchParams.get('scope')?.trim()
    if (!scope || messagesRef.current.length > 0) return
    const seed = composerSeedForMode('ask', { scopeHint: scope })
    if (!seed) return
    const id = window.setTimeout(() => {
      applyComposerSeed(seed)
    }, 0)
    return () => window.clearTimeout(id)
  }, [searchParams, contextLoading])

  function openThread(thread: TutorThread) {
    releaseOpenConversation()
    explainHandoffRef.current = null
    setActiveId(thread.id ?? null)
    setMessages(parseMessages(thread.messagesJson))
    setUsedSample(Boolean(thread.usedSampleContext))
    setFollowUps([])
    setLastTools([])
    setHandoff(null)
    setError(null)
    lastAppliedSeedRef.current = ''
    setChatKey((key) => key + 1)
  }

  function startNewThread() {
    releaseOpenConversation()
    explainHandoffRef.current = null
    setActiveId(null)
    setMessages([])
    setFollowUps([])
    setLastTools([])
    setHandoff(null)
    setError(null)
    lastAppliedSeedRef.current = ''
    setChatKey((key) => key + 1)
    const seed = composerSeedForMode(modeIdRef.current, {
      weakTopics: computedWeakRef.current || profileRef.current?.selfWeakTopics,
      scopeHint: scopeHintRef.current,
    })
    applyComposerSeed(seed)
  }

  function selectMode(next: TutorModeId) {
    setModeId(next)
    const seed = composerSeedForMode(next, {
      weakTopics: computedWeakRef.current || profileRef.current?.selfWeakTopics,
      scopeHint: scopeHintRef.current,
    })
    applyComposerSeed(seed)
  }

  sendRef.current = sendMessage

  const studentUser = useMemo<UserModel>(
    () => ({
      id: 'student',
      user: chatName,
    }),
    [chatName],
  )

  const citationsById = useMemo(() => {
    const map = new Map<string, TutorCitation[]>()
    messages.forEach((message, index) => {
      if (message.citations?.length) {
        map.set(messageKey(message, index), message.citations)
      }
    })
    return map
  }, [messages])
  const citationsRef = useRef(citationsById)
  citationsRef.current = citationsById

  const messageTemplate = useCallback((ctx: { message?: MessageModel }) => {
    const message = ctx?.message
    const citations = message?.id
      ? citationsRef.current.get(message.id)
      : undefined
    const stamp = formatMessageStamp(message?.timeStamp)
    const isTutor = message?.author?.id === 'tutor'
    return (
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium">
            {message?.author?.user ?? 'Tutor'}
          </span>
          {stamp ? (
            <time className="text-muted-foreground text-[10px]">
              {stamp}
            </time>
          ) : null}
        </div>
        {isTutor ? (
          <div
            className="tutor-md text-sm"
            dangerouslySetInnerHTML={{
              __html: tutorMarkdownToHtml(message?.text ?? ''),
            }}
          />
        ) : (
          <p className="whitespace-pre-wrap text-sm">{message?.text}</p>
        )}
        {citations?.length ? <CitationList citations={citations} /> : null}
      </div>
    )
  }, [])

  // Cancel the built-in copy. It shows a tick even when clipboard.write rejects.
  const messageToolbarSettings = useMemo<MessageToolbarSettingsModel>(
    () => ({
      items: [
        {
          type: 'Button',
          iconCss: 'e-icons e-chat-copy',
          tooltip: 'Copy',
        },
      ],
      itemClicked: (args) => {
        args.cancel = true
        void copyTutorMessage(args.message?.text).then((result) => {
          if (result === 'failed') setError("Couldn't copy that message.")
        })
      },
    }),
    [],
  )

  const onMessageSend = useCallback((args: MessageSendEventArgs) => {
    args.cancel = true
    const decision = decideTutorSend(
      args.message?.text ?? '',
      busyRef.current,
      contextLoadingRef.current,
    )
    if (decision.action === 'ignore') return
    if (decision.action === 'restore') {
      restoreChatDraft(chatRef.current?.element, decision.text)
      return
    }
    const token = beginBusy()
    setError(null)
    const view = viewRef.current
    void sendRef
      .current(decision.text, messagesRef.current, activeIdRef.current, view)
      .catch((err) => {
        reportCaught('tutor.chat', err)
        setError(err instanceof Error ? err.message : 'Tutor request failed')
      })
      .finally(() => endBusy(token))
  }, [beginBusy, endBusy])

  useEffect(() => {
    lockChatComposer(chatRef.current?.element, busy || contextLoading)
  }, [busy, contextLoading, messages])

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          AI Tutor
          {chatName !== 'You' ? ` for ${chatName}` : ''}
        </h1>
        <p className="text-muted-foreground text-sm">
          Pick a mode, then ask. Replies stay grounded in your materials and
          cite sources you can open.
        </p>
      </div>

      {error ? (
        <Alert>
          <AlertTitle>Tutor error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Study mode">
        {TUTOR_MODES.map((mode) => {
          const active = mode.id === modeId
          return (
            <Button
              key={mode.id}
              type="button"
              size="sm"
              variant={active ? 'default' : 'outline'}
              disabled={busy || contextLoading}
              title={mode.shortHint}
              onClick={() => selectMode(mode.id)}
            >
              {mode.label}
            </Button>
          )
        })}
      </div>
      <p className="text-muted-foreground -mt-3 text-xs">
        {tutorModeById(modeId).shortHint}
        {(() => {
          const focus = searchParams.get('scope')?.trim()
          return focus ? ` · Focus: ${focus}` : null
        })()}
      </p>

      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Threads</CardTitle>
            <CardDescription>Your chats only</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Button type="button" variant="outline" onClick={startNewThread}>
              New chat
            </Button>
            {threads.length === 0 ? (
              <p className="text-muted-foreground text-xs">No threads yet.</p>
            ) : (
              <ul className="flex max-h-80 flex-col gap-1 overflow-auto">
                {threads.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className={`hover:bg-muted w-full rounded-md px-2 py-1.5 text-left text-xs ${
                        activeId === t.id ? 'bg-muted font-medium' : ''
                      }`}
                      onClick={() => openThread(t)}
                    >
                      {t.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="flex min-h-[420px] flex-col">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">Conversation</CardTitle>
              {usedSample ? (
                <Badge variant="outline">Sample context</Badge>
              ) : (
                <Badge variant="secondary">
                  {retrievalMode === 'semantic'
                    ? 'Semantic retrieval'
                    : 'Your materials'}
                </Badge>
              )}
              {lastTools.map((t) => (
                <Badge key={t} variant="outline" className="text-[10px]">
                  {t}
                </Badge>
              ))}
            </div>
          </CardHeader>
          <CardContent className={busy || contextLoading ? 'tutor-chat-locked pt-0' : 'pt-0'}>
            {handoff ? (
              <div className="mb-3 flex flex-wrap gap-2 px-1">
                <Link
                  to={handoff.practiceHref}
                  className={cn(buttonVariants({ size: 'sm', variant: 'secondary' }))}
                >
                  Practice: {handoff.topic}
                </Link>
                <Link
                  to={handoff.flashcardsHref}
                  className={cn(buttonVariants({ size: 'sm', variant: 'outline' }))}
                >
                  Flashcards: {handoff.topic}
                </Link>
              </div>
            ) : null}
            <ChatUIComponent
              key={chatKey}
              ref={chatRef}
              id={`tutor-chat-${chatKey}`}
              cssClass="tutor-chat"
              user={studentUser}
              height="520px"
              width="100%"
              showHeader={false}
              showTimeStamp={false}
              showTimeBreak
              autoScrollToBottom
              placeholder={
                contextLoading
                  ? 'Loading your materials…'
                  : busy
                    ? 'Tutor is replying…'
                    : tutorModeById(modeId).placeholder
              }
              suggestions={busy ? [] : followUps}
              typingUsers={busy ? [TUTOR_USER] : []}
              messageSend={onMessageSend}
              messageTemplate={messageTemplate}
              emptyChatTemplate={() => (
                <p className="text-muted-foreground px-4 py-6 text-sm">
                  Choose a study mode above, then ask from your materials.
                  Quiz mode asks one multiple-choice item at a time. Replies
                  cite your files and validated bank notes.
                </p>
              )}
              messageToolbarSettings={messageToolbarSettings}
            >
              <MessagesDirective>
                {messages.map((message, index) => (
                  <MessageDirective
                    key={messageKey(message, index)}
                    id={messageKey(message, index)}
                    text={message.content}
                    author={
                      message.role === 'user' ? studentUser : TUTOR_USER
                    }
                    timeStamp={new Date(message.at)}
                  />
                ))}
              </MessagesDirective>
            </ChatUIComponent>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
