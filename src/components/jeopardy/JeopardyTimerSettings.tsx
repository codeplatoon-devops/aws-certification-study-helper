import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  JEOPARDY_TIMER_MAX_SEC,
  JEOPARDY_TIMER_MIN_SEC,
  JEOPARDY_TIMER_PRESETS_SEC,
} from '../../../shared/jeopardy/timer.ts'
import {
  commitTimerDraft,
  resyncLastCommittedTimerDuration,
  sanitizeTimerDraft,
} from '../../../shared/jeopardy/timerDraft.ts'
import { logTimer, logTimerFailure } from '../../../shared/jeopardy/timerLog.ts'

export type JeopardyTimerSettingsHandle = {
  flush: () => void
}

export const JeopardyTimerSettings = forwardRef<
  JeopardyTimerSettingsHandle,
  {
    timerEnabled: boolean
    timerDurationSec: number
    disabled?: boolean
    onToggle: (enabled: boolean) => void
    onDuration: (sec: number) => void
    onEditingChange?: (editing: boolean) => void
  }
>(function JeopardyTimerSettings(
  {
    timerEnabled,
    timerDurationSec,
    disabled,
    onToggle,
    onDuration,
    onEditingChange,
  },
  ref,
) {
  const durationDisabled = disabled || !timerEnabled
  const [draft, setDraft] = useState(String(timerDurationSec))
  const [editing, setEditing] = useState(false)
  const lastCommittedRef = useRef(timerDurationSec)
  const draftRef = useRef(draft)
  const editingRef = useRef(editing)
  const durationRef = useRef(timerDurationSec)

  useEffect(() => {
    durationRef.current = timerDurationSec
  }, [timerDurationSec])

  const setEditingState = (next: boolean) => {
    editingRef.current = next
    setEditing(next)
    onEditingChange?.(next)
  }

  useEffect(() => {
    lastCommittedRef.current = resyncLastCommittedTimerDuration(
      editing,
      lastCommittedRef.current,
      timerDurationSec,
    )
  }, [editing, timerDurationSec])

  useEffect(() => {
    return () => {
      onEditingChange?.(false)
    }
  }, [onEditingChange])

  const commitDraft = () => {
    try {
      const next = commitTimerDraft(draftRef.current, durationRef.current)
      draftRef.current = String(next)
      setDraft(String(next))
      setEditingState(false)
      if (next !== lastCommittedRef.current) {
        lastCommittedRef.current = next
        logTimer('info', 'JeopardyTimerSettings.commitDraft', 'duration_committed', {
          timerDurationSec: next,
        })
        onDuration(next)
        return
      }
      logTimer('info', 'JeopardyTimerSettings.commitDraft', 'unchanged', {
        timerDurationSec: next,
      })
    } catch (err) {
      logTimerFailure('JeopardyTimerSettings.commitDraft', err, {
        draft: draftRef.current,
        timerDurationSec: durationRef.current,
      })
    }
  }

  useImperativeHandle(ref, () => ({
    flush: () => {
      if (!editingRef.current) {
        logTimer('info', 'JeopardyTimerSettings.flush', 'skipped_not_editing', {
          timerDurationSec: durationRef.current,
        })
        return
      }
      logTimer('info', 'JeopardyTimerSettings.flush', 'flushing', {
        draft: draftRef.current,
      })
      commitDraft()
    },
  }))

  return (
    <div className="space-y-3 rounded-md border p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={timerEnabled}
          disabled={disabled}
          onChange={(e) => {
            logTimer('info', 'JeopardyTimerSettings.onToggle', 'toggled', {
              timerEnabled: e.target.checked,
              timerDurationSec,
            })
            onToggle(e.target.checked)
          }}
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
              onClick={() => {
                try {
                  draftRef.current = String(sec)
                  setDraft(String(sec))
                  setEditingState(false)
                  logTimer('info', 'JeopardyTimerSettings.preset', 'selected', {
                    timerDurationSec: sec,
                  })
                  if (sec !== lastCommittedRef.current) {
                    lastCommittedRef.current = sec
                    onDuration(sec)
                  }
                } catch (err) {
                  logTimerFailure('JeopardyTimerSettings.preset', err, {
                    timerDurationSec: sec,
                  })
                }
              }}
            >
              {sec}s
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            id="jeopardy-timer-seconds"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            min={JEOPARDY_TIMER_MIN_SEC}
            max={JEOPARDY_TIMER_MAX_SEC}
            aria-label="Round timer duration in seconds"
            className="border-input h-9 w-24 rounded-md border px-2 text-sm"
            value={editing ? draft : String(timerDurationSec)}
            disabled={durationDisabled}
            onFocus={() => {
              draftRef.current = String(timerDurationSec)
              setDraft(String(timerDurationSec))
              setEditingState(true)
            }}
            onChange={(e) => {
              const next = sanitizeTimerDraft(e.target.value)
              draftRef.current = next
              setEditingState(true)
              setDraft(next)
            }}
            onBlur={() => commitDraft()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              commitDraft()
            }}
          />
          <span className="text-muted-foreground text-xs">seconds ({JEOPARDY_TIMER_MIN_SEC}–{JEOPARDY_TIMER_MAX_SEC})</span>
        </div>
      </div>
    </div>
  )
})
