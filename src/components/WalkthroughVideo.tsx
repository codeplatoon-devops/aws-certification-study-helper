import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

const SEEN_KEY = 'walkthrough-seen-v1'

export function hasSeenWalkthrough(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markWalkthroughSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    // Ignore storage failures.
  }
}

export function WalkthroughVideo({ className }: { className?: string }) {
  return (
    <video
      className={className}
      controls
      playsInline
      preload="metadata"
      src="/walkthrough.mp4"
    >
      Your browser does not support the video tag.
    </video>
  )
}

/** Shows the student walkthrough once after the first successful sign-in. */
export function FirstLoginWalkthrough() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!hasSeenWalkthrough()) setOpen(true)
  }, [])

  function close() {
    markWalkthroughSeen()
    setOpen(false)
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <Card className="max-h-[90vh] w-full max-w-3xl overflow-auto">
        <CardHeader>
          <CardTitle>Welcome to the study app</CardTitle>
          <CardDescription>
            This is a separate login from your AWS Console. Watch this once,
            then start a verified-bank practice set.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <WalkthroughVideo className="w-full rounded-md border" />
          <div className="flex justify-end">
            <Button type="button" onClick={close}>
              Got it
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
