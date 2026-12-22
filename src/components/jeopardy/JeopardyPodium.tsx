import type { ReactNode } from 'react'
import { Crown, Trophy } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { accuracyPercent, buildPodiumSlots } from '@/lib/jeopardy/podium'
import { rankStandings } from '@/lib/jeopardy/ranking'
import type { JeopardyStanding } from '@/lib/jeopardy/types'
import { cn } from '@/lib/utils'
import { formatJeopardyDollars } from '../../../shared/jeopardy/clueValue.ts'

export function JeopardyPodiumFinish({
  standings,
  projectorMode,
  title,
}: {
  standings: JeopardyStanding[]
  projectorMode?: boolean
  title?: string
}) {
  const slots = buildPodiumSlots(standings)
  const ranked = rankStandings(standings)

  return (
    <PodiumWrap projectorMode={projectorMode}>
      <Card className="overflow-hidden border-amber-500/40 bg-gradient-to-b from-amber-500/10 to-transparent">
        <CardHeader className="text-center">
          <CardTitle className={cn('flex items-center justify-center gap-2', projectorMode && 'text-3xl')}>
            <Trophy className="size-8 text-amber-500" />
            {title ?? 'Final standings'}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-8">
          <PodiumStage slots={slots} projectorMode={projectorMode} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2 pr-3">Rank</th>
                  <th className="py-2 pr-3">Player</th>
                  <th className="py-2 pr-3 text-right">Score</th>
                  <th className="py-2 pr-3 text-right">Best streak</th>
                  <th className="py-2 text-right">Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((row) => {
                  const acc = accuracyPercent(row)
                  return (
                    <tr key={row.displayName + row.rankLabel} className="border-b border-border/50">
                      <td className="py-2 pr-3 tabular-nums">{row.rankLabel}</td>
                      <td className="py-2 pr-3 font-medium">
                        {row.displayName}
                        {row.isWinner ? (
                          <Badge className="ml-2" variant="secondary">
                            Winner
                          </Badge>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">
                        {formatJeopardyDollars(row.score)}
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{row.bestStreak}</td>
                      <td className="py-2 text-right tabular-nums">
                        {acc == null ? '—' : `${acc}%`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </PodiumWrap>
  )
}

function PodiumStage({
  slots,
  projectorMode,
}: {
  slots: ReturnType<typeof buildPodiumSlots>
  projectorMode?: boolean
}) {
  const place2 = slots.find((s) => s.place === 2)
  const place1 = slots.find((s) => s.place === 1)
  const place3 = slots.find((s) => s.place === 3)

  return (
    <div className="flex items-end justify-center gap-3 px-2 sm:gap-6">
      <PodiumColumn
        place={2}
        players={place2?.players ?? []}
        heightClass="h-28"
        barClass="from-slate-300 to-slate-400"
        projectorMode={projectorMode}
      />
      <PodiumColumn
        place={1}
        players={place1?.players ?? []}
        heightClass="h-36"
        barClass="from-amber-300 to-amber-600"
        crown
        projectorMode={projectorMode}
      />
      <PodiumColumn
        place={3}
        players={place3?.players ?? []}
        heightClass="h-24"
        barClass="from-amber-700/80 to-amber-900"
        projectorMode={projectorMode}
      />
    </div>
  )
}

function PodiumColumn({
  place,
  players,
  heightClass,
  barClass,
  crown,
  projectorMode,
}: {
  place: 1 | 2 | 3
  players: JeopardyStanding[]
  heightClass: string
  barClass: string
  crown?: boolean
  projectorMode?: boolean
}) {
  if (players.length === 0) {
    return <div className="w-24 sm:w-32" />
  }
  return (
    <div className="flex w-24 flex-col items-center sm:w-32">
      {crown ? <Crown className="mb-1 size-6 text-amber-500" /> : null}
      <div className={cn('text-center', projectorMode && 'text-lg')}>
        {players.map((player) => (
          <div key={player.displayName} className="mb-1">
            <p className="font-semibold leading-tight">{player.displayName}</p>
            <p className="text-muted-foreground text-xs tabular-nums">
              {formatJeopardyDollars(player.score)} · streak {player.bestStreak}
            </p>
          </div>
        ))}
      </div>
      <div
        className={cn(
          'mt-2 flex w-full items-end justify-center rounded-t-lg bg-gradient-to-b px-1 py-2 text-center font-bold text-slate-900 shadow',
          heightClass,
          barClass,
        )}
      >
        {place}
      </div>
    </div>
  )
}

function PodiumWrap({
  children,
  projectorMode,
}: {
  children: ReactNode
  projectorMode?: boolean
}) {
  return <div className={cn(projectorMode && 'text-lg')}>{children}</div>
}