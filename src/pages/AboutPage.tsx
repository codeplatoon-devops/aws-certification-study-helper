import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { buttonVariants } from '@/components/ui/button'
import { ExamBreakdown } from '@/components/ExamBreakdown'
import { cn } from '@/lib/utils'
import type { CertTrackId } from '../../shared/domains.ts'

export function AboutPage() {
  const [track, setTrack] = useState<CertTrackId>('clf')
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">About</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          AWS Certification Study Helper is a private study aid for Code Platoon
          / AICO Foxtrot students preparing for Cloud Practitioner (CLF-C02) and
          AI Practitioner (AIF-C01). It is not a substitute for official AWS
          training or certification exams.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Instructor scrutiny</CardTitle>
          <CardDescription>
            This product is designed to be reviewed and stress-tested by AICO
            instructors.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Question banks ship only after currency and curriculum-use
              validation — see{' '}
              <code className="text-xs">question-banks/VALIDATION.md</code>.
            </li>
            <li>
              Multi-tenant isolation: your attempts, tutor threads, and
              flashcards are owner-private (Cognito <code>sub</code>).
            </li>
            <li>
              Production AI uses Amazon Bedrock in the Code Platoon account —
              not a personal xAI key.
            </li>
            <li>
              Attack checklist:{' '}
              <code className="text-xs">INSTRUCTOR_REVIEW.md</code> in the
              repository.
            </li>
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Copyright commitment</CardTitle>
          <CardDescription>
            We use copyrighted material only in an approved manner and do not
            infringe authors’ or publishers’ rights.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed">
          <p>
            Upstream CCP/AIP CSV candidates come from Code Platoon instructor
            resources and remain quarantined until validated. Contributor CSVs
            must match the published schema and pass review. Details:{' '}
            <Link className={cn(buttonVariants({ variant: 'link' }), 'h-auto p-0')} to="/">
              COPYRIGHT.md
            </Link>{' '}
            in the repo (and cohort policy from your instructors).
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cert tracks</CardTitle>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed">
          <ul className="list-disc space-y-1 pl-5">
            <li>CLF-C02 — AWS Certified Cloud Practitioner (CCP bank)</li>
            <li>AIF-C01 — AWS Certified AI Practitioner (AIP bank)</li>
          </ul>
          <p className="mt-3">
            The official domain weights and scoring rules are below. You can
            also open them on{' '}
            <Link
              className={cn(buttonVariants({ variant: 'link' }), 'h-auto p-0')}
              to="/practice#official-exam-breakdown"
            >
              Practice
            </Link>
            .
          </p>
        </CardContent>
      </Card>

      <ExamBreakdown
        track={track}
        onTrackChange={setTrack}
        headingId="about-official-exam-breakdown"
      />
    </div>
  )
}
