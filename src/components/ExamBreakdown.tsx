import { CERT_TRACKS, type CertTrackId } from '../../shared/domains.ts'
import {
  examBreakdownRows,
  examFactsForTrack,
  FULL_EXAM_QUESTIONS,
  lastVerifiedForTrack,
  sourcesForTrack,
  trackLabel,
} from '../../shared/examFacts.ts'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export function ExamBreakdown({
  track,
  onTrackChange,
  headingId = 'official-exam-breakdown',
}: {
  track: CertTrackId
  onTrackChange?: (track: CertTrackId) => void
  headingId?: string
}) {
  const facts = examFactsForTrack(track)
  const rows = examBreakdownRows(track)
  const sources = sourcesForTrack(track)
  const lastVerified = lastVerifiedForTrack(track)

  return (
    <Card id={headingId}>
      <CardHeader>
        <CardTitle>How the official {facts.code} exam is built</CardTitle>
        <CardDescription>
          Official AWS exam facts for {trackLabel(track)}. This study aid is not
          official AWS exam content. A practice percent in this app is not an
          official AWS scaled score and is not a grade.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {onTrackChange ? (
          <div className="flex flex-col gap-2 sm:max-w-xs">
            <label htmlFor={`${headingId}-track`} className="text-sm font-medium">
              Cert track
            </label>
            <select
              id={`${headingId}-track`}
              className="border-input bg-background focus-visible:ring-ring h-9 rounded-md border px-3 text-sm outline-none focus-visible:ring-2"
              value={track}
              onChange={(event) =>
                onTrackChange(event.target.value as CertTrackId)
              }
            >
              {CERT_TRACKS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} {item.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <dl className="grid gap-3 sm:grid-cols-2">
          <Fact label="Exam code" value={facts.code} />
          <Fact
            label="Official exam length"
            value={`${facts.totalQuestions} questions, ${facts.durationMinutes} minutes`}
          />
          <Fact
            label="Scored questions"
            value={`${facts.scoredQuestions} scored, ${facts.unscoredQuestions} unscored`}
          />
          <Fact
            label="Official score"
            value={`Scaled ${facts.scaledScoreMin}–${facts.scaledScoreMax}; pass ${facts.passingScore}`}
          />
        </dl>

        <div className="space-y-2 text-sm leading-relaxed">
          <p>
            AWS reports a scaled score from {facts.scaledScoreMin} to{' '}
            {facts.scaledScoreMax}. The minimum passing score for this
            foundational exam is {facts.passingScore}. That scaled score is not
            the raw percent of questions answered correctly.
          </p>
          <p>
            The official exam includes {facts.unscoredQuestions} unscored
            questions that do not affect the score. AWS does not identify those
            questions on the exam. Unanswered questions are scored as incorrect.
            There is no penalty for guessing.
          </p>
          <p>
            You need to pass only the overall exam. AWS does not require a
            passing score in each domain.
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-medium">
              Domain weights and this app’s {FULL_EXAM_QUESTIONS}-question full
              exam
            </h3>
            <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
              AWS publishes each domain as a percent of scored content. AWS does
              not publish an official question count for each domain. The
              practice counts below map those weights onto this app’s{' '}
              {FULL_EXAM_QUESTIONS}-question full exam. Every practice item is
              scored here. That is not the official mix of {facts.scoredQuestions}{' '}
              scored and {facts.unscoredQuestions} unscored questions.
            </p>
          </div>

          <div className="space-y-2" aria-hidden="true">
            {rows.map((row) => (
              <div key={row.number} className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span>
                    {row.number}. {row.title}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {row.weight}%
                  </span>
                </div>
                <div className="bg-muted h-2 overflow-hidden rounded-full">
                  <div
                    className="bg-primary h-full rounded-full"
                    style={{ width: `${row.weight}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Domain</TableHead>
                <TableHead>Official weight</TableHead>
                <TableHead>This app’s full exam</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.number}>
                  <TableCell className="whitespace-normal">
                    {row.number}. {row.title}
                  </TableCell>
                  <TableCell>{row.weight}% of scored content</TableCell>
                  <TableCell>
                    {row.practiceCount} practice question
                    {row.practiceCount === 1 ? '' : 's'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Official AWS sources</h3>
          <p className="text-muted-foreground text-sm">
            Last checked {lastVerified}. Open the live pages if a later AWS
            update changes a weight or score.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {sources.map((source) => (
              <li key={source.id}>
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-foreground underline underline-offset-2"
                >
                  {source.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border px-3 py-2">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="mt-1 text-sm font-medium">{value}</dd>
    </div>
  )
}
