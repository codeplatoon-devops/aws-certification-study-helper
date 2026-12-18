import { useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/auth/auth-context'
import { safeReturnPath } from '@/lib/returnPath'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

/**
 * Student path is IAM Identity Center (SAML). This page must make it
 * obvious that the credentials for this study app are not the AWS Console
 * IAM user/password students use for labs and resources.
 */
export function LoginPage() {
  const { signInWithCodePlatoon, isAuthenticated, isLoading } = useAuth()
  const location = useLocation()
  const from = safeReturnPath(
    (location.state as { from?: string } | null)?.from,
  )

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (!isLoading && isAuthenticated) {
    return <Navigate to={from} replace />
  }

  async function onCodePlatoon() {
    setError(null)
    setSubmitting(true)
    try {
      await signInWithCodePlatoon()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
      setSubmitting(false)
    }
  }

  return (
    <div className="relative flex min-h-svh items-center justify-center p-6">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-4">
        {/* Hard-to-miss warning — students keep pasting Console credentials. */}
        <Alert className="border-amber-500/70 bg-amber-50 text-amber-950 dark:border-amber-400/50 dark:bg-amber-950/40 dark:text-amber-50">
          <AlertTitle className="text-base font-semibold">
            Do not enter your AWS Console login here
          </AlertTitle>
          <AlertDescription className="text-sm leading-relaxed text-amber-900 dark:text-amber-100/90">
            This is the <strong>study app only</strong>. Your Code Platoon AWS
            username and password for the console, labs, and resources stay
            exactly as they are. Do not type them on this page.
          </AlertDescription>
        </Alert>

        <Card>
          <CardHeader>
            <CardTitle>AWS Cert Study Helper</CardTitle>
            <CardDescription>
              Separate app login for practice, AI tutor, and progress. Your
              attempts stay private to this account.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="text-muted-foreground space-y-2 text-sm">
              <p className="text-foreground font-medium">What happens next</p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>
                  Click the button below. You leave this page and go to the
                  Code Platoon Identity Center portal.
                </li>
                <li>
                  Sign in there with the credentials you already use for the
                  Code Platoon portal tile (not your AWS Console IAM user).
                </li>
                <li>You return here signed in to the study app.</li>
              </ol>
            </div>

            <Button
              type="button"
              size="lg"
              disabled={submitting || isLoading}
              onClick={() => void onCodePlatoon()}
            >
              {submitting
                ? 'Redirecting to Code Platoon…'
                : 'Continue with Code Platoon (study app)'}
            </Button>

            <p className="text-muted-foreground text-xs leading-relaxed">
              Public sign-up is closed. Only Code Platoon Foxtrot accounts can
              enter. If the portal asks for a different login than you expect,
              stop and ask your instructor — do not try your AWS Console
              password.
            </p>

            {error ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
