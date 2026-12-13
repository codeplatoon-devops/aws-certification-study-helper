import { createContext, useContext } from 'react'
import type { CohortReport } from '../../../shared/cohortReport.ts'

export type ReportsContextValue = {
  report: CohortReport | null
  loading: boolean
  error: string | null
  query: string
  setQuery: (value: string) => void
  selectedOwnerKey: string | null
  setSelectedOwnerKey: (value: string | null) => void
  reload: () => void
}

export const ReportsContext = createContext<ReportsContextValue | null>(null)

export function useReports(): ReportsContextValue {
  const value = useContext(ReportsContext)
  if (!value) throw new Error('useReports must be used within ReportsShell')
  return value
}
