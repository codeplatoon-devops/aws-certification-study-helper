import {
  CERT_DOMAINS,
  CERT_TRACKS,
  findDomain,
  type CertTrackId,
} from './domains.ts'

export type DomainTagPromptInput = {
  cert: CertTrackId
  stem: string
  options: string[]
  tags: string[]
  explanation?: string
}

export type DomainTagVerdict = {
  domainNumber: number | null
  confidence: 'high' | 'medium' | 'low' | ''
  reason: string
}

export function resolveDomainTagModel(
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (!Object.prototype.hasOwnProperty.call(env, 'DOMAIN_TAG_MODEL')) {
    return 'amazon.nova-pro-v1:0'
  }
  const model = env.DOMAIN_TAG_MODEL?.trim() ?? ''
  if (!model) throw new Error('DOMAIN_TAG_MODEL is empty')
  return model
}

export function buildDomainTagPrompt(input: DomainTagPromptInput): {
  system: string
  user: string
} {
  const track = CERT_TRACKS.find((item) => item.id === input.cert)
  const domains = CERT_DOMAINS.filter((domain) => domain.track === input.cert)
    .map((domain) => `${domain.number}. ${domain.title}`)
    .join('\n')
  return {
    system: `You assign one AWS certification exam domain to a practice question.
Return JSON only: {"domainNumber":1,"confidence":"high"|"medium"|"low","reason":"short"}.
Use confidence high only when the stem clearly belongs to one listed domain.
Tags are hints, not proof. A missing tag is not evidence.
Do not invent a domain that is not listed.`,
    user: [
      `Cert: ${track?.code ?? input.cert}`,
      'Allowed domains:',
      domains,
      `Stem: ${input.stem}`,
      `Options: ${JSON.stringify(input.options)}`,
      `Tags: ${JSON.stringify(input.tags)}`,
      `Explanation: ${input.explanation?.trim() || '(none)'}`,
    ].join('\n'),
  }
}

export function parseDomainTagVerdict(text: string): DomainTagVerdict {
  try {
    const trimmed = text.trim()
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const body = fenced?.[1]?.trim() ?? trimmed
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start < 0 || end <= start) {
      return { domainNumber: null, confidence: '', reason: '' }
    }
    const parsed = JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>
    const domainNumber =
      typeof parsed.domainNumber === 'number' && Number.isInteger(parsed.domainNumber)
        ? parsed.domainNumber
        : null
    const confidenceRaw =
      typeof parsed.confidence === 'string' ? parsed.confidence.trim() : ''
    const confidence =
      confidenceRaw === 'high' || confidenceRaw === 'medium' || confidenceRaw === 'low'
        ? confidenceRaw
        : ''
    return {
      domainNumber,
      confidence,
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    }
  } catch {
    return { domainNumber: null, confidence: '', reason: '' }
  }
}

export function writableDomainNumber(
  cert: CertTrackId,
  verdict: DomainTagVerdict,
): number | null {
  if (verdict.confidence !== 'high' || verdict.domainNumber == null) return null
  return findDomain(cert, verdict.domainNumber)?.number ?? null
}

export function alreadyTagged(cert: CertTrackId, domainNumber: unknown): boolean {
  return (
    typeof domainNumber === 'number' &&
    Number.isInteger(domainNumber) &&
    findDomain(cert, domainNumber) != null
  )
}

export function tagDecision(input: {
  cert: CertTrackId
  currentDomain: unknown
  verdict: DomainTagVerdict
  dryRun: boolean
}): { action: 'skip' | 'write' | 'leave'; domainNumber: number | null } {
  if (alreadyTagged(input.cert, input.currentDomain)) {
    return { action: 'skip', domainNumber: input.currentDomain as number }
  }
  const next = writableDomainNumber(input.cert, input.verdict)
  if (next == null) return { action: 'leave', domainNumber: null }
  if (input.dryRun) return { action: 'leave', domainNumber: next }
  return { action: 'write', domainNumber: next }
}
