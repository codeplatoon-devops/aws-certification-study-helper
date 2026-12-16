import type { Attempt } from '@/lib/attempts'
import type { StudentProfile, StudyCheckIn } from '@/lib/studentProfile'
import {
  collectRecentMisses,
  formatMissesForPersonalization,
  formatMissesPointerForPersonalization,
} from './attemptMisses.ts'
import { looksLikeAccountId, usablePersonName } from './chatName.ts'

const MAX_CHARS = 5000
export const SUMMARY_ATTEMPT_LIMIT = 8

export type EarlierChat = {
  title: string
  updatedAt?: string | null
  messagesJson: string
}

const CONFIDENCE_LABEL: Record<number, string> = {
  1: 'struggling',
  2: 'below average',
  3: 'okay',
  4: 'solid',
  5: 'confident',
}

function weakestTopics(attempts: Attempt[]): string[] {
  const map = new Map<string, { sum: number; count: number }>()
  for (const attempt of attempts) {
    let topics: string[] = []
    try {
      const parsed = JSON.parse(attempt.topicsJson || '[]') as unknown
      if (Array.isArray(parsed)) topics = parsed.map(String).filter(Boolean)
    } catch {
      topics = []
    }
    if (topics.length === 0 && attempt.scope?.trim()) topics = [attempt.scope.trim()]
    for (const topic of topics) {
      const row = map.get(topic) ?? { sum: 0, count: 0 }
      row.sum += attempt.scorePercent ?? 0
      row.count += 1
      map.set(topic, row)
    }
  }
  return [...map.entries()]
    .map(([topic, row]) => ({
      topic,
      avg: Math.round((row.sum / row.count) * 10) / 10,
      count: row.count,
    }))
    .filter((topic) => topic.avg < 80)
    .sort((a, b) => a.avg - b.avg)
    .slice(0, 4)
    .map((topic) => `${topic.topic} (${topic.avg}% over ${topic.count})`)
}

function day(value: string | null | undefined): string {
  if (!value) return 'unknown date'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'unknown date'
  return date.toISOString().slice(0, 10)
}

function clip(value: string, max = 180): string {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

function recentTurns(messagesJson: string): string[] {
  try {
    const raw = JSON.parse(messagesJson) as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((row) => row && typeof row === 'object')
      .map((row) => {
        const message = row as Record<string, unknown>
        const content = String(message.content ?? '').trim()
        if (!content) return ''
        const who = message.role === 'assistant' ? 'Tutor' : 'Student'
        return `${who}: ${clip(content)}`
      })
      .filter(Boolean)
      .slice(-4)
  } catch {
    return []
  }
}

export function buildPersonalizationSummary(opts: {
  profile: StudentProfile | null
  checkIns: StudyCheckIn[]
  recentAttempts: Attempt[]
  earlierChats?: EarlierChat[]
  addressAs?: string
  /**
   * When false, only a short pointer is embedded (Tool: recent_miss has detail).
   * Default true keeps the full miss prose for callers without the tool block.
   */
  embedMissDetails?: boolean
}): string {
  const {
    profile,
    checkIns,
    recentAttempts,
    earlierChats = [],
    addressAs,
    embedMissDetails = true,
  } = opts
  const name =
    addressAs && addressAs !== 'You' && !looksLikeAccountId(addressAs)
      ? addressAs
      : ''
  if (
    !profile &&
    checkIns.length === 0 &&
    recentAttempts.length === 0 &&
    earlierChats.length === 0 &&
    !name
  ) {
    return ''
  }

  const lines: string[] = []

  if (name) {
    lines.push(
      profile?.tutorGreetByName === false
        ? `Student first name is ${name}. Do not greet by name unless they ask. Never use an account id, username, or email as their name.`
        : `Address the student as ${name}. Never use an account id, username, or email as their name.`,
    )
  }
  const preferred = usablePersonName(profile?.preferredName)
  if (preferred) {
    lines.push(`Preferred name: ${preferred}`)
  }
  if (profile) {
    lines.push(
      `Greet by name: ${profile.tutorGreetByName !== false ? 'yes' : 'no'}`,
    )
    lines.push(
      `Ask about external tests / check-ins: ${
        profile.tutorAskAboutTests !== false ? 'yes' : 'no'
      }`,
    )
    const conf = profile.courseConfidence
    if (typeof conf === 'number' && conf >= 1 && conf <= 5) {
      lines.push(
        `Self-reported course confidence: ${conf}/5 (${CONFIDENCE_LABEL[conf] ?? 'okay'})`,
      )
    }
    if (profile.selfWeakTopics?.trim()) {
      lines.push(
        `Self-reported weak topics (focus help here): ${clip(profile.selfWeakTopics.trim(), 400)}`,
      )
    }
    if (profile.notesForTutor?.trim()) {
      lines.push(`Notes for tutor: ${clip(profile.notesForTutor.trim(), 500)}`)
    }
  }

  const attempts = recentAttempts.slice(0, SUMMARY_ATTEMPT_LIMIT)
  if (attempts.length) {
    const average =
      Math.round(
        (attempts.reduce((sum, attempt) => sum + (attempt.scorePercent ?? 0), 0) /
          attempts.length) *
          10,
      ) / 10
    lines.push(
      `Practice record in this summary: ${attempts.length} most recent attempts, average ${average}%.`,
    )
    const weak = weakestTopics(attempts)
    if (weak.length) {
      lines.push(`Weakest topics from those attempts: ${weak.join('; ')}.`)
    }
    const misses = collectRecentMisses(attempts)
    if (misses.length) {
      lines.push(
        embedMissDetails
          ? formatMissesForPersonalization(misses)
          : formatMissesPointerForPersonalization(misses.length),
      )
    }
  }

  const recentCheckIns = checkIns.slice(0, 5)
  if (recentCheckIns.length) {
    lines.push('Recent student check-ins:')
    for (const c of recentCheckIns) {
      const bits = [
        c.kind ?? 'check_in',
        c.feeling,
        c.relatedScope ? `scope=${c.relatedScope}` : null,
        c.scoreOrOutcome ? `outcome=${c.scoreOrOutcome}` : null,
      ].filter(Boolean)
      lines.push(`- ${bits.join(' | ')}`)
    }
  }

  const attemptLines = attempts.map((attempt) => {
    const score =
      typeof attempt.scorePercent === 'number'
        ? `${Math.round(attempt.scorePercent)}%`
        : 'n/a'
    return `- ${day(attempt.completedAt)}: scope "${attempt.scope}" → ${score}`
  })

  const chatLines: string[] = []
  const chats = earlierChats
    .filter((chat) => chat.messagesJson.trim())
    .slice(0, 6)
  for (const chat of chats) {
    const turns = recentTurns(chat.messagesJson)
    if (!turns.length) continue
    if (chatLines.length === 0) {
      chatLines.push(
        'Earlier tutor chats for this student (other threads; use them to continue coaching, do not invent details beyond these notes):',
      )
    }
    const title = clip(chat.title || 'Tutor chat', 80)
    chatLines.push(`- ${day(chat.updatedAt)} "${title}"`)
    for (const turn of turns) chatLines.push(`  ${turn}`)
  }

  return fitSummary(lines, chatLines, attemptLines, MAX_CHARS)
}

/** Keep the name, progress rollup, and earlier chats. Drop older attempt lines first. */
function fitSummary(
  identity: string[],
  chats: string[],
  attemptLines: string[],
  max: number,
): string {
  const head = identity.filter(Boolean)
  const keptChats = chats.slice()
  const keptAttempts = attemptLines.slice()
  const render = () => {
    const parts = [head.join('\n')]
    if (keptAttempts.length) {
      parts.push(['Recent in-app practice attempts:', ...keptAttempts].join('\n'))
    }
    if (keptChats.length) parts.push(keptChats.join('\n'))
    return parts.filter(Boolean).join('\n').trim()
  }
  let text = render()
  while (text.length > max && keptAttempts.length) {
    keptAttempts.pop()
    text = render()
  }
  while (text.length > max && keptChats.length > 1) {
    keptChats.pop()
    text = render()
  }
  if (text.length > max) return text.slice(0, max)
  return text
}
