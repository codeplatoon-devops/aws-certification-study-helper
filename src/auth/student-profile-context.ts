import { createContext, useContext } from 'react'
import type {
  StudentProfile,
  StudyCheckIn,
  TextScale,
} from '@/lib/studentProfile'

export type StudentProfileContextValue = {
  profile: StudentProfile | null
  checkIns: StudyCheckIn[]
  preferredName: string
  /** First name for the tutor. Never a Cognito sub or username. */
  chatName: string
  textScale: TextScale
  isLoading: boolean
  refreshProfile: () => Promise<void>
}

export const StudentProfileContext =
  createContext<StudentProfileContextValue | null>(null)

export function useStudentProfile() {
  const ctx = useContext(StudentProfileContext)
  if (!ctx) {
    throw new Error(
      'useStudentProfile must be used within StudentProfileProvider',
    )
  }
  return ctx
}
