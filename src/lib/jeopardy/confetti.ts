/** Zero-dependency canvas confetti burst; skipped when prefers-reduced-motion. */
export function burstConfetti(durationMs = 2400): void {
  if (typeof window === 'undefined') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.className = 'pointer-events-none fixed inset-0 z-[80]'
  canvas.width = window.innerWidth
  canvas.height = window.innerHeight
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    return
  }
  const colors = ['#f59e0b', '#22c55e', '#3b82f6', '#e11d48', '#a855f7']
  const particles = Array.from({ length: 120 }, () => ({
    x: canvas.width * 0.5 + (Math.random() - 0.5) * 80,
    y: canvas.height * 0.35,
    vx: (Math.random() - 0.5) * 8,
    vy: Math.random() * -10 - 4,
    r: Math.random() * 4 + 2,
    color: colors[Math.floor(Math.random() * colors.length)]!,
    life: Math.random() * 0.6 + 0.4,
  }))
  const start = performance.now()
  const tick = (now: number) => {
    const elapsed = now - start
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const p of particles) {
      p.vy += 0.18
      p.x += p.vx
      p.y += p.vy
      p.life -= 0.008
      if (p.life <= 0) continue
      ctx.globalAlpha = Math.max(p.life, 0)
      ctx.fillStyle = p.color
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fill()
    }
    if (elapsed < durationMs) {
      requestAnimationFrame(tick)
    } else {
      canvas.remove()
    }
  }
  requestAnimationFrame(tick)
}