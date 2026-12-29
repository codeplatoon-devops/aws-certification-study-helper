import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from '@/auth/auth-context'
import { AuthProvider } from '@/auth/AuthProvider'
import { RequireAuth } from '@/auth/RequireAuth'
import { StudentProfileProvider } from '@/auth/StudentProfileProvider'
import { AppShell } from '@/components/layout/AppShell'
import { ReportsShell } from '@/components/layout/ReportsShell'
import { RequireBankReviewer } from '@/auth/RequireBankReviewer'
import { RequireCohortReporter } from '@/auth/RequireCohortReporter'
import { peekReturnPath } from '@/lib/returnPath'
import { oauthReturnPath } from '@/lib/signInFlow'
import { AboutPage } from '@/pages/AboutPage'
import { BankReviewPage } from '@/pages/BankReviewPage'
import { AttemptDetailPage } from '@/pages/AttemptDetailPage'
import { CohortReportsPage } from '@/pages/CohortReportsPage'
import { ConfirmSignUpPage } from '@/pages/ConfirmSignUpPage'
import { ContactDeveloperPage } from '@/pages/ContactDeveloperPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { ExamBreakdownPreviewPage } from '@/pages/ExamBreakdownPreviewPage'
import { FeatureRequestsPage } from '@/pages/FeatureRequestsPage'
import { FlashcardsPage } from '@/pages/FlashcardsPage'
import { HistoryPage } from '@/pages/HistoryPage'
import { LoginPage } from '@/pages/LoginPage'
import { MaterialsPage } from '@/pages/MaterialsPage'
import { PracticeTestPage } from '@/pages/PracticeTestPage'
import { ProgressPage } from '@/pages/ProgressPage'
import { ReviewPage } from '@/pages/ReviewPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { SignUpPage } from '@/pages/SignUpPage'
import { TutorPage } from '@/pages/TutorPage'
import { JeopardyLandingPage } from '@/pages/JeopardyLandingPage'
import { JeopardyRoomPage } from '@/pages/JeopardyRoomPage'
import { JeopardyTournamentHubPage } from '@/pages/JeopardyTournamentHubPage'
import { JeopardyTournamentLandingPage } from '@/pages/JeopardyTournamentLandingPage'
import { WeeklyQuizHistoryPage } from '@/pages/WeeklyQuizHistoryPage'
import { WeeklyQuizManagePage } from '@/pages/WeeklyQuizManagePage'
import { WeeklyQuizPage } from '@/pages/WeeklyQuizPage'
import { WeeklyQuizTakePage } from '@/pages/WeeklyQuizTakePage'

/** Cognito returns the authorization code on `/`. Keep that URL until the session exists. */
function OAuthReturn() {
  const { isAuthenticated, isLoading } = useAuth()
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const returning =
    params.has('code') || params.has('state') || params.has('error')
  const errorReturn = oauthReturnPath(location.search)
  const [gaveUp, setGaveUp] = useState(false)

  useEffect(() => {
    if (!returning) return
    const timer = window.setTimeout(() => setGaveUp(true), 8000)
    return () => window.clearTimeout(timer)
  }, [returning])

  if (errorReturn && !isLoading && !isAuthenticated) {
    return <Navigate to={errorReturn} replace />
  }

  if (gaveUp && !isAuthenticated) {
    return <Navigate to="/login?error=signin_timeout" replace />
  }

  if (isLoading || (returning && !isAuthenticated)) {
    return (
      <div className="text-muted-foreground flex min-h-svh items-center justify-center text-sm">
        Finishing sign-in…
      </div>
    )
  }

  return <Navigate to={peekReturnPath('/dashboard')} replace />
}

export default function App() {
  return (
    <AuthProvider>
      <StudentProfileProvider>
        <BrowserRouter>
          <Routes>
            {import.meta.env.DEV ? (
              <>
                <Route element={<ReportsShell />}>
                  <Route path="/reports/preview/:mode" element={<CohortReportsPage />} />
                </Route>
                <Route
                  path="/exam-breakdown/preview"
                  element={<ExamBreakdownPreviewPage />}
                />
              </>
            ) : null}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignUpPage />} />
            <Route path="/confirm" element={<ConfirmSignUpPage />} />

            <Route element={<RequireAuth />}>
              <Route element={<RequireCohortReporter />}>
                <Route element={<ReportsShell />}>
                  <Route path="/reports" element={<CohortReportsPage />} />
                </Route>
              </Route>
              <Route element={<AppShell />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/materials" element={<MaterialsPage />} />
                <Route path="/practice" element={<PracticeTestPage />} />
                <Route path="/quiz" element={<WeeklyQuizPage />} />
                <Route path="/quiz/history" element={<WeeklyQuizHistoryPage />} />
                <Route element={<RequireBankReviewer />}>
                  <Route path="/quiz/manage" element={<WeeklyQuizManagePage />} />
                </Route>
                <Route path="/quiz/:releaseId" element={<WeeklyQuizTakePage />} />
                <Route element={<RequireBankReviewer />}>
                  <Route path="/jeopardy/host" element={<JeopardyLandingPage />} />
                  <Route path="/jeopardy/host/:sessionId" element={<JeopardyRoomPage />} />
                  <Route path="/jeopardy/tournament" element={<JeopardyTournamentLandingPage />} />
                  <Route path="/jeopardy/tournament/:id" element={<JeopardyTournamentHubPage />} />
                </Route>
                <Route path="/jeopardy" element={<JeopardyLandingPage />} />
                <Route path="/jeopardy/tournament/:id" element={<JeopardyTournamentHubPage />} />
                <Route path="/jeopardy/:sessionId" element={<JeopardyRoomPage />} />
                <Route path="/tutor" element={<TutorPage />} />
                <Route path="/flashcards" element={<FlashcardsPage />} />
                <Route path="/progress" element={<ProgressPage />} />
                <Route path="/review" element={<ReviewPage />} />
                <Route element={<RequireBankReviewer />}>
                  <Route path="/bank-review" element={<BankReviewPage />} />
                </Route>
                <Route path="/requests" element={<FeatureRequestsPage />} />
                <Route path="/contact" element={<ContactDeveloperPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route
                  path="/history/:attemptId"
                  element={<AttemptDetailPage />}
                />
              </Route>
            </Route>

            <Route path="/" element={<OAuthReturn />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </StudentProfileProvider>
    </AuthProvider>
  )
}
