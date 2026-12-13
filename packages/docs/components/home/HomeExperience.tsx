'use client'

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'

import { useScrollLock } from '@/components/lenis-provider'
import {
  clearHomeAssetRequestCache,
  createHomeLoadProgress,
  hideHomeScrollbar,
  preloadHomeWorldAssets,
  resetHomeScrollOnEntry
} from '@/lib/home-loading'
import type { HomeCursorMode, HomeLoadProgress } from '@/lib/home-loading'

import { HomeLoadingScreen } from './HomeLoadingScreen'

const HomeLoadingContext = createContext<HomeLoadProgress | undefined>(undefined)
const HomeLoadingStateContext = createContext(false)
const HomeCursorContext = createContext<HomeCursorMode>('system')

export const useHomeLoadProgress = () => useContext(HomeLoadingContext)
export const useHomeLoading = () => useContext(HomeLoadingStateContext)
export const useHomeCursorMode = () => useContext(HomeCursorContext)

export function HomeExperience({ children }: { children: ReactNode }) {
  const scrollLock = useScrollLock()
  const [progress] = useState(() => createHomeLoadProgress({ waitForGallery: true, waitForContent: true }))
  const [loading, setLoading] = useState(true)
  const assetPreloadRef = useRef<{ controller?: AbortController; cancelTimer?: ReturnType<typeof setTimeout> }>({})
  const interaction = useSyncExternalStore(progress.subscribe, progress.getInteractionSnapshot, progress.getInteractionSnapshot)
  const scrollLocked = loading && !interaction.logoInteractive
  const finishLoading = useCallback(() => setLoading(false), [])

  useLayoutEffect(() => resetHomeScrollOnEntry(window.location.pathname, window.history, (x, y) => window.scrollTo(x, y)), [])

  useLayoutEffect(() => {
    const preload = assetPreloadRef.current
    if (preload.cancelTimer) clearTimeout(preload.cancelTimer)
    if (!preload.controller || preload.controller.signal.aborted) {
      const controller = new AbortController()
      preload.controller = controller
      void preloadHomeWorldAssets(progress, controller.signal).catch(() => {})
    }

    return () => {
      const controller = preload.controller
      preload.cancelTimer = setTimeout(() => {
        if (preload.controller !== controller) return
        controller?.abort()
        clearHomeAssetRequestCache()
        preload.controller = undefined
        preload.cancelTimer = undefined
      }, 0)
    }
  }, [progress])

  useEffect(() => hideHomeScrollbar(document.documentElement.style), [])

  useEffect(() => {
    if (!scrollLocked) return
    const releaseScrollLock = scrollLock?.acquire()
    const root = document.documentElement
    const previousOverflow = root.style.overflow
    const previousGutter = root.style.scrollbarGutter
    // Keep the scrollbar's space while locking scroll, so the prepared scene never changes width at reveal.
    root.style.scrollbarGutter = 'stable'
    root.style.overflow = 'hidden'
    const preventScroll = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const preventScrollKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) preventScroll(event)
    }
    window.addEventListener('wheel', preventScroll, { capture: true, passive: false })
    window.addEventListener('touchmove', preventScroll, { capture: true, passive: false })
    window.addEventListener('keydown', preventScrollKey, true)
    return () => {
      root.style.overflow = previousOverflow
      root.style.scrollbarGutter = previousGutter
      window.removeEventListener('wheel', preventScroll, true)
      window.removeEventListener('touchmove', preventScroll, true)
      window.removeEventListener('keydown', preventScrollKey, true)
      releaseScrollLock?.()
    }
  }, [scrollLocked, scrollLock])

  return (
    <HomeLoadingContext value={progress}>
      <HomeLoadingStateContext value={loading}>
        <HomeCursorContext value={interaction.cursor}>
          <div data-home-content inert={scrollLocked} aria-busy={loading}>
            {children}
          </div>
        </HomeCursorContext>
      </HomeLoadingStateContext>
      {loading && <HomeLoadingScreen progress={progress} onComplete={finishLoading} />}
      <p role="status" className="sr-only">
        {loading ? '正在载入首页' : '首页已就绪'}
      </p>
    </HomeLoadingContext>
  )
}
