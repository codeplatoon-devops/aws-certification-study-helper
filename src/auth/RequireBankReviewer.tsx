import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { currentUserIsBankReviewer } from '@/lib/bankAccess'

/** Validate bank and staff publish routes. Students are sent to Study. */
export function RequireBankReviewer() {
  const [allowed, setAllowed] = useState<boolean | null>(null)

  useEffect(() => {
    let cancelled = false
    void currentUserIsBankReviewer()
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
      <div className="text-muted-foreground flex min-h-svh items-center justify-center text-sm">
        Checking access…
      </div>
    )
  }

  if (!allowed) return <Navigate to="/dashboard" replace />
  return <Outlet />
}
