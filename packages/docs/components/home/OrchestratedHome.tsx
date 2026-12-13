'use client'

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { useScrollSource } from '@/components/lenis-provider'
import { createHomeLayoutRefreshScheduler } from '@/lib/home-gallery-presentation'
import { canLoadHomeSceneModules, waitForHomeDrawing } from '@/lib/home-loading'
import { getHomeWorldScrollState } from '@/lib/home-world-scroll'
import { createScrollReader } from '@/lib/scroll-source'

import { AboutSection } from './AboutSection'
import { AmbientParticles } from './AmbientParticles'
import { BottomSpacerSection } from './BottomSpacerSection'
import { CasesGallerySection } from './CasesGallerySection'
import { CollaborationsSection } from './CollaborationsSection'
import { CustomCursor } from './CustomCursor'
import { useHomeCursorMode, useHomeLoading, useHomeLoadProgress } from './HomeExperience'
import { HomeSceneBrand } from './HomeSceneBrand'
import { ScrollWaveIndicator } from './ScrollWaveIndicator'

function UnavailableWorld({ onFallback }: { onFallback?: () => void }) {
  useEffect(() => onFallback?.(), [onFallback])
  return null
}

const subscribeWithoutHomeProgress = () => () => {}

const HeroWorldCanvas = dynamic(() => import('./HeroWorldCanvas').then((module) => module.HeroWorldCanvas).catch(() => UnavailableWorld), {
  ssr: false
})
const HomeGalleryCanvas = dynamic(
  () => import('./HomeGalleryCanvas').then((module) => module.HomeGalleryCanvas).catch(() => UnavailableGallery),
  { ssr: false }
)

function UnavailableGallery() {
  const loadProgress = useHomeLoadProgress()
  useEffect(() => loadProgress?.galleryPrepared(1), [loadProgress])
  return null
}

gsap.registerPlugin(ScrollTrigger)

/** One continuous scene, with the reference's introduction and case gallery travelling over the terrain. */
export function OrchestratedHome() {
  const scrollSource = useScrollSource()
  const loadProgress = useHomeLoadProgress()
  const loading = useHomeLoading()
  const cursorMode = useHomeCursorMode()
  const getCanLoadScenes = useCallback(() => canLoadHomeSceneModules(loadProgress), [loadProgress])
  const canLoadScenes = useSyncExternalStore(loadProgress?.subscribe ?? subscribeWithoutHomeProgress, getCanLoadScenes, getCanLoadScenes)
  const spacerRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const scrollIndicatorRef = useRef<HTMLDivElement>(null)
  const fallbackRef = useRef<HTMLDivElement>(null)
  const transitionProgressRef = useRef(0)
  const journeyProgressRef = useRef(0)
  const heroVisibleRef = useRef(true)
  const [webglFallback, setWebglFallback] = useState(false)

  useEffect(() => {
    if (loading) return
    const visible = heroVisibleRef.current
    const opacity = visible ? '1' : '0'
    const brand = mainRef.current?.querySelector<HTMLElement>('[data-home-brand]')
    if (brand) {
      brand.style.opacity = opacity
      brand.setAttribute('aria-hidden', String(!visible))
    }
    if (scrollIndicatorRef.current) scrollIndicatorRef.current.style.opacity = opacity
  }, [loading])

  useEffect(() => {
    const root = mainRef.current
    if (!root) return
    const controller = new AbortController()
    let disposed = false
    let cleanup: (() => void) | undefined
    // Prepare SplitText and its measured layout behind the settled fourth shot,
    // not during the user's first wheel input after the cover has disappeared.
    const homeContentMotion = import('@/lib/home-content-motion')
    void homeContentMotion.catch(() => {})
    void waitForHomeDrawing(loadProgress, controller.signal)
      .then(() => Promise.all([homeContentMotion, document.fonts.ready]))
      .then(([module]) => {
        if (disposed) return
        cleanup = module.createHomeContentMotion(root, scrollSource, () => loadProgress?.getInteractionSnapshot().logoInteractive ?? true)
        root.dataset.homeMotionReady = 'true'
        loadProgress?.contentPrepared()
      })
      .catch((reason: unknown) => {
        if (disposed) return
        root.dataset.homeMotionError = reason instanceof Error ? reason.message : 'module load failed'
        // Keep native copy available if the optional motion module cannot load.
        loadProgress?.contentPrepared()
      })
    return () => {
      disposed = true
      controller.abort()
      cleanup?.()
    }
  }, [loadProgress, scrollSource])

  // ScrollTrigger owns refreshed ranges; Lenis supplies continuous positions before each WebGL frame.
  useEffect(() => {
    const spacer = spacerRef.current
    if (!spacer) return
    const readScroll = createScrollReader(scrollSource)
    let disposed = false
    let heroSpan = spacer.offsetHeight
    let previousWorldRange = { start: 0, end: 0, heroSpan }
    let worldJourneyAnchor: { scroll: number; journey: number } | undefined
    const updateWorld = (self: ScrollTrigger) => {
      const nativeScroll = self.scroll()
      const position = readScroll()
      const state = getHomeWorldScrollState(position, self.start, heroSpan, self.end, worldJourneyAnchor)
      transitionProgressRef.current = state.transition
      journeyProgressRef.current = state.journey
      // On browser scroll restoration, Lenis can briefly publish its initial 0 before it synchronises.
      // Keep chrome aligned with the actual viewport during that handoff; the 3D path remains Lenis-driven.
      const visibleTransition = Math.max(state.transition, Math.max(0, Math.min(1, (nativeScroll - self.start) / Math.max(1, heroSpan))))
      const nextHeroVisible = visibleTransition < 0.42
      if (heroVisibleRef.current !== nextHeroVisible) {
        heroVisibleRef.current = nextHeroVisible
        const opacity = nextHeroVisible ? '1' : '0'
        const brand = mainRef.current?.querySelector<HTMLElement>('[data-home-brand]')
        if (brand) {
          brand.style.opacity = opacity
          brand.setAttribute('aria-hidden', String(!nextHeroVisible))
        }
        if (scrollIndicatorRef.current) scrollIndicatorRef.current.style.opacity = opacity
      }
    }
    let unsubscribeScroll: (() => void) | undefined
    const layoutRefresh = createHomeLayoutRefreshScheduler(() => {
      if (!disposed) ScrollTrigger.refresh()
    })
    const refreshLayout = () => layoutRefresh.request()
    const context = gsap.context(() => {
      const worldTrigger = ScrollTrigger.create({
        id: 'home-world-journey',
        trigger: spacer,
        start: 'top bottom',
        end: 'max',
        onUpdate: updateWorld,
        onRefresh: (self) => {
          const nextHeroSpan = spacer.offsetHeight
          const position = readScroll()
          if (
            previousWorldRange.end > 0 &&
            (Math.abs(self.start - previousWorldRange.start) > 1 ||
              Math.abs(self.end - previousWorldRange.end) > 1 ||
              Math.abs(nextHeroSpan - previousWorldRange.heroSpan) > 1)
          ) {
            const previous = getHomeWorldScrollState(
              position,
              previousWorldRange.start,
              previousWorldRange.heroSpan,
              previousWorldRange.end,
              worldJourneyAnchor
            )
            worldJourneyAnchor = position > self.start ? { scroll: position, journey: previous.journey } : undefined
          }
          heroSpan = nextHeroSpan
          previousWorldRange = { start: self.start, end: self.end, heroSpan }
          updateWorld(self)
        }
      })
      unsubscribeScroll = scrollSource?.subscribe(() => {
        layoutRefresh.noteScroll()
        updateWorld(worldTrigger)
      })
      window.addEventListener('home-gallery-layout-change', refreshLayout)
      if (fallbackRef.current) {
        gsap.to(fallbackRef.current, {
          opacity: 0,
          ease: 'none',
          scrollTrigger: { trigger: spacer, start: 'top bottom', end: 'bottom bottom', scrub: true, invalidateOnRefresh: true }
        })
      }
    })
    ScrollTrigger.refresh()
    void document.fonts.ready.then(() => {
      if (!disposed) ScrollTrigger.refresh()
    })
    return () => {
      disposed = true
      layoutRefresh.cancel()
      unsubscribeScroll?.()
      window.removeEventListener('home-gallery-layout-change', refreshLayout)
      context.revert()
    }
  }, [scrollSource, webglFallback])

  const handleFallback = useCallback(() => setWebglFallback(true), [])

  useEffect(() => {
    if (!webglFallback) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => loadProgress?.fallbackReady())
    })
    return () => cancelAnimationFrame(frame)
  }, [loadProgress, webglFallback])

  return (
    <main
      ref={mainRef}
      aria-label="karin-plugin-kkk 交互式介绍"
      data-home-cursor-scope
      data-home-cursor-active={cursorMode !== 'system'}
      className="relative isolate min-h-screen w-full bg-[#0a0a0a] text-white data-[home-cursor-active=true]:cursor-none data-[home-cursor-active=true]:[&_a]:cursor-none data-[home-cursor-active=true]:[&_button]:cursor-none data-[home-cursor-active=true]:[&_[role=button]]:cursor-none"
    >
      <CustomCursor active={cursorMode === 'custom'} />
      {canLoadScenes && <HomeGalleryCanvas rootRef={mainRef} />}
      <a href="#content" className="fixed left-5 top-5 z-50 -translate-y-24 rounded bg-white px-4 py-2 text-black focus:translate-y-0">
        跳到项目介绍
      </a>
      {!loading && <HomeSceneBrand />}
      {canLoadScenes && !webglFallback ? (
        <HeroWorldCanvas
          transitionProgressRef={transitionProgressRef}
          journeyProgressRef={journeyProgressRef}
          onFallback={handleFallback}
          loadProgress={loadProgress}
        />
      ) : webglFallback ? (
        <div
          ref={fallbackRef}
          className="pointer-events-none fixed inset-0 z-0"
          style={{
            background: 'radial-gradient(60% 50% at 50% 42%, rgba(255,189,158,0.22), rgba(50,95,134,0.16) 45%, #0a0a0a 100%)'
          }}
          aria-hidden="true"
        >
          <AmbientParticles />
        </div>
      ) : null}

      <div className="h-[100svh]" aria-hidden="true">
        <div
          ref={scrollIndicatorRef}
          className="pointer-events-none fixed bottom-0 left-1/2 z-20 -translate-x-1/2"
          style={{ opacity: loading ? 0 : 1 }}
        >
          <ScrollWaveIndicator label="向下探索" />
        </div>
      </div>
      <div ref={spacerRef} className="h-[100vh]" aria-hidden="true" />
      <AboutSection />
      <CollaborationsSection />
      <CasesGallerySection />
      <BottomSpacerSection />
    </main>
  )
}
