export type JeopardySoundKind =
  | 'boardFill'
  | 'clueOpen'
  | 'buzzIn'
  | 'timesUp'
  | 'correct'
  | 'wrong'
  | 'doubleJeopardy'
  | 'finalThinkPulse'
  | 'join'
  | 'reveal'
  | 'win'

type ToneSpec = { frequency: number; durationMs: number; volume?: number; delayMs?: number }

function tone(
  ctx: AudioContext,
  frequency: number,
  durationMs: number,
  volume = 0.08,
  startOffsetMs = 0,
): void {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = frequency
  gain.gain.value = volume
  osc.connect(gain)
  gain.connect(ctx.destination)
  const now = ctx.currentTime + startOffsetMs / 1000
  osc.start(now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000)
  osc.stop(now + durationMs / 1000 + 0.02)
}

function playTones(ctx: AudioContext, specs: readonly ToneSpec[]): void {
  for (const spec of specs) {
    tone(ctx, spec.frequency, spec.durationMs, spec.volume ?? 0.08, spec.delayMs ?? 0)
  }
}

export function soundScriptFor(kind: JeopardySoundKind): ToneSpec[] {
  switch (kind) {
    case 'boardFill':
      return [
        { frequency: 440, durationMs: 70 },
        { frequency: 554, durationMs: 70, delayMs: 70 },
        { frequency: 659, durationMs: 90, delayMs: 140 },
      ]
    case 'clueOpen':
      return [{ frequency: 880, durationMs: 140, volume: 0.07 }]
    case 'buzzIn':
      return [
        { frequency: 1046, durationMs: 45, volume: 0.09 },
        { frequency: 1318, durationMs: 55, delayMs: 40, volume: 0.08 },
      ]
    case 'timesUp':
      return [
        { frequency: 988, durationMs: 90, volume: 0.09 },
        { frequency: 988, durationMs: 90, delayMs: 120, volume: 0.09 },
        { frequency: 988, durationMs: 120, delayMs: 240, volume: 0.09 },
      ]
    case 'correct':
      return [
        { frequency: 523, durationMs: 80, volume: 0.07 },
        { frequency: 659, durationMs: 80, delayMs: 75, volume: 0.07 },
        { frequency: 784, durationMs: 120, delayMs: 150, volume: 0.08 },
      ]
    case 'wrong':
      return [{ frequency: 196, durationMs: 220, volume: 0.09 }]
    case 'doubleJeopardy':
      return [
        { frequency: 330, durationMs: 60, volume: 0.06 },
        { frequency: 440, durationMs: 60, delayMs: 55, volume: 0.07 },
        { frequency: 660, durationMs: 140, delayMs: 110, volume: 0.08 },
      ]
    case 'finalThinkPulse':
      return [{ frequency: 420, durationMs: 35, volume: 0.04 }]
    case 'join':
      return [{ frequency: 660, durationMs: 90 }]
    case 'reveal':
      return [{ frequency: 520, durationMs: 120, volume: 0.06 }]
    case 'win':
      return [{ frequency: 784, durationMs: 180, volume: 0.1 }]
    default:
      return []
  }
}

export function playSoundOnContext(
  ctx: AudioContext,
  kind: JeopardySoundKind,
  muted: boolean,
): void {
  if (muted) return
  const specs = soundScriptFor(kind)
  if (specs.length === 0) return
  playTones(ctx, specs)
}