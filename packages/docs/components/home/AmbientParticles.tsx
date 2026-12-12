'use client'

import type { CSSProperties } from 'react'

const COLORS = ['255,185,155', '175,139,255', '120,195,230', '255,226,205']

const particles = Array.from({ length: 104 }, (_, index) => {
  const seed = (value: number) => {
    const result = Math.sin((index + 1) * (value * 127.1 + 311.7)) * 43758.5453
    return result - Math.floor(result)
  }
  const color = COLORS[Math.floor(seed(7) * COLORS.length)]!
  const radius = 0.7 + seed(6) * 1.5

  return {
    key: index,
    left: `${(seed(1) * 100).toFixed(2)}%`,
    top: `${(seed(2) * 100).toFixed(2)}%`,
    size: `${radius.toFixed(2)}px`,
    color: `rgb(${color})`,
    glow: `0 0 ${(radius * (3.2 + seed(3) * 2.8)).toFixed(1)}px rgba(${color}, 0.58)`,
    delay: `-${(seed(4) * 6).toFixed(2)}s`,
    duration: `${(3.4 + seed(5) * 4.2).toFixed(2)}s`,
    sparkle: seed(6) > 0.91,
    twinkle: seed(8) > 0.61
  }
})

/** 轻量常驻星尘：静态定位 + 合成层透明度微闪，不逐帧重绘整屏 Canvas。 */
export function AmbientParticles() {
  return (
    <div className="pointer-events-none fixed inset-0 z-[1] overflow-hidden opacity-80 mix-blend-screen" aria-hidden="true">
      {particles.map((particle) => (
        <span
          key={particle.key}
          data-particle="star"
          className={`absolute block rounded-full ${particle.twinkle ? 'animate-pulse motion-reduce:animate-none' : 'opacity-65'}`}
          style={
            {
              left: particle.left,
              top: particle.top,
              width: particle.size,
              height: particle.size,
              backgroundColor: particle.color,
              boxShadow: particle.glow,
              animationDelay: particle.delay,
              animationDuration: particle.duration
            } as CSSProperties
          }
        >
          {particle.sparkle && (
            <span className="absolute left-1/2 top-1/2 block h-px w-[5px] -translate-x-1/2 -translate-y-1/2 bg-current opacity-70" />
          )}
        </span>
      ))}
    </div>
  )
}
