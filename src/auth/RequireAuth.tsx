import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/auth/auth-context'
import {
  clearReturnPath,
  peekReturnPath,
  rememberReturnPath,
  shouldSkipRememberingReturnPath,
} from '@/lib/returnPath'

export function RequireAuth() {
  const { isAuthenticated, isLoading } = useAuth()
  const location = useLocation()
  const here = `${location.pathname}${location.search}${location.hash}`

  useEffect(() => {
    if (!isAuthenticated || isLoading) return
    const stored = peekReturnPath('')
    if (stored && stored === here) clearReturnPath()
  }, [here, isAuthenticated, isLoading])

  if (isLoading) {
    return (
      <div className="text-muted-foreground flex min-h-svh items-center justify-center text-sm">
        Checking session…
      </div>
    )
  }

  if (!isAuthenticated) {
    if (shouldSkipRememberingReturnPath(here)) {
      return <Navigate to="/login" replace />
    }
    rememberReturnPath(here)
    return <Navigate to="/login" replace state={{ from: here }} />
  }

  return <Outlet />
}
