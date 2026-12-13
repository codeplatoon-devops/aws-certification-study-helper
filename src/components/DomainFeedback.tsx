import type { WeakDomain } from '../../shared/readiness.ts'

export function DomainFeedback({
  weakDomains,
  taggedQuestionCount,
}: {
  weakDomains: WeakDomain[]
  taggedQuestionCount: number
}) {
  if (taggedQuestionCount === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Domain feedback appears once questions are tagged.
      </p>
    )
  }
  if (weakDomains.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Tagged domains are at or above your overall accuracy on these full
        practice exams.
      </p>
    )
  }
  return (
    <ul className="space-y-1 text-sm">
      {weakDomains.map((domain) => (
        <li key={domain.number}>
          {domain.number}. {domain.title}: {domain.accuracy}% correct,{' '}
          {domain.missed} missed
        </li>
      ))}
    </ul>
  )
}
