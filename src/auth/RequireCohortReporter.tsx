import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { currentUserIsCohortReporter } from '@/lib/bankAccess'

export function RequireCohortReporter() {
  const [allowed, setAllowed] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    void currentUserIsCohortReporter()
      .then((ok) => {
        if (!cancelled) setAllowed(ok)
      })
      .catch(() => {
        if (!cancelled) setAllowed(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (allowed === null) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-[#F8FAFC] text-sm text-slate-600 dark:bg-background dark:text-muted-foreground">
        Checking access…
      </div>
    )
  }

  if (!allowed) return <Navigate to="/dashboard" replace />
  return <Outlet />
}
