'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { useScrollSource } from '@/components/lenis-provider'
import type { KtrTemplateRoute } from '@/lib/home-data'
import {
  getHomeGalleryFrameCornerRadius,
  getHomeGalleryHoverScrollOffset,
  getHomeGalleryPanelWidth,
  getHomeGalleryScrollView,
  getHomeGalleryStickyOffset,
  getHomeGalleryReadingTravel,
  scheduleHomeGalleryLayoutChange,
  type HomeGalleryPanelRole
} from '@/lib/home-gallery-presentation'
import {
  evictKtrTemplateMarkup,
  getHomeTemplatePreloadRootMargin,
  getHomeTemplateStylesheet,
  loadKtrTemplateMarkup,
  preloadKtrTemplateMarkup
} from '@/lib/home-ktr-document'
import {
  getHomeTemplateComposedOffset,
  getHomeTemplateFocusView,
  getHomeTemplateInteractionTarget,
  getHomeTemplatePointerProgress,
  getHomeTemplateReadingProgress,
  shouldResumeHomeTemplatePageReading
} from '@/lib/home-template-focus'
import { createScrollReader } from '@/lib/scroll-source'

import { useHomeLoadProgress } from './HomeExperience'

interface KtrTemplatePreviewProps {
  template: KtrTemplateRoute
  theme?: 'light' | 'dark'
  className?: string
  aspectRatio?: number
  fullLength?: boolean
  label?: string
  focusText?: string
  focusPosition?: number
  focusZoom?: number
  scrubOnHover?: boolean
  scrollWithPage?: boolean
  preload?: boolean
  mobilePanelActive?: boolean
}

const NATURAL_TEMPLATE_WIDTH = 1440
const subscribeNoop = () => () => {}
const readySnapshot = () => true
const serverSnapshot = () => false

interface HomeTemplateFocusMotion {
  x: number
  current: number
  target: number
  scale: number
  base: number
  min: number
  max: number
  pageOffset: number
  maxOffset: number
  lastTime: number
  frame: number
  screenTop: number
  screenLeft: number
  screenWidth: number
  screenHeight: number
}

function applyHomeTemplateFocusTransform(content: HTMLElement | null, motion: HomeTemplateFocusMotion) {
  if (!content) return
  const y = getHomeTemplateComposedOffset({
    baseOffset: motion.base,
    pageOffset: motion.pageOffset,
    interactionOffset: motion.current,
    maxOffset: motion.maxOffset
  })
  content.style.transform = `translate(${-motion.x}px,${-y}px)`
}

function getTextCenter(document: Document, root: Element, text: string) {
  const walker = document.createTreeWalker(root, document.defaultView?.NodeFilter.SHOW_TEXT ?? 4)
  let node = walker.nextNode()

  while (node) {
    const index = node.textContent?.indexOf(text) ?? -1
    if (index >= 0) {
      const range = document.createRange()
      range.setStart(node, index)
      range.setEnd(node, index + text.length)
      const rect = range.getBoundingClientRect()
      range.selectNodeContents(node)
      const line = range.getBoundingClientRect()
      const bounds = root.getBoundingClientRect()
      return { x: line.left + line.width / 2 - bounds.left, y: rect.top + rect.height / 2 - bounds.top }
    }
    node = walker.nextNode()
  }

  return undefined
}

/** 按原生 KTR 1440px 画布渲染真实 React 模板，只对视窗做合成缩放。 */
export function KtrTemplatePreview({
  template,
  theme = 'dark',
  className = '',
  aspectRatio = 0.72,
  fullLength = false,
  label,
  focusText,
  focusPosition = 0.5,
  focusZoom = 1,
  scrubOnHover = false,
  scrollWithPage = false,
  preload = false,
  mobilePanelActive = true
}: KtrTemplatePreviewProps) {
  const scrollSource = useScrollSource()
  const loadProgress = useHomeLoadProgress()
  const drawingComplete = useSyncExternalStore(
    loadProgress?.subscribe ?? subscribeNoop,
    loadProgress?.isDrawingComplete ?? readySnapshot,
    serverSnapshot
  )
  const viewportRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const focusContentRef = useRef<HTMLElement | null>(null)
  const focusMotionRef = useRef<HomeTemplateFocusMotion>({
    x: 0,
    current: 0,
    target: 0,
    scale: 1,
    base: 0,
    min: 0,
    max: 0,
    pageOffset: 0,
    maxOffset: 0,
    lastTime: 0,
    frame: 0,
    screenTop: 0,
    screenLeft: 0,
    screenWidth: 0,
    screenHeight: 0
  })
  const [result, setResult] = useState<{ key: string; html?: string; error?: string }>()
  const [retryCount, setRetryCount] = useState(0)
  const [observedInView, setInView] = useState(fullLength)
  const inView = observedInView || (preload && drawingComplete)

  const key = `${template.route}:${theme}:${retryCount}`
  const html = result?.key === key ? result.html : undefined
  const error = result?.key === key ? result.error : undefined

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || inView) return
    if (preload) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setInView(true)
          observer.disconnect()
        }
      },
      { rootMargin: getHomeTemplatePreloadRootMargin(window.innerHeight) }
    )
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [inView, preload])

  useEffect(() => {
    let mounted = true

    if (!inView && !preload) return

    // Download during the drawings, but do not mount/layout an iframe until they settle.
    // The shared markup promise is reused when inView switches on after drawingComplete.
    const pending = inView ? loadKtrTemplateMarkup(template.route, theme) : preloadKtrTemplateMarkup(template.route, theme)
    void pending
      .then((markup) => {
        if (mounted && inView) setResult({ key, html: markup })
      })
      .catch((reason: unknown) => {
        if (mounted && inView) setResult({ key, error: reason instanceof Error ? reason.message : 'KTR 模板加载失败' })
      })

    return () => {
      mounted = false
    }
  }, [inView, key, preload, template.route, theme])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !error) return
    viewport.dataset.homeGalleryTemplateError = error
    viewport.dispatchEvent(new CustomEvent('home-ktr-ready', { bubbles: true }))
    return () => {
      delete viewport.dataset.homeGalleryTemplateError
    }
  }, [error])

  useEffect(() => {
    const viewport = viewportRef.current
    const frame = frameRef.current
    const focusMotion = focusMotionRef.current
    if (!viewport || !frame || !html) return

    let templateRoot: Element | null = null
    let disposed = false
    let fontsReady = false
    let initialFocusApplied = false
    let initialFocusFrame = 0
    let measureFrame = 0
    let pageWindow: { top: number; travel: number; maxOffset: number; viewportHeight: number; frameOffset: number } | undefined
    const scroll = createScrollReader(scrollSource)
    const galleryFrame = viewport.closest<HTMLElement>('[data-home-gallery-frame], [data-home-gallery-focus-frame]')
    const applyPageScroll = () => {
      if (!pageWindow || !focusContentRef.current) return
      const scrollY = scroll()
      const { progress } = getHomeGalleryScrollView({
        scrollY,
        frameTop: pageWindow.top,
        frameHeight: 0,
        viewportHeight: pageWindow.viewportHeight,
        scrollRange: 1,
        scrollTravel: pageWindow.travel
      })
      focusMotion.pageOffset = progress * pageWindow.maxOffset
      focusMotion.screenTop =
        pageWindow.top +
        pageWindow.frameOffset -
        scrollY +
        getHomeGalleryStickyOffset({
          scrollY,
          frameTop: pageWindow.top,
          viewportHeight: pageWindow.viewportHeight,
          scrollTravel: pageWindow.travel
        })
      applyHomeTemplateFocusTransform(focusContentRef.current, focusMotion)
      viewport.dispatchEvent(new Event('home-template-position'))
    }
    const refreshPageWindow = () => {
      if (!scrollWithPage || fullLength) return
      const track = viewport.closest<HTMLElement>('[data-home-case-card]')
      const sticky = viewport.closest<HTMLElement>('[data-home-gallery-sticky]')
      if (!track || !sticky) {
        pageWindow = undefined
        return
      }

      let top = 0
      let current: HTMLElement | null = track
      while (current) {
        top += current.offsetTop
        current = current.offsetParent as HTMLElement | null
      }
      const hitBounds = (galleryFrame ?? viewport).getBoundingClientRect()
      focusMotion.screenLeft = hitBounds.left
      focusMotion.screenWidth = hitBounds.width
      focusMotion.screenHeight = hitBounds.height
      pageWindow = {
        top,
        travel: Math.max(0, track.offsetHeight - sticky.offsetHeight),
        maxOffset: focusMotion.maxOffset,
        viewportHeight: window.innerHeight,
        frameOffset: hitBounds.top - sticky.getBoundingClientRect().top
      }
      applyPageScroll()
    }
    const measure = () => {
      if (!templateRoot || disposed) return
      const width = templateRoot.getBoundingClientRect().width || NATURAL_TEMPLATE_WIDTH
      const height = Math.ceil(templateRoot.getBoundingClientRect().height)
      const stage = viewport.closest<HTMLElement>('[data-home-case-stage]')
      const previewWidth =
        viewport.clientWidth ||
        (galleryFrame && stage
          ? getHomeGalleryPanelWidth({
              stageWidth: stage.getBoundingClientRect().width,
              viewportHeight: window.innerHeight,
              ratio: Number(galleryFrame.dataset.ratio) || aspectRatio,
              role: (galleryFrame.dataset.homeTemplatePanel as HomeGalleryPanelRole) || 'primary',
              panelCount: Number(stage.dataset.homePanelCount) || 1,
              desktop: window.matchMedia('(min-width: 768px)').matches
            })
          : NATURAL_TEMPLATE_WIDTH)
      const previewHeight = viewport.clientHeight || previewWidth / Math.max(aspectRatio, 0.01)
      const cornerRadius = `${getHomeGalleryFrameCornerRadius(previewWidth)}px`
      viewport.style.borderRadius = cornerRadius
      if (galleryFrame) galleryFrame.style.borderRadius = cornerRadius
      if (fontsReady) viewport.dataset.homeGalleryTemplateHeight = String(Math.ceil((height * NATURAL_TEMPLATE_WIDTH) / width))
      const target = focusText ? getTextCenter(frame.contentDocument!, templateRoot, focusText) : undefined
      const {
        scale,
        x,
        y: focusOffset,
        visibleHeight
      } = getHomeTemplateFocusView({
        rootWidth: width,
        rootHeight: height,
        viewportWidth: previewWidth,
        viewportHeight: previewHeight,
        targetX: fullLength ? undefined : target?.x,
        targetY: fullLength ? undefined : target?.y,
        targetPosition: focusPosition,
        zoom: fullLength ? 1 : focusZoom
      })
      const maxOffset = Math.max(0, height - visibleHeight)
      const travel = Math.min(visibleHeight * 0.7, maxOffset)
      cancelAnimationFrame(focusMotion.frame)
      focusMotion.frame = 0
      if (galleryFrame) delete galleryFrame.dataset.homeGalleryFocusOffset
      focusMotion.x = x
      focusMotion.scale = scale
      focusMotion.base = focusOffset
      focusMotion.current = 0
      focusMotion.target = 0
      focusMotion.pageOffset = 0
      focusMotion.maxOffset = maxOffset
      focusMotion.min = scrollWithPage ? -maxOffset : Math.max(0, focusOffset - travel / 2) - focusOffset
      focusMotion.max = scrollWithPage ? maxOffset : Math.min(maxOffset, focusOffset + travel / 2) - focusOffset
      focusMotion.lastTime = 0
      const hitBounds = (galleryFrame ?? viewport).getBoundingClientRect()
      focusMotion.screenTop = hitBounds.top
      focusMotion.screenLeft = hitBounds.left
      focusMotion.screenWidth = hitBounds.width
      focusMotion.screenHeight = hitBounds.height
      // Keep the sandbox viewport as tall as the untouched KTR root: shortening the iframe
      // here clipped the document and produced a top-only texture when DOM fallback was used.
      frame.style.height = `${height}px`
      frame.style.transform = `scale(${scale})`
      applyHomeTemplateFocusTransform(focusContentRef.current, focusMotion)
      if (scrollWithPage && !fullLength) {
        const track = viewport.closest<HTMLElement>('[data-home-case-card]')
        const sticky = viewport.closest<HTMLElement>('[data-home-gallery-sticky]')
        if (track && sticky) {
          const measuredTravel = getHomeGalleryReadingTravel(height, visibleHeight, scale)
          // Replace the estimate after the real KTR root and fonts are measured. Keeping Math.max here
          // leaves stale overestimates in the document and makes short templates scroll through blank space.
          const readingTravel = measuredTravel
          const nextTravel = `${readingTravel}px`
          const nextStickyHeight = `${sticky.offsetHeight}px`
          const layoutChanged =
            track.style.getPropertyValue('--home-read-travel') !== nextTravel ||
            track.style.getPropertyValue('--home-sticky-height') !== nextStickyHeight
          track.style.setProperty('--home-read-travel', nextTravel)
          track.style.setProperty('--home-sticky-height', nextStickyHeight)
          refreshPageWindow()
          if (layoutChanged) scheduleHomeGalleryLayoutChange()
        }
      }
      if (fullLength) viewport.style.height = `${Math.ceil(height * scale)}px`
      if (fontsReady) viewport.dispatchEvent(new CustomEvent('home-ktr-ready', { bubbles: true }))
      if (fullLength && target !== undefined && !initialFocusApplied) {
        initialFocusApplied = true
        initialFocusFrame = requestAnimationFrame(() => {
          const scroller = viewport.closest<HTMLElement>('[data-home-template-detail-scroll]')
          if (!scroller || disposed) return
          scroller.scrollTo({
            top:
              scroller.scrollTop +
              viewport.getBoundingClientRect().top -
              scroller.getBoundingClientRect().top +
              target.y * scale -
              scroller.clientHeight * 0.35,
            behavior: 'instant'
          })
        })
      }
    }
    const requestMeasure = () => {
      cancelAnimationFrame(measureFrame)
      measureFrame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(requestMeasure)
    const panelSelection = new MutationObserver(requestMeasure)
    if (galleryFrame?.hasAttribute('data-mobile-active')) {
      panelSelection.observe(galleryFrame, { attributes: true, attributeFilter: ['data-mobile-active'] })
    }
    const onLoad = () => {
      const frameDocument = frame.contentDocument
      if (!frameDocument || frameDocument.readyState !== 'complete') return
      if (templateRoot) observer.unobserve(templateRoot)
      focusContentRef.current = frameDocument.getElementById('container')
      templateRoot = frameDocument.querySelector('#container > :first-child')
      if (!templateRoot) return
      fontsReady = false
      observer.observe(templateRoot)
      void frameDocument.fonts.ready.then(() => {
        if (disposed || frame.contentDocument !== frameDocument) return
        fontsReady = true
        requestMeasure()
      })
    }
    observer.observe(viewport)
    const stage = viewport.closest<HTMLElement>('[data-home-case-stage]')
    if (stage) observer.observe(stage)
    frame.addEventListener('load', onLoad)
    const unsubscribeScroll = scrollWithPage ? scrollSource?.subscribe(applyPageScroll) : undefined
    if (scrollWithPage && !scrollSource) window.addEventListener('scroll', applyPageScroll, { passive: true })
    if (scrollWithPage && !fullLength) window.addEventListener('home-gallery-layout-change', refreshPageWindow)
    onLoad()
    return () => {
      disposed = true
      cancelAnimationFrame(measureFrame)
      cancelAnimationFrame(initialFocusFrame)
      observer.disconnect()
      panelSelection.disconnect()
      frame.removeEventListener('load', onLoad)
      unsubscribeScroll?.()
      window.removeEventListener('scroll', applyPageScroll)
      window.removeEventListener('home-gallery-layout-change', refreshPageWindow)
      cancelAnimationFrame(focusMotion.frame)
      focusMotion.frame = 0
      focusContentRef.current = null
      delete viewport.dataset.homeGalleryTemplateHeight
      viewport.style.removeProperty('height')
      if (scrollWithPage && !fullLength) {
        const track = viewport.closest<HTMLElement>('[data-home-case-card]')
        if (track) {
          track.style.removeProperty('--home-read-travel')
          track.style.removeProperty('--home-sticky-height')
          scheduleHomeGalleryLayoutChange()
        }
      }
    }
  }, [aspectRatio, focusPosition, focusText, focusZoom, fullLength, html, scrollSource, scrollWithPage])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !scrubOnHover || fullLength) return
    // The shared WebGL renderer hides media after handoff. Bind to the outer hit area,
    // which stays interactive, and publish the same animated offset to the texture view.
    const hitArea = viewport.closest<HTMLElement>('[data-home-gallery-frame]') ?? viewport
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
    const motion = focusMotionRef.current
    let manualProgress: number | undefined
    let scrollIntent = 0
    let selectionIntent = 0
    let pointerX = -10000
    let pointerY = -10000
    let pointerInside = false
    let previousPageBase = motion.base + motion.pageOffset
    const apply = () => {
      applyHomeTemplateFocusTransform(focusContentRef.current, motion)
      hitArea.dataset.homeGalleryFocusOffset = String(motion.maxOffset > 0 ? motion.current / motion.maxOffset : 0)
    }
    const animate = (now: number) => {
      const delta = motion.lastTime ? Math.min((now - motion.lastTime) / 1000, 0.05) : 1 / 60
      motion.lastTime = now
      motion.current += (motion.target - motion.current) * (1 - Math.exp(-delta / 0.12))
      if (Math.abs(motion.target - motion.current) < 0.25) motion.current = motion.target
      apply()
      motion.frame = motion.current === motion.target ? 0 : requestAnimationFrame(animate)
    }
    const start = () => {
      if (reduced.matches || motion.current === motion.target) {
        cancelAnimationFrame(motion.frame)
        motion.frame = 0
        motion.current = motion.target
        apply()
      } else if (!motion.frame) {
        motion.lastTime = 0
        motion.frame = requestAnimationFrame(animate)
      }
    }
    const updateTarget = () => {
      const progress =
        pointerInside &&
        finePointer.matches &&
        !reduced.matches &&
        pointerX >= motion.screenLeft &&
        pointerX <= motion.screenLeft + motion.screenWidth
          ? getHomeTemplatePointerProgress(pointerY, motion.screenTop, motion.screenHeight)
          : undefined
      motion.target = scrollWithPage
        ? getHomeTemplateInteractionTarget({
            baseOffset: motion.base,
            pageOffset: motion.pageOffset,
            maxOffset: motion.maxOffset,
            manualProgress,
            hoverOffset: -getHomeGalleryHoverScrollOffset(progress, motion.maxOffset, window.innerHeight, motion.scale)
          })
        : progress === undefined
          ? 0
          : motion.min + (motion.max - motion.min) * progress
      start()
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !finePointer.matches || reduced.matches) return
      pointerX = event.clientX
      pointerY = event.clientY
      pointerInside = true
      updateTarget()
    }
    const leave = () => {
      pointerInside = false
      // Leaving the canvas removes only its hover nudge. A keyboard selection remains readable.
      updateTarget()
    }
    const applyDirect = () => {
      cancelAnimationFrame(motion.frame)
      motion.frame = 0
      motion.current = motion.target
      motion.lastTime = 0
      apply()
    }
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]')) return
      if (motion.maxOffset <= 0) return
      const current = getHomeTemplateReadingProgress({
        baseOffset: motion.base,
        pageOffset: motion.pageOffset,
        interactionOffset: motion.current,
        maxOffset: motion.maxOffset
      })
      switch (event.key) {
        case 'ArrowDown':
          manualProgress = Math.min(1, (manualProgress ?? current) + 0.12)
          break
        case 'ArrowUp':
          manualProgress = Math.max(0, (manualProgress ?? current) - 0.12)
          break
        case 'Home':
          manualProgress = 0
          break
        case 'End':
          manualProgress = 1
          break
        case 'Escape':
          manualProgress = undefined
          break
        default:
          return
      }
      event.preventDefault()
      selectionIntent = scrollIntent
      pointerInside = false
      updateTarget()
      applyDirect()
    }
    const onPosition = () => {
      if (shouldResumeHomeTemplatePageReading({ manualProgress, selectionIntent, currentIntent: scrollIntent })) {
        manualProgress = undefined
      }
      const pageBase = motion.base + motion.pageOffset
      if (manualProgress !== undefined) {
        // Cancel only the changing page base, not the hover animation: the selected line must
        // stay fixed even while the previous wheel gesture is still decelerating underneath it.
        motion.current += previousPageBase - pageBase
        motion.target += previousPageBase - pageBase
        apply()
      }
      previousPageBase = pageBase
      // Geometry is measured outside the input path and updated from the shared scroll sample.
      // Re-evaluate even a stationary pointer when the sticky window moves underneath it.
      updateTarget()
    }
    const resumePageReading = () => {
      scrollIntent++
      if (!scrollWithPage || manualProgress === undefined) return
      manualProgress = undefined
      updateTarget()
    }
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && event.deltaY !== 0) resumePageReading()
    }
    const touch = () => resumePageReading()
    const scrollKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest('input,textarea,select,button,a,[contenteditable="true"]')) return
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(event.key)) resumePageReading()
    }
    hitArea.addEventListener('pointerenter', move)
    hitArea.addEventListener('pointermove', move, { passive: true })
    hitArea.addEventListener('pointerleave', leave)
    hitArea.addEventListener('pointercancel', leave)
    hitArea.addEventListener('blur', leave)
    hitArea.addEventListener('keydown', key)
    viewport.addEventListener('home-template-position', onPosition)
    window.addEventListener('blur', leave)
    window.addEventListener('wheel', wheel, { passive: true })
    window.addEventListener('touchmove', touch, { passive: true })
    window.addEventListener('keydown', scrollKey)
    reduced.addEventListener('change', leave)
    return () => {
      hitArea.removeEventListener('pointerenter', move)
      hitArea.removeEventListener('pointermove', move)
      hitArea.removeEventListener('pointerleave', leave)
      hitArea.removeEventListener('pointercancel', leave)
      hitArea.removeEventListener('blur', leave)
      hitArea.removeEventListener('keydown', key)
      viewport.removeEventListener('home-template-position', onPosition)
      window.removeEventListener('blur', leave)
      window.removeEventListener('wheel', wheel)
      window.removeEventListener('touchmove', touch)
      window.removeEventListener('keydown', scrollKey)
      reduced.removeEventListener('change', leave)
      cancelAnimationFrame(motion.frame)
      motion.current = motion.target = motion.frame = 0
      delete hitArea.dataset.homeGalleryFocusOffset
      applyHomeTemplateFocusTransform(focusContentRef.current, motion)
    }
  }, [fullLength, html, scrollSource, scrollWithPage, scrubOnHover])

  const stylesheet = getHomeTemplateStylesheet(template.route)
  const documentMarkup = html
    ? `<!doctype html><html lang="zh-CN" style="color-scheme:${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${stylesheet}"><style>html,body{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:transparent!important}body{display:block}#container{position:relative;flex-shrink:0;isolation:isolate;transform-origin:top left;background:transparent}</style></head><body class="${theme}" data-theme="${theme}"><div id="container">${html}</div></body></html>`
    : ''

  return (
    <div
      ref={viewportRef}
      className={`relative isolate w-full min-w-0 overflow-hidden bg-transparent ${className}`}
      style={{ aspectRatio: fullLength ? undefined : aspectRatio, minHeight: fullLength && !html ? 240 : undefined }}
      aria-label={label ?? `${template.platform} · ${template.label} 原始 KTR 模板预览`}
      data-ktr-preview-route={template.route}
      data-home-gallery-template-height=""
    >
      {html ? (
        <iframe
          ref={frameRef}
          title={label ?? `${template.platform} · ${template.label} 原始 KTR 模板预览`}
          srcDoc={documentMarkup}
          sandbox="allow-same-origin"
          tabIndex={-1}
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 top-0 origin-top-left border-0 ${mobilePanelActive ? '' : 'invisible md:visible'}`}
          style={{ width: NATURAL_TEMPLATE_WIDTH, backgroundColor: 'transparent', colorScheme: theme }}
        />
      ) : error ? (
        fullLength ? (
          <button
            type="button"
            onClick={() => {
              evictKtrTemplateMarkup(template.route, theme)
              setRetryCount((count) => count + 1)
            }}
            className="absolute inset-0 grid place-content-center gap-2 p-4 text-center text-xs text-white/70 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-[-5px] focus-visible:outline-[#ffe3d6]"
          >
            <span>模板预览暂不可用</span>
            <span className="text-[10px] text-white/40">点此重试</span>
          </button>
        ) : (
          <span className="absolute inset-0 grid place-content-center text-xs text-white/65">打开详情重试</span>
        )
      ) : (
        <span className="absolute inset-0 animate-pulse bg-transparent motion-reduce:animate-none" />
      )}
    </div>
  )
}
