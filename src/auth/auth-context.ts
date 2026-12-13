import { createContext, useContext } from 'react'

export type AuthUser = {
  /** Cognito sub — primary multi-tenant isolation key */
  userId: string
  username: string
  email?: string
  /** Given name from the IdP or Cognito profile. Not the username. */
  givenName?: string
}

export type AuthContextValue = {
  user: AuthUser | null
  isAuthenticated: boolean
  isLoading: boolean
  signUp: (email: string, password: string) => Promise<void>
  confirmSignUp: (email: string, code: string) => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  signInWithCodePlatoon: () => Promise<void>
  signOut: () => Promise<void>
  refreshUser: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return ctx
}
