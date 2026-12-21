import { useState } from 'react'
import { ExamBreakdown } from '@/components/ExamBreakdown'
import type { CertTrackId } from '../../shared/domains.ts'

/** Local Vite-only preview so the explainer can be checked without a student session. */
export function ExamBreakdownPreviewPage() {
  const [track, setTrack] = useState<CertTrackId>('clf')
  return (
    <div className="bg-background mx-auto flex min-h-svh w-full max-w-3xl flex-col gap-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Official exam breakdown preview
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Study aid only. This is not official AWS exam content. Practice scores
          are not grades.
        </p>
      </div>
      <ExamBreakdown
        track={track}
        onTrackChange={setTrack}
        headingId="official-exam-breakdown-preview"
      />
    </div>
  )
}
