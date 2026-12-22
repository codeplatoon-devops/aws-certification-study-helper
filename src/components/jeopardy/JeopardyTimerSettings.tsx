import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  JEOPARDY_TIMER_MAX_SEC,
  JEOPARDY_TIMER_MIN_SEC,
  JEOPARDY_TIMER_PRESETS_SEC,
} from '../../../shared/jeopardy/timer.ts'

export function JeopardyTimerSettings({
  timerEnabled,
  timerDurationSec,
  disabled,
  onToggle,
  onDuration,
}: {
  timerEnabled: boolean
  timerDurationSec: number
  disabled?: boolean
  onToggle: (enabled: boolean) => void
  onDuration: (sec: number) => void
}) {
  const durationDisabled = disabled || !timerEnabled
  return (
    <div className="space-y-3 rounded-md border p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={timerEnabled}
          disabled={disabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        Auto-lock round timer
      </label>
      <div className={timerEnabled ? 'space-y-2' : 'space-y-2 opacity-50'}>
        <Label className="text-muted-foreground text-xs" htmlFor="jeopardy-timer-seconds">
          Duration
        </Label>
        <div className="flex flex-wrap gap-2">
          {JEOPARDY_TIMER_PRESETS_SEC.map((sec) => (
            <Button
              key={sec}
              type="button"
              size="sm"
              variant={timerDurationSec === sec ? 'default' : 'outline'}
              disabled={durationDisabled}
              onClick={() => onDuration(sec)}
            >
              {sec}s
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            id="jeopardy-timer-seconds"
            type="number"
            min={JEOPARDY_TIMER_MIN_SEC}
            max={JEOPARDY_TIMER_MAX_SEC}
            aria-label="Round timer duration in seconds"
            className="border-input h-9 w-24 rounded-md border px-2 text-sm"
            value={timerDurationSec}
            disabled={durationDisabled}
            onChange={(e) => onDuration(Number(e.target.value))}
          />
          <span className="text-muted-foreground text-xs">seconds ({JEOPARDY_TIMER_MIN_SEC}–{JEOPARDY_TIMER_MAX_SEC})</span>
        </div>
      </div>
    </div>
  )
}