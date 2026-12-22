import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Copy, ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  claimTournamentRoom,
  computeTournamentQualifiers,
  createTournamentRoom,
  fetchJeopardyTournament,
  openTournamentFinals,
  type JeopardyTournamentHub,
} from '@/lib/jeopardy/api'
import { formatJeopardyDollars } from '../../shared/jeopardy/clueValue.ts'
import { useAuth } from '@/auth/auth-context'
import { currentUserIsBankReviewer } from '@/lib/bankAccess'

export function JeopardyTournamentHubPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [hub, setHub] = useState<JeopardyTournamentHub | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [roomLabel, setRoomLabel] = useState('Room — TA name')
  const [busy, setBusy] = useState(false)
  const [isBankReviewer, setIsBankReviewer] = useState(false)
  const [finalsHostSessionId, setFinalsHostSessionId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!id) return
    setError(null)
    try {
      const data = await fetchJeopardyTournament(id)
      setHub(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load tournament')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 4000)
    return () => window.clearInterval(timer)
  }, [load])

  useEffect(() => {
    void currentUserIsBankReviewer().then(setIsBankReviewer)
  }, [])

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      /* ignore */
    }
  }

  const addRoom = async () => {
    if (!id) return
    setBusy(true)
    try {
      await createTournamentRoom({
        tournamentId: id,
        roomLabel: roomLabel.trim() || 'Heat room',
      })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add room')
    } finally {
      setBusy(false)
    }
  }

  const computeQualifiers = async () => {
    if (!id) return
    setBusy(true)
    try {
      await computeTournamentQualifiers(id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not compute qualifiers')
    } finally {
      setBusy(false)
    }
  }

  const openFinals = async () => {
    if (!id) return
    setBusy(true)
    try {
      const finals = await openTournamentFinals(id)
      await load()
      if (finals.finalsSessionId) {
        setFinalsHostSessionId(finals.finalsSessionId)
        navigate(`/jeopardy/host/${finals.finalsSessionId}`)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open finals')
    } finally {
      setBusy(false)
    }
  }

  const claimRoom = async (sessionId: string) => {
    if (!id) return
    setBusy(true)
    try {
      await claimTournamentRoom({ tournamentId: id, sessionId })
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not claim room')
    } finally {
      setBusy(false)
    }
  }

  if (loading && !hub) {
    return (
      <div className="flex justify-center p-12">
        <Loader2 className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const t = hub?.tournament
  const viewerIsLeadHost = hub?.viewerIsLeadHost ?? false
  const userId = user?.userId

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t?.title ?? 'Tournament'}</h1>
          <p className="text-muted-foreground text-sm">
            Status: <Badge variant="outline">{t?.status}</Badge> · Top{' '}
            {t?.advancePerRoom ?? 2} per room advance · Deck: {t?.deckMode}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="mr-2 size-4" />
          Refresh
        </Button>
      </div>
      {error ? <p className="text-destructive text-sm">{error}</p> : null}

      {viewerIsLeadHost ? (
        <Card>
          <CardHeader>
            <CardTitle>Lead host controls</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="min-w-[14rem] flex-1 space-y-2">
              <Label>New TA heat room label</Label>
              <Input value={roomLabel} onChange={(e) => setRoomLabel(e.target.value)} />
            </div>
            <Button disabled={busy} onClick={() => void addRoom()}>
              Add TA room
            </Button>
            <Button
              variant="secondary"
              disabled={
                busy || t?.status === 'finals' || t?.status === 'finished'
              }
              onClick={() => void computeQualifiers()}
            >
              Compute qualifiers
            </Button>
            <Button
              disabled={busy || Boolean(t?.finalsSessionId)}
              onClick={() => void openFinals()}
            >
              Open main finals
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {finalsHostSessionId ? (
        <p className="text-muted-foreground text-sm">
          Finals host room opened.{' '}
          <Link
            to={`/jeopardy/host/${finalsHostSessionId}`}
            className="text-primary font-medium underline-offset-4 hover:underline"
          >
            Open finals host room
          </Link>
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>TA heat rooms</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {hub?.heatRooms.map((room) => {
            const canClaim =
              isBankReviewer &&
              Boolean(userId) &&
              !room.taClaimed &&
              !viewerIsLeadHost
            return (
              <div key={room.sessionId} className="space-y-2 rounded-lg border p-4">
                <div className="font-medium">{room.roomLabel}</div>
                <p className="text-muted-foreground text-xs">
                  {room.phase} · {room.playerCount} players ·{' '}
                  {room.taClaimed ? (
                    <>
                      TA <span className="font-mono">{room.taSub}</span>
                    </>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-400">
                      Awaiting TA claim
                    </span>
                  )}
                </p>
                {room.joinCode ? (
                  <div className="flex items-center gap-2 font-mono text-sm">
                    {room.joinCode}
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Copy join code"
                      onClick={() => void copy(room.joinCode!)}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {canClaim ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void claimRoom(room.sessionId)}
                    >
                      Claim this room
                    </Button>
                  ) : null}
                  <Link
                    to={`/jeopardy/host/${room.sessionId}`}
                    className={cn(buttonVariants({ size: 'sm', variant: 'outline' }), 'inline-flex')}
                  >
                    Open room <ExternalLink className="ml-1 size-3" />
                  </Link>
                </div>
              </div>
            )
          })}
          {hub?.heatRooms.length === 0 ? (
            <p className="text-muted-foreground text-sm">No heat rooms yet.</p>
          ) : null}
        </CardContent>
      </Card>

      {t?.finalsSessionId ? (
        <Card>
          <CardHeader>
            <CardTitle>Main finals</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            {t.finalsJoinCode ? (
              <span className="font-mono text-sm">{t.finalsJoinCode}</span>
            ) : null}
            <Link
              to={`/jeopardy/${t.finalsSessionId}`}
              className={cn(buttonVariants(), 'inline-flex')}
            >
              Watch / play finals
            </Link>
            <Link
              to={`/jeopardy/host/${t.finalsSessionId}`}
              className={cn(buttonVariants({ variant: 'outline' }), 'inline-flex')}
            >
              Host finals
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Aggregate leaderboard</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2 pr-3">Rank</th>
                <th className="py-2 pr-3">Player</th>
                <th className="py-2 pr-3">Room</th>
                <th className="py-2 pr-3 text-right">$</th>
                <th className="py-2 pr-3 text-right">Accuracy</th>
                <th className="py-2">Qualifier</th>
              </tr>
            </thead>
            <tbody>
              {hub?.aggregateLeaderboard.map((row) => (
                <tr key={row.studentSub} className="border-b border-border/50">
                  <td className="py-2 pr-3 tabular-nums">{row.rank}</td>
                  <td className="py-2 pr-3 font-medium">{row.displayName}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{row.roomLabel}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatJeopardyDollars(row.heatScore)}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {row.accuracyPercent != null ? `${row.accuracyPercent}%` : '—'}
                  </td>
                  <td className="py-2">
                    {row.qualified ? <Badge>Top {row.advancePerRoom}</Badge> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Link
        to="/jeopardy/tournament"
        className={cn(buttonVariants({ variant: 'link' }), 'px-0')}
      >
        Tournament home
      </Link>
    </div>
  )
}