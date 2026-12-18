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
 * Everyone signs in with their Code Platoon IAM Identity Center user
 * (portal username such as kim or troy). Cognito only brokers that SAML
 * IdP; there is no app-local password or public sign-up.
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
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>
            Use your Code Platoon AWS access portal username and password.
            Progress stays private to that account.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert>
            <AlertTitle>One login for everyone</AlertTitle>
            <AlertDescription>
              Students, TAs, and instructors each have a Code Platoon Identity
              Center user (for example <span className="font-medium">kim</span>{' '}
              or <span className="font-medium">troy</span>). Portal:{' '}
              <a
                className="underline underline-offset-2"
                href="https://d-9066346963.awsapps.com/start"
              >
                d-9066346963.awsapps.com/start
              </a>
              . If the password fails, use Forgot password on that portal.
            </AlertDescription>
          </Alert>
          <Button
            type="button"
            disabled={submitting || isLoading}
            onClick={() => void onCodePlatoon()}
          >
            {submitting ? 'Redirecting…' : 'Sign in with Code Platoon AWS'}
          </Button>
          <p className="text-muted-foreground text-sm">
            Public sign-up is closed. Do not use a personal AWS account.
          </p>
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
