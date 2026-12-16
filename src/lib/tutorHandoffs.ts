/** Build Practice / Flashcards deep links from a tutor reply topic. */

export type TutorHandoffTopic = {
  topic: string
  practiceHref: string
  flashcardsHref: string
}

export function normalizeTutorTopic(raw: string | null | undefined): string | null {
  const topic = raw?.trim().replace(/\s+/g, ' ') ?? ''
  if (topic.length < 2) return null
  if (topic.length > 120) return `${topic.slice(0, 117)}…`
  return topic
}

export function pickTutorHandoffTopic(input: {
  citedTopics?: string[] | null
  scopeHint?: string | null
  weakTopics?: string | null
  modeId?: string | null
}): string | null {
  for (const candidate of input.citedTopics ?? []) {
    const topic = normalizeTutorTopic(candidate)
    if (topic) return topic
  }
  if (input.modeId === 'weak_topics') {
    const weak = normalizeTutorTopic(input.weakTopics)
    if (weak) {
      // Practice prefers a single focus; take the first comma/semicolon chunk.
      const first = weak.split(/[;,]/)[0]?.trim()
      return normalizeTutorTopic(first) ?? weak
    }
  }
  // walk_miss / explain seeds: TutorPage sets scopeHint from domain/tags/scope
  // so Practice still appears when the model omits citedTopics.
  return normalizeTutorTopic(input.scopeHint)
}

export function tutorHandoffsForTopic(topic: string): TutorHandoffTopic {
  const normalized = normalizeTutorTopic(topic) ?? topic.trim()
  const encoded = encodeURIComponent(normalized)
  return {
    topic: normalized,
    practiceHref: `/practice?scope=${encoded}&source=tutor&count=5`,
    flashcardsHref: `/flashcards?topic=${encoded}&source=tutor`,
  }
}
