let audioContext: AudioContext | null = null
let unlocked = false

export function unlockJeopardyAudio(): void {
  if (unlocked) return
  try {
    audioContext = audioContext ?? new AudioContext()
    void audioContext.resume()
    unlocked = true
  } catch {
    /* Web Audio unavailable */
  }
}

function tone(frequency: number, durationMs: number, volume = 0.08): void {
  if (!audioContext || !unlocked) return
  const osc = audioContext.createOscillator()
  const gain = audioContext.createGain()
  osc.type = 'sine'
  osc.frequency.value = frequency
  gain.gain.value = volume
  osc.connect(gain)
  gain.connect(audioContext.destination)
  const now = audioContext.currentTime
  osc.start(now)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000)
  osc.stop(now + durationMs / 1000 + 0.02)
}

export function playJeopardySound(kind: 'join' | 'reveal' | 'win', muted: boolean): void {
  if (muted) return
  unlockJeopardyAudio()
  if (kind === 'join') tone(660, 90)
  else if (kind === 'reveal') tone(520, 120, 0.06)
  else tone(784, 180, 0.1)
}