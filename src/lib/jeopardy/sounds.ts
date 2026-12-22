import {
  playSoundOnContext,
  type JeopardySoundKind,
} from './soundEngine.ts'

let audioContext: AudioContext | null = null
let unlocked = false
let thinkPulseTimer: ReturnType<typeof setInterval> | null = null

export type { JeopardySoundKind }

export function unlockJeopardyAudio(): void {
  if (unlocked) return
  try {
    if (typeof globalThis.AudioContext === 'undefined') return
    audioContext = audioContext ?? new AudioContext()
    void audioContext.resume()
    unlocked = true
  } catch {
    /* Web Audio unavailable */
  }
}

function withContext(run: (ctx: AudioContext) => void): void {
  try {
    if (!audioContext || !unlocked) return
    run(audioContext)
  } catch {
    /* synthesis must never throw */
  }
}

export function playJeopardySound(kind: JeopardySoundKind, muted: boolean): void {
  if (muted) return
  unlockJeopardyAudio()
  withContext((ctx) => playSoundOnContext(ctx, kind, muted))
}

/** Legacy alias mapping for older call sites. */
export function playJeopardySoundLegacy(
  kind: 'join' | 'reveal' | 'win',
  muted: boolean,
): void {
  playJeopardySound(kind, muted)
}

export function stopFinalThinkPulse(): void {
  if (thinkPulseTimer != null) {
    clearInterval(thinkPulseTimer)
    thinkPulseTimer = null
  }
}

export function startFinalThinkPulse(muted: boolean): void {
  stopFinalThinkPulse()
  if (muted) return
  unlockJeopardyAudio()
  thinkPulseTimer = setInterval(() => {
    playJeopardySound('finalThinkPulse', muted)
  }, 900)
}