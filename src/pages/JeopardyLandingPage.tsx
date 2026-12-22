import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Gamepad2, Loader2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/auth/auth-context'
import { currentUserIsBankReviewer } from '@/lib/bankAccess'
import { createJeopardySession, joinJeopardySession } from '@/lib/jeopardy/api'
import {
  lobbyDisplayNameForJoin,
  shouldPrefillJeopardyLobbyDisplayName,
} from '@/lib/jeopardy/lobbyDisplayName'
import { suggestJeopardyJoinDisplayName } from '@/lib/jeopardy/suggestJoinDisplayName'
import { loadStudentProfile } from '@/lib/studentProfile'
import { usablePersonName } from '@/lib/chatName'
import { DISPLAY_NAME_MAX } from '../../shared/jeopardy/constants.ts'
import { jeopardyErrorLabel, parseJeopardyError } from '@/lib/jeopardy/parseError'
import { readActiveJeopardySession, writeActiveJeopardySession } from '@/lib/jeopardy/sessionStorage'
import { unlockJeopardyAudio, playJeopardySound } from '@/lib/jeopardy/sounds'
import { readJeopardyMuted } from '@/lib/jeopardy/mute'

export function JeopardyLandingPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [joinCode, setJoinCode] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [displayNameEdited, setDisplayNameEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isReviewer, setIsReviewer] = useState(false)
  const [cert, setCert] = useState<'clf' | 'aif'>('clf')
  const active = readActiveJeopardySession()

  useEffect(() => {
    void currentUserIsBankReviewer().then(setIsReviewer)
  }, [])

  useEffect(() => {
    if (!user) return
    if (
      !shouldPrefillJeopardyLobbyDisplayName({
        hasUser: true,
        displayName,
        displayNameEdited,
      })
    ) {
      return
    }
    let cancelled = false
    void (async () => {
      const profile = await loadStudentProfile().catch(() => null)
      if (cancelled) return
      const suggested = suggestJeopardyJoinDisplayName({
        userId: user.userId,
        username: user.username,
        email: user.email,
        givenName: user.givenName,
        profilePreferredName: usablePersonName(profile?.preferredName),
      })
      if (suggested && !suggested.startsWith('Student ')) {
        setDisplayName(suggested)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, displayName, displayNameEdited])

  const goSession = (sessionId: string, host = false) => {
    writeActiveJeopardySession(sessionId)
    navigate(host ? `/jeopardy/host/${sessionId}` : `/jeopardy/${sessionId}`)
  }

  const onJoin = async () => {
    setError(null)
    unlockJeopardyAudio()
    playJeopardySound('join', readJeopardyMuted())
    setBusy(true)
    try {
      const event = await joinJeopardySession(
        joinCode.trim(),
        lobbyDisplayNameForJoin({
          value: displayName,
          userEdited: displayNameEdited,
        }),
      )
      goSession(event.sessionId)
    } catch (err) {
      const code = parseJeopardyError(err)
      setError(
        code
          ? jeopardyErrorLabel(code)
          : err instanceof Error
            ? err.message
            : 'Could not join',
      )
    } finally {
      setBusy(false)
    }
  }

  const onHost = async () => {
    setError(null)
    unlockJeopardyAudio()
    playJeopardySound('join', readJeopardyMuted())
    setBusy(true)
    try {
      const event = await createJeopardySession(cert)
      goSession(event.sessionId, true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create session')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6 py-4">
      <JeopardyPageHeader />
      {active ? (
        <Alert>
          <AlertTitle>Rejoin your game</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2">
            You have an active Jeopardy session.
            <Link
              to={
                isReviewer
                  ? `/jeopardy/host/${active.sessionId}`
                  : `/jeopardy/${active.sessionId}`
              }
              className="border-border bg-secondary text-secondary-foreground inline-flex h-8 items-center rounded-md border px-3 text-sm"
            >
              Rejoin
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Join with code</CardTitle>
          <CardDescription>Enter the 6-character code from your instructor.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="join-display-name">Your name on the scoreboard</Label>
            <Input
              id="join-display-name"
              value={displayName}
              onChange={(e) => {
                setDisplayNameEdited(true)
                setDisplayName(e.target.value)
              }}
              maxLength={DISPLAY_NAME_MAX}
              autoComplete="nickname"
              placeholder="How your instructor should see you"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="join-code">Join code</Label>
            <Input
              id="join-code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={6}
              autoComplete="off"
              className="font-mono uppercase tracking-widest"
            />
          </div>
          <Button disabled={busy || joinCode.trim().length < 6} onClick={() => void onJoin()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : 'Join game'}
          </Button>
        </CardContent>
      </Card>
      {isReviewer ? (
        <Card>
          <CardHeader>
            <CardTitle>Host a Jeopardy session</CardTitle>
            <CardDescription>For instructors and TAs (bank reviewers).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Link
              to="/jeopardy/tournament"
              className={cn(
                buttonVariants({ variant: 'secondary' }),
                'inline-flex w-full sm:w-auto',
              )}
            >
              Tournament mode (multi-room TA heats)
            </Link>
            <div className="flex gap-2">
              <Button
                variant={cert === 'clf' ? 'default' : 'outline'}
                aria-pressed={cert === 'clf'}
                onClick={() => setCert('clf')}
              >
                CLF-C02
              </Button>
              <Button
                variant={cert === 'aif' ? 'default' : 'outline'}
                aria-pressed={cert === 'aif'}
                onClick={() => setCert('aif')}
              >
                AIF-C01
              </Button>
            </div>
            <Button disabled={busy} onClick={() => void onHost()}>
              Create session
            </Button>
          </CardContent>
        </Card>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

function JeopardyPageHeader() {
  return (
    <div className="flex items-center gap-2">
      <Gamepad2 className="text-primary size-6" />
      <h1 className="text-2xl font-semibold tracking-tight">Jeopardy Mode</h1>
    </div>
  )
}