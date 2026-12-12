'use client'

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { createContext, useContext, useEffect, useState } from 'react'

import { easeHomeScroll } from '@/lib/home-gallery-presentation'
import { createScrollLock } from '@/lib/scroll-lock'
import { createScrollSource } from '@/lib/scroll-source'

gsap.registerPlugin(ScrollTrigger)

const ScrollSourceContext = createContext<ReturnType<typeof createScrollSource> | null>(null)
const ScrollLockContext = createContext<ReturnType<typeof createScrollLock> | null>(null)

export const useScrollSource = () => useContext(ScrollSourceContext)
export const useScrollLock = () => useContext(ScrollLockContext)

export function LenisProvider({ children }: { children: React.ReactNode }) {
  const [scrollSource] = useState(createScrollSource)
  const [scrollLock] = useState(createScrollLock)

  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.2,
      easing: easeHomeScroll,
      smoothWheel: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      touchMultiplier: 2
    })
    const disconnectLock = scrollLock.connect(lenis)

    const updateScroll = (instance: Lenis) => {
      // Keep Lenis's subpixel position: the browser may round window.scrollY to whole pixels.
      scrollSource.publish(instance.scroll)
      ScrollTrigger.update()
    }
    lenis.on('scroll', updateScroll)
    updateScroll(lenis)
    // Keep GSAP's default lag smoothing: after a busy frame, Lenis must not fast-forward the scroll to its target.
    // Drive Lenis and ScrollTrigger from the same clock so the world and gallery consume the same scroll sample.
    const raf = (time: number) => lenis.raf(time * 1000)
    gsap.ticker.add(raf)

    return () => {
      gsap.ticker.remove(raf)
      disconnectLock()
      lenis.off('scroll', updateScroll)
      lenis.destroy()
    }
  }, [scrollLock, scrollSource])

  return (
    <ScrollLockContext value={scrollLock}>
      <ScrollSourceContext.Provider value={scrollSource}>{children}</ScrollSourceContext.Provider>
    </ScrollLockContext>
  )
}
