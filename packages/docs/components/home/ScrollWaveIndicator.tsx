'use client'

import { useEffect, useRef } from 'react'

/**
 * 复刻 orchestrated.nl 首屏底部的“垂直波动呼吸线条指示器”
 * 顶部居中显示小字提示，下方用 2D Canvas 实时绘制带阻尼脉冲与鼠标微扰动的竖直细线。
 */
export function ScrollWaveIndicator({ label = '向下滚动' }: { label?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const SAMPLES = 52
    const HISTORY = 960
    const SPEED = 85
    const DAMPING = 0.8
    const SPREAD = 0.12
    const FLICK_MIN = 2.6
    const FLICK_MAX = 5
    const FLICK_SHORT = 0.22
    const FLICK_LONG = 0.42
    const INTERVAL_MIN = 1.4
    const INTERVAL_MAX = 2.6

    const points = new Float32Array(SAMPLES)
    const wave = new Float32Array(HISTORY)
    let writeIdx = 0
    let simTime = 0
    let nextFlick = 0.45
    let flick = { start: -1, length: 0.3, size: 0, hump: false }
    const hover = { y: 0, offset: 0, velocity: 0, target: 0 }
    let lastClientX: number | null = null

    let w = 0
    let h = 0
    let dpr = 1

    const resize = () => {
      w = canvas.clientWidth
      h = canvas.clientHeight
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.round(w * dpr))
      canvas.height = Math.max(1, Math.round(h * dpr))
    }

    const rand = (min: number, max: number) => min + Math.random() * (max - min)

    const sampleFlick = () => {
      const t = (simTime - flick.start) / flick.length
      if (flick.start < 0 || t >= 1 || t < 0) return 0
      const env = Math.sin(Math.PI * t)
      return flick.size * (flick.hump ? env * env : Math.sin(2 * Math.PI * t) * env)
    }

    const readHistory = (delaySec: number) => {
      const idx = Math.min(writeIdx - 1, writeIdx - 1 - 240 * delaySec)
      if (idx < 0 || idx < writeIdx - HISTORY + 1) return 0
      const f = Math.floor(idx)
      const a = wave[f % HISTORY]
      const b = wave[(f + 1) % HISTORY]
      return a + (b - a) * (idx - f)
    }

    const stepPhysics = (dt: number) => {
      let rem = Math.min(dt, 0.05)
      while (rem > 1e-6) {
        const sub = Math.min(1 / 240, rem)
        simTime += sub
        if (simTime >= nextFlick) {
          flick = {
            start: simTime,
            length: rand(FLICK_SHORT, FLICK_LONG),
            size: rand(FLICK_MIN, FLICK_MAX) * (Math.random() < 0.5 ? -1 : 1),
            hump: Math.random() < 0.35
          }
          nextFlick = simTime + flick.length + rand(INTERVAL_MIN, INTERVAL_MAX)
        }
        wave[writeIdx % HISTORY] = sampleFlick()
        writeIdx += 1

        hover.target *= Math.exp(-sub / 0.08)
        hover.velocity += (220 * (hover.target - hover.offset) - 8 * hover.velocity) * sub
        hover.offset += hover.velocity * sub

        rem -= sub
      }

      const stepY = h / (SAMPLES - 1)
      for (let i = 0; i < SAMPLES; i++) {
        const age = ((SAMPLES - 1 - i) * stepY) / SPEED
        const spread = SPREAD * age
        const raw =
          spread > 1e-4
            ? (readHistory(age - spread) +
                2 * readHistory(age - spread / 2) +
                2 * readHistory(age) +
                2 * readHistory(age + spread / 2) +
                readHistory(age + spread)) /
              8
            : readHistory(age)
        points[i] = raw * Math.exp(-DAMPING * age)
        if (hover.offset !== 0) {
          const dy = i * stepY - hover.y
          const fade = Math.min(1, (SAMPLES - 1 - i) / 8)
          points[i] += hover.offset * Math.exp(-(dy * dy) / (2 * 14 * 14)) * fade
        }
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const prev = lastClientX
      lastClientX = e.clientX
      if (e.pointerType !== 'mouse' || prev === null) return
      const rect = canvas.getBoundingClientRect()
      const dx = Math.abs(e.clientX - (rect.left + rect.width / 2))
      if (dx > 40 || e.clientY < rect.top - 8 || e.clientY > rect.bottom) return
      const falloff = 1 - dx / 40
      hover.y = e.clientY - rect.top
      hover.target = Math.max(-5, Math.min(5, hover.target + (e.clientX - prev) * 0.3 * falloff))
    }

    resize()
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const drawStaticLine = () => {
        resize()
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, w, h)
        ctx.globalAlpha = 0.6
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.25
        ctx.beginPath()
        ctx.moveTo(w / 2, 0)
        ctx.lineTo(w / 2, h)
        ctx.stroke()
      }
      drawStaticLine()
      window.addEventListener('resize', drawStaticLine)
      return () => window.removeEventListener('resize', drawStaticLine)
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })

    let prevTime = performance.now()
    let raf = 0
    let active = false

    const stop = () => {
      active = false
      if (raf) cancelAnimationFrame(raf)
      raf = 0
    }

    const draw = () => {
      raf = 0
      if (!active || document.hidden) return

      const now = performance.now()
      const dt = (now - prevTime) / 1000
      prevTime = now

      const scrollY = window.scrollY
      const fadeProgress = Math.min(1, Math.max(0, scrollY / 180))
      wrap.style.opacity = String(1 - fadeProgress)
      if (scrollY >= 180) {
        stop()
        return
      }

      if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize()
      stepPhysics(dt)

      const cx = w / 2
      const stepY = h / (SAMPLES - 1)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      ctx.globalAlpha = 0.85
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.25
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(cx + points[0], 0)
      for (let i = 1; i < SAMPLES - 1; i++) {
        const mx = cx + (points[i] + points[i + 1]) / 2
        const my = (i + 0.5) * stepY
        ctx.quadraticCurveTo(cx + points[i], i * stepY, mx, my)
      }
      ctx.lineTo(cx + points[SAMPLES - 1], h)
      ctx.stroke()

      raf = requestAnimationFrame(draw)
    }

    const syncPlayback = () => {
      const scrollY = window.scrollY
      const fadeProgress = Math.min(1, Math.max(0, scrollY / 180))
      wrap.style.opacity = String(1 - fadeProgress)

      if (document.hidden || scrollY >= 180) {
        stop()
        return
      }

      if (!active) {
        active = true
        prevTime = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }

    const onResize = () => {
      resize()
      syncPlayback()
    }

    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', syncPlayback, { passive: true })
    document.addEventListener('visibilitychange', syncPlayback)
    syncPlayback()

    return () => {
      stop()
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', syncPlayback)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('visibilitychange', syncPlayback)
    }
  }, [])

  return (
    <div ref={wrapRef} className="pointer-events-none flex flex-col items-center select-none" aria-hidden="true">
      <span className="mb-2 text-[12px] tracking-[0.14em] text-white/45 uppercase">{label}</span>
      <canvas ref={canvasRef} className="block h-11 w-8" />
    </div>
  )
}
