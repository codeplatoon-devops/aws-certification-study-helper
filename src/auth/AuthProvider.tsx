import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
} from '@/auth/auth-context'
import {
  confirmSignUp as amplifyConfirmSignUp,
  fetchAuthSession,
  fetchUserAttributes,
  getCurrentUser,
  signIn as amplifySignIn,
  signInWithRedirect,
  signOut as amplifySignOut,
  signUp as amplifySignUp,
} from 'aws-amplify/auth'
import { Hub } from 'aws-amplify/utils'
import { flushPendingErrors } from '@/lib/errorLog'
import { clearReturnPath, skipRememberingCurrentPath } from '@/lib/returnPath'
import { clearSignInStarted, markSignedOut } from '@/lib/signInFlow'

async function loadUser(): Promise<AuthUser | null> {
  try {
    const current = await getCurrentUser()
    let email: string | undefined
    let givenName: string | undefined
    try {
      const attributes = await fetchUserAttributes()
      email = attributes.email
      givenName = attributes.given_name
    } catch {
      // Attributes can be missing for a federated session. The token is the fallback.
    }
    if (!email || !givenName) {
      try {
        const session = await fetchAuthSession()
        const payload = session.tokens?.idToken?.payload
        if (!email && typeof payload?.email === 'string') email = payload.email
        if (!givenName && typeof payload?.given_name === 'string') {
          givenName = payload.given_name
        }
      } catch {
        // Name display falls back to the profile or email local-part.
      }
    }
    return {
      userId: current.userId,
      username: current.username,
      email,
      givenName,
    }
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  const refreshUser = useCallback(async () => {
    const next = await loadUser()
    setUser(next)
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      const next = await loadUser()
      if (active) {
        setUser(next)
        setIsLoading(false)
      }
    })()

    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      switch (payload.event) {
        case 'signedIn':
        case 'signInWithRedirect':
          void refreshUser()
          break
        case 'signedOut':
          setUser(null)
          break
        default:
          break
      }
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [refreshUser])

  useEffect(() => {
    if (!user?.userId) return
    clearSignInStarted()
    flushPendingErrors()
  }, [user?.userId])

  const signUp = useCallback(async (email: string, password: string) => {
    await amplifySignUp({
      username: email,
      password,
      options: {
        userAttributes: { email },
      },
    })
  }, [])

  const confirmSignUp = useCallback(async (email: string, code: string) => {
    await amplifyConfirmSignUp({
      username: email,
      confirmationCode: code,
    })
  }, [])

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await amplifySignIn({
        username: email,
        password,
      })
      if (result.nextStep.signInStep !== 'DONE') {
        throw new Error(
          `Additional sign-in step required: ${result.nextStep.signInStep}`,
        )
      }
      await refreshUser()
    },
    [refreshUser],
  )

  const signInWithCodePlatoon = useCallback(async () => {
    const provider =
      import.meta.env.VITE_COGNITO_IDP_NAME?.trim() || 'CodePlatoonIDC'
    try {
      await signInWithRedirect({ provider: { custom: provider } })
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      if (!message.toLowerCase().includes('already a signed in user')) {
        throw err
      }
      await refreshUser()
    }
  }, [refreshUser])

  const signOut = useCallback(async () => {
    markSignedOut()
    clearSignInStarted()
    clearReturnPath()
    if (typeof window !== 'undefined') {
      skipRememberingCurrentPath(
        `${window.location.pathname}${window.location.search}${window.location.hash}`,
      )
    }
    await amplifySignOut()
    setUser(null)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      signUp,
      confirmSignUp,
      signIn,
      signInWithCodePlatoon,
      signOut,
      refreshUser,
    }),
    [
      user,
      isLoading,
      signUp,
      confirmSignUp,
      signIn,
      signInWithCodePlatoon,
      signOut,
      refreshUser,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
