import { useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/auth/auth-context'
import {
  clearSignedOut,
  clearSignInStarted,
  hasRedirectIssuedThisLoad,
  hasSignedOut,
  hasSignInStarted,
  markSignInStarted,
  shouldAutoStartSignIn,
} from '@/lib/signInFlow'
import { clearSkipRememberingReturnPath, peekReturnPath } from '@/lib/returnPath'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

const REDIRECT_TIMEOUT_MS = 8000

/**
 * Student path is IAM Identity Center (SAML). A signed-out visit starts that
 * redirect immediately. This page is the fallback if the redirect fails,
 * the student cancels, hits Back, or signs out.
 */
export function LoginPage() {
  const { signInWithCodePlatoon, isAuthenticated, isLoading } = useAuth()
  const location = useLocation()
  const fromState = (location.state as { from?: string } | null)?.from

  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)
  const errorCode = new URLSearchParams(location.search).get('error')
  const signedOut = hasSignedOut()
  const started = hasSignInStarted()
  const fallback =
    failed || Boolean(errorCode) || signedOut || (started && !hasRedirectIssuedThisLoad())
  const returnError =
    errorCode === 'access_denied'
      ? 'Sign-in was cancelled. Continue with Code Platoon when you are ready.'
      : errorCode
        ? 'Sign-in did not finish. Continue with Code Platoon to try again.'
        : signedOut
          ? 'You are signed out. Continue with Code Platoon when you are ready.'
          : started && !hasRedirectIssuedThisLoad()
            ? 'Sign-in did not finish. Continue with Code Platoon to try again.'
            : null

  useEffect(() => {
    clearSkipRememberingReturnPath()
  }, [])

  useEffect(() => {
    if (isAuthenticated) {
      clearSignInStarted()
      clearSignedOut()
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (
      !shouldAutoStartSignIn({
        isLoading,
        isAuthenticated,
        search: location.search,
        fallback,
        started,
        signedOut,
        redirectIssuedThisLoad: hasRedirectIssuedThisLoad(),
      })
    ) {
      return
    }
    markSignInStarted()
    setSubmitting(true)
    void signInWithCodePlatoon().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
      setFailed(true)
      setSubmitting(false)
    })
  }, [
    fallback,
    isAuthenticated,
    isLoading,
    location.search,
    signedOut,
    signInWithCodePlatoon,
    started,
  ])

  useEffect(() => {
    if (!submitting || fallback) return
    const timer = window.setTimeout(() => {
      setError('Sign-in did not finish. Continue with Code Platoon to try again.')
      setFailed(true)
      setSubmitting(false)
    }, REDIRECT_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [fallback, submitting])

  if (isLoading) {
    return (
      <div className="text-muted-foreground flex min-h-svh items-center justify-center text-sm">
        Checking session…
      </div>
    )
  }

  if (isAuthenticated) {
    return <Navigate to={peekReturnPath(fromState)} replace />
  }

  async function onCodePlatoon() {
    setError(null)
    setSubmitting(true)
    setFailed(false)
    clearSignedOut()
    markSignInStarted()
    try {
      await signInWithCodePlatoon()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
      setFailed(true)
      setSubmitting(false)
    }
  }

  const showFallback = fallback && !submitting

  return (
    <div className="relative flex min-h-svh items-center justify-center p-6">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>AWS Cert Study Helper</CardTitle>
            <CardDescription>
              {showFallback
                ? 'Sign in with your Code Platoon access portal account. There is no separate Study Helper password.'
                : 'Taking you to Code Platoon sign-in…'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ol className="text-muted-foreground list-decimal space-y-1 pl-4 text-sm">
              <li>
                Use the username and password for the Code Platoon access
                portal. That username is usually your email.
              </li>
              <li>Do not use the AWS Console IAM login from labs.</li>
              <li>You return here signed in to the study app.</li>
            </ol>

            {showFallback ? (
              <Button
                type="button"
                size="lg"
                disabled={submitting || isLoading}
                onClick={() => void onCodePlatoon()}
              >
                Continue with Code Platoon
              </Button>
            ) : (
              <p className="text-muted-foreground text-sm">
                Use your Code Platoon access portal username and password when
                asked. There is no Study Helper password to create.
              </p>
            )}

            {error || returnError ? (
              <p className="text-destructive text-sm" role="alert">
                {error || returnError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
