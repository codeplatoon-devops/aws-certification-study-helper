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
 * Student path is IAM Identity Center. The portal tile is IdP-initiated SAML,
 * so this app client cannot also offer the Cognito email provider.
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
            AWS Certification Study Helper — Foxtrot / Code Platoon. Attempts and
            progress stay private to your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert>
            <AlertTitle>Your existing AWS password stays the same</AlertTitle>
            <AlertDescription>
              Sign in with Code Platoon AWS is a separate Identity Center login
              for this study app. The IAM username and password you already use
              for AWS labs and resources stay as they are.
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
            Students use the AWS account assigned for Foxtrot. Public sign-up is
            closed.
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
