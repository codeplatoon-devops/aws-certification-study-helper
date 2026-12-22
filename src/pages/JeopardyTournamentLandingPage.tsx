import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Loader2, Trophy } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createJeopardyTournament } from '@/lib/jeopardy/api'

export function JeopardyTournamentLandingPage() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('TA Tournament')
  const [cert, setCert] = useState<'clf' | 'aif'>('clf')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tournamentId, setTournamentId] = useState('')

  const onCreate = async () => {
    setBusy(true)
    setError(null)
    try {
      const created = await createJeopardyTournament({
        title: title.trim() || 'TA Tournament',
        cert,
        advancePerRoom: 2,
        deckMode: 'mirrored',
        roomCount: 4,
      })
      navigate(`/jeopardy/tournament/${created.tournamentId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create tournament')
    } finally {
      setBusy(false)
    }
  }

  const onOpen = () => {
    const id = tournamentId.trim()
    if (id) navigate(`/jeopardy/tournament/${id}`)
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6 p-6">
      <div className="flex items-center gap-2">
        <Trophy className="size-8 text-amber-500" />
        <h1 className="text-2xl font-semibold">Jeopardy tournament mode</h1>
      </div>
      <p className="text-muted-foreground text-sm">
        Run parallel TA heat rooms, merge scores on a live aggregate leaderboard, then
        open a main finals room with finalists reset to $0. Non-finalists can watch
        finals live as spectators.
      </p>
      <Card>
        <CardHeader>
          <CardTitle>Create tournament</CardTitle>
          <CardDescription>Lead host dashboard — add TA rooms from the hub.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Certification track</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={cert === 'clf' ? 'default' : 'outline'}
                onClick={() => setCert('clf')}
              >
                CLF
              </Button>
              <Button
                type="button"
                variant={cert === 'aif' ? 'default' : 'outline'}
                onClick={() => setCert('aif')}
              >
                AIF
              </Button>
            </div>
          </div>
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          <Button className="w-full" disabled={busy} onClick={() => void onCreate()}>
            {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Create tournament
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Open hub</CardTitle>
          <CardDescription>Paste a tournament id from your lead host.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input
            placeholder="Tournament id"
            value={tournamentId}
            onChange={(e) => setTournamentId(e.target.value)}
          />
          <Button variant="secondary" className="w-full" onClick={onOpen}>
            Open tournament hub
          </Button>
        </CardContent>
      </Card>
      <Link
        to="/jeopardy/host"
        className={cn(buttonVariants({ variant: 'link' }), 'self-start px-0')}
      >
        Back to single-room Jeopardy
      </Link>
    </div>
  )
}