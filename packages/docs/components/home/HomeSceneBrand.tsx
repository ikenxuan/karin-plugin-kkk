'use client'

import { useEffect, useRef } from 'react'

import { KKK_LOGO_PATHS } from '@/lib/kkk-logo'

const WORDMARK_PARTS = ['karin', '-plugin', '-kkk'] as const
const GATHER_OFFSETS = [
  { x: -16, y: -20, delay: 0 },
  { x: -20, y: 18, delay: 45 },
  { x: -24, y: 0, delay: 65 },
  { x: -8, y: 14, delay: 45 },
  { x: 10, y: -16, delay: 90 },
  { x: 24, y: 14, delay: 120 }
] as const

/** 只在整个场景入场完成后挂载，品牌碎片从四周聚合为清晰标识。 */
export function HomeSceneBrand() {
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const fragments = Array.from(rootRef.current?.querySelectorAll<HTMLElement | SVGSVGElement>('[data-brand-fragment]') ?? [])
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let disposed = false

    const animations = fragments.map((fragment, index) => {
      const { x, y, delay } = GATHER_OFFSETS[index]!
      return fragment.animate(
        reducedMotion
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: `translate(${x}px, ${y}px)`, filter: 'blur(10px)' },
              { opacity: 1, transform: 'translate(0px, 0px)', filter: 'blur(0px)' }
            ],
        {
          duration: reducedMotion ? 160 : 1000,
          delay: reducedMotion ? 0 : delay,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          fill: 'both'
        }
      )
    })

    void Promise.all(animations.map((animation) => animation.finished)).then(
      () => {
        if (disposed) return
        // Drop the temporary blur/compositing effects once the wordmark has settled.
        fragments.forEach((fragment) => (fragment.style.opacity = '1'))
        animations.forEach((animation) => animation.cancel())
      },
      () => {}
    )

    return () => {
      disposed = true
      animations.forEach((animation) => animation.cancel())
      fragments.forEach((fragment) => fragment.style.removeProperty('opacity'))
    }
  }, [])

  return (
    <div
      ref={rootRef}
      data-home-brand
      className="pointer-events-none fixed top-[max(1.25rem,env(safe-area-inset-top))] left-[max(1.25rem,env(safe-area-inset-left))] z-30 flex items-center gap-3 text-[#e3e3df] select-none transition-opacity duration-300 sm:top-[max(2rem,env(safe-area-inset-top))] sm:left-[max(2rem,env(safe-area-inset-left))] motion-reduce:transition-none"
    >
      <span className="sr-only">karin-plugin-kkk</span>
      <span className="relative size-7 shrink-0 sm:size-8" aria-hidden="true">
        {KKK_LOGO_PATHS.map((path) => (
          <svg
            key={path}
            data-brand-fragment
            viewBox="0 0 178.23 178.23"
            className="absolute inset-0 size-full overflow-visible fill-current opacity-0"
          >
            <path d={path} />
          </svg>
        ))}
      </span>
      <span className="inline-flex text-base leading-none font-semibold tracking-[-0.025em] sm:text-[18px]" aria-hidden="true">
        {WORDMARK_PARTS.map((part) => (
          <span key={part} data-brand-fragment className="inline-block opacity-0">
            {part}
          </span>
        ))}
      </span>
    </div>
  )
}
