'use client'

import gsap from 'gsap'
import { useEffect, useRef } from 'react'

import {
  createHomeLoadingHandoff,
  getHomeLoadingLogoSize,
  getHomeLoadingPercentage,
  getHomeLogoTransitionShake,
  getHomeLogoFlightTarget,
  getHomeSceneRevealProgress,
  getHomeRevealTime,
  HOME_LOGO_ANTICIPATION_DURATION,
  HOME_LOGO_3D_SHAKE_DURATION
} from '@/lib/home-loading'
import type { HomeLoadProgress } from '@/lib/home-loading'
import { createHomeLoadingPercentageRasterizer, HOME_LOADING_PERCENTAGE_BACK_OUT } from '@/lib/home-loading-percentage'
import {
  createHomeLoadingStoryboard,
  getHomeLoadingShotFrame,
  getHomeLoadingStrokeWindow,
  HOME_LOADING_CORNERS,
  HOME_LOADING_STROKE_WIDTH,
  shouldShowHomeLoadingPercentage
} from '@/lib/home-loading-storyboard'
import type { HomeLoadingStoryboardState } from '@/lib/home-loading-storyboard'
import { HOME_REFERENCE_INTRO_DURATION } from '@/lib/home-reference-intro'
import { KKK_LOGO_PATHS } from '@/lib/kkk-logo'

const LOGO_CENTER = 89.115

export function HomeLoadingScreen({ progress, onComplete }: { progress: HomeLoadProgress; onComplete: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const logoFlightRef = useRef<HTMLDivElement>(null)
  const logoShakeRef = useRef<HTMLDivElement>(null)
  const logoFaceRef = useRef<HTMLDivElement>(null)
  const drawingRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<SVGGElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)
  const percentageRef = useRef<HTMLDivElement>(null)
  const percentageValueRef = useRef<HTMLSpanElement>(null)
  const fragmentRefs = useRef<Array<SVGPathElement | null>>([])
  const cornerRefs = useRef<Array<SVGPathElement | null>>([])

  useEffect(() => {
    const root = rootRef.current
    const backdrop = backdropRef.current
    const logoFlight = logoFlightRef.current
    const logoShake = logoShakeRef.current
    const logoFace = logoFaceRef.current
    const drawing = drawingRef.current
    const camera = cameraRef.current
    const progressElement = progressRef.current
    const percentage = percentageRef.current
    const percentageValue = percentageValueRef.current
    const fragments = fragmentRefs.current.filter((fragment): fragment is SVGPathElement => fragment !== null)
    const corners = cornerRefs.current.filter((path): path is SVGPathElement => path !== null)
    if (
      !root ||
      !backdrop ||
      !logoFlight ||
      !logoShake ||
      !logoFace ||
      !drawing ||
      !camera ||
      !progressElement ||
      !percentage ||
      !percentageValue
    )
      return
    if (fragments.length !== KKK_LOGO_PATHS.length || corners.length !== KKK_LOGO_PATHS.length) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const storyboard = createHomeLoadingStoryboard(reducedMotion)
    const handoff = createHomeLoadingHandoff()
    let frame = 0
    let paintingProgress = false
    let lastTime = performance.now()
    let revealing = false
    let timeline: gsap.core.Timeline | undefined
    let viewport = { width: root.clientWidth, height: root.clientHeight, logoSize: logoFlight.clientWidth }
    let latestState = { shot: 0, shotProgress: 0, shotElapsedMs: 0, progress: 0, complete: false }
    let strokeWindows: ReturnType<typeof getHomeLoadingStrokeWindow>[] = []
    let flightTarget: ReturnType<typeof getHomeLogoFlightTarget> | undefined
    let launchY = 0
    let launchScale = 1
    let percentageStartedAt: number | undefined
    let displayedPercent = -1
    let paintedShot = -1
    let paintedShotProgress = -1
    let drawingWorker: Worker | undefined
    let drawingCanvas: HTMLCanvasElement | undefined
    let drawingState: HomeLoadingStoryboardState | undefined
    let drawingSettled = false
    let rasterizePercentage: ReturnType<typeof createHomeLoadingPercentageRasterizer> | undefined
    const percentageEntrance = gsap.fromTo(
      percentage,
      { yPercent: reducedMotion ? 0 : 180, rotationX: reducedMotion ? 0 : -88, autoAlpha: 0 },
      {
        yPercent: 0,
        rotationX: 0,
        autoAlpha: 1,
        duration: reducedMotion ? 0.12 : 0.72,
        ease: reducedMotion ? 'none' : `back.out(${HOME_LOADING_PERCENTAGE_BACK_OUT})`,
        paused: true
      }
    )

    const sendPercentageImage = () => {
      if (!drawingWorker || drawingSettled) return
      rasterizePercentage ??= createHomeLoadingPercentageRasterizer(percentage)
      const image = rasterizePercentage(displayedPercent)
      drawingWorker.postMessage({ type: 'percentage', percentage: image }, [image.bitmap])
    }

    const paintPercentage = (realProgress: number, switching = false) => {
      const percent = getHomeLoadingPercentage(realProgress, switching)
      if (percent === displayedPercent) return
      displayedPercent = percent
      percentageValue.textContent = String(percent)
      progressElement.setAttribute('aria-valuenow', String(percent))
      sendPercentageImage()
    }

    const measureCorners = () => {
      // ResizeObserver fires once on observation too. Do not resample three SVG paths
      // twice on startup, or force layout by measuring the width just written.
      const width = root.clientWidth
      const height = root.clientHeight
      const logoSize = getHomeLoadingLogoSize(width)
      if (strokeWindows.length && viewport.width === width && viewport.height === height && viewport.logoSize === logoSize) return false
      logoFlight.style.width = `${logoSize}px`
      viewport = { width, height, logoSize }
      strokeWindows = corners.map((path, index) => getHomeLoadingStrokeWindow(path, index, viewport))
      storyboard.setCutProgress(strokeWindows.map((window) => window.cutProgress))
      paintedShot = -1
      rasterizePercentage = undefined
      return true
    }

    const paintStoryboard = (state: ReturnType<typeof storyboard.advance>, now = performance.now()) => {
      latestState = state
      if ((!drawingWorker || drawingSettled) && (state.shot !== paintedShot || state.shotProgress !== paintedShotProgress)) {
        const shot = getHomeLoadingShotFrame(state.shot, state.shotProgress, reducedMotion, viewport)
        const cut = state.shot !== paintedShot
        if (cut) root.dataset.shot = String(state.shot + 1)
        root.dataset.shotProgress = state.shotProgress.toFixed(4)
        // Static close-up cameras only change at a cut. Once the fourth shot settles,
        // downloads must not keep repainting a completely unchanged full logo.
        if (cut || state.shot === 3) {
          const strokeWidth = (HOME_LOADING_STROKE_WIDTH * 178.23) / Math.max(1, viewport.logoSize * shot.camera.scale)
          camera.setAttribute('stroke-width', String(strokeWidth))
          camera.setAttribute(
            'transform',
            `translate(${LOGO_CENTER + shot.camera.x} ${LOGO_CENTER + shot.camera.y}) scale(${shot.camera.scale}) translate(${-LOGO_CENTER} ${-LOGO_CENTER})`
          )
        }
        shot.parts.forEach((part, index) => {
          const path = fragments[index]!
          const corner = corners[index]!
          const window = strokeWindows[index]!
          if (cut || state.shot === 3) {
            path.setAttribute('opacity', state.shot === 3 || reducedMotion ? String(part.opacity) : '0')
            const cornerOpacity = reducedMotion ? 0 : state.shot === 3 ? Number(index === 2) * shot.cornerOpacity : part.opacity
            corner.setAttribute('opacity', part.draw > 0 ? String(cornerOpacity) : '0')
          } else if (index === state.shot) corner.setAttribute('opacity', part.draw > 0 ? '1' : '0')
          if (cut || (index === state.shot && state.shot < 3)) {
            corner.setAttribute('stroke-dasharray', `${window.length * part.draw} ${window.total}`)
            corner.setAttribute('stroke-dashoffset', String(-window.start))
          }
        })
        paintedShot = state.shot
        paintedShotProgress = state.shotProgress
      }
      if (percentageStartedAt === undefined && shouldShowHomeLoadingPercentage(state.shot, state.shotProgress, reducedMotion)) {
        percentageStartedAt = now
      }
      if (percentageStartedAt !== undefined && !drawingWorker) {
        percentageEntrance.totalTime(getHomeRevealTime(percentageStartedAt, now, percentageEntrance.duration()), false)
      }
      paintPercentage(state.progress)
    }

    const prepareWorldLogo = () => {
      const logoControl = document.querySelector<HTMLElement>('[data-home-logo-control]')
      const logoBounds = logoControl?.getBoundingClientRect()
      if (!logoBounds || logoBounds.width <= 0 || logoBounds.height <= 0) return false
      flightTarget = getHomeLogoFlightTarget(root.clientWidth, root.clientHeight, logoFlight.offsetWidth, logoBounds)
      launchY = flightTarget.y * 0.18
      launchScale = 1 + (flightTarget.scale - 1) * 0.18
      // Shader compilation and the matching opaque frame happen while the fourth shot still waits.
      progress.beginLogoEntrance({ logoSize: viewport.logoSize, launchY, launchScale })
      root.dataset.phase = 'preparing'
      return true
    }

    const startReveal = (startedAt: number) => {
      revealing = true
      percentageEntrance.pause()
      paintPercentage(1, true)
      // The fourth shot settles at the exact orthographic origin of the 3D hand-off.
      camera.setAttribute('transform', `translate(${LOGO_CENTER} ${LOGO_CENTER}) scale(1) translate(${-LOGO_CENTER} ${-LOGO_CENTER})`)
      if (reducedMotion || !flightTarget) {
        root.dataset.phase = 'revealing'
        root.style.pointerEvents = 'none'
        progress.setInteractionPhase('interactive')
        progress.setLogoEntranceProgress(1)
        progress.setSceneRevealProgress(1)
        timeline = gsap.timeline({ paused: true, onComplete })
        timeline.to(root, { opacity: 0, duration: reducedMotion ? 0.2 : 0.32, ease: 'power2.out' })
      } else {
        root.dataset.phase = 'shake'
        root.style.cursor = 'none'
        progress.setInteractionPhase('anticipation')
        timeline = gsap.timeline({ paused: true, onComplete })
        const shake = { progress: 0 }
        const flight = { progress: 0 }
        const shakeDuration = 0.4
        const worldStart = HOME_LOGO_ANTICIPATION_DURATION

        timeline.to(
          shake,
          {
            progress: 1,
            duration: worldStart,
            ease: 'none',
            onUpdate: () => {
              const pose = getHomeLogoTransitionShake(shake.progress * worldStart)
              gsap.set(logoShake, {
                x: viewport.logoSize * pose.x,
                y: viewport.logoSize * pose.y,
                rotation: pose.rotation,
                scale: pose.scale
              })
            }
          },
          0
        )
        // Match the reference's 0.12s upward pop. Fill the drawn mark before handing it to opaque geometry.
        timeline.to(logoFlight, { y: launchY, scale: launchScale, duration: 0.12, ease: 'power2.in' }, shakeDuration)
        timeline.fromTo(fragments, { fillOpacity: 0 }, { fillOpacity: 1, duration: 0.12, ease: 'power2.in' }, shakeDuration)
        timeline.call(
          () => {
            backdrop.hidden = true
            logoFace.style.visibility = 'hidden'
            root.dataset.phase = 'revealing'
            root.style.pointerEvents = 'none'
            progress.setInteractionPhase('world')
          },
          [],
          worldStart
        )
        timeline.call(() => progress.setInteractionPhase('interactive'), [], worldStart + HOME_LOGO_3D_SHAKE_DURATION)
        // One uninterrupted clock: nothing asynchronous remains between the shake and the physical flip.
        timeline.to(
          flight,
          {
            progress: 1,
            duration: HOME_REFERENCE_INTRO_DURATION,
            ease: 'none',
            onUpdate: () => {
              progress.setLogoEntranceProgress(flight.progress)
              progress.setSceneRevealProgress(getHomeSceneRevealProgress(flight.progress))
            }
          },
          worldStart
        )
      }
      timeline.to(
        percentage,
        {
          yPercent: reducedMotion ? 0 : 180,
          rotationX: reducedMotion ? 0 : 75,
          autoAlpha: 0,
          duration: reducedMotion ? 0.16 : 0.32,
          ease: 'power3.in'
        },
        0
      )
      const duration = timeline.duration()
      const paintReveal = (now: number) => {
        frame = 0
        // Advance by elapsed time, not frame count, so delayed frames cannot strand the reveal.
        const time = getHomeRevealTime(startedAt, now, duration)
        timeline?.totalTime(time, false)
        if (time < duration) frame = requestAnimationFrame(paintReveal)
      }
      frame = requestAnimationFrame(paintReveal)
    }

    const paintProgress = (now: number) => {
      frame = 0
      paintingProgress = true
      const snapshot = progress.getSnapshot()
      const elapsed = Math.max(0, now - lastTime)
      lastTime = now
      const state = drawingWorker
        ? { ...(drawingState ?? latestState), progress: snapshot.progress, complete: drawingSettled && snapshot.ready }
        : storyboard.advance(elapsed, snapshot.progress, snapshot.ready)
      paintStoryboard(state, now)
      // Keep full-scene GPU work out of the drawing and the percentage's entrance.
      // This milestone cannot depend on resource readiness: the scene still needs its preparation frames.
      if (state.shot === 3 && state.shotProgress === 1 && percentageEntrance.progress() === 1) progress.finishDrawing()
      const handoffPhase = handoff.advance(
        state.complete,
        snapshot.ready,
        progress.isLogoEntranceRendered(),
        reducedMotion || snapshot.fallback
      )
      if (handoffPhase === 'prepare' && !prepareWorldLogo()) startReveal(now)
      else if (handoffPhase === 'start') startReveal(now)
      else frame = requestAnimationFrame(paintProgress)
      paintingProgress = false
    }

    measureCorners()
    paintStoryboard(latestState)
    if (
      !reducedMotion &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function'
    ) {
      try {
        drawingCanvas = document.createElement('canvas')
        drawingCanvas.className = 'block size-full'
        drawingCanvas.setAttribute('aria-hidden', 'true')
        drawing.appendChild(drawingCanvas)
        const canvas = drawingCanvas.transferControlToOffscreen()
        const worker = new Worker(new URL('../../lib/home-loading-drawing.worker.ts', import.meta.url))
        drawingWorker = worker
        const fallbackDrawing = () => {
          drawingWorker = undefined
          worker.terminate()
          drawingCanvas?.remove()
          logoFace.style.visibility = ''
          lastTime = performance.now()
        }
        worker.onerror = fallbackDrawing
        worker.onmessage = ({ data }: MessageEvent<{ type: 'frame' | 'settled'; state: HomeLoadingStoryboardState }>) => {
          drawingState = data.state
          root.dataset.shot = String(data.state.shot + 1)
          root.dataset.shotProgress = data.state.shotProgress.toFixed(4)
          if (data.type === 'settled') {
            drawingSettled = true
            // The worker finishes both the pullback and the rebound. Transfer only the
            // final, stationary number to the DOM, never two independently moving surfaces.
            percentageEntrance.progress(1)
            // Swap identical centred strokes once, ready for the existing 2D/3D flight.
            paintedShot = -1
            paintStoryboard({ ...data.state, progress: progress.getSnapshot().progress })
            logoFace.style.visibility = ''
            drawingCanvas!.style.visibility = 'hidden'
          } else logoFace.style.visibility = 'hidden'
        }
        rasterizePercentage = createHomeLoadingPercentageRasterizer(percentage)
        const percentageImage = rasterizePercentage(displayedPercent)
        worker.postMessage(
          {
            type: 'init',
            canvas,
            viewport,
            windows: strokeWindows,
            dpr: window.devicePixelRatio || 1,
            visible: !document.hidden,
            percentage: percentageImage
          },
          [canvas, percentageImage.bitmap]
        )
      } catch {
        drawingWorker?.terminate()
        drawingWorker = undefined
        drawingCanvas?.remove()
      }
    }
    const resizeObserver = new ResizeObserver(() => {
      if (revealing) return
      if (!measureCorners()) return
      drawingWorker?.postMessage({ type: 'resize', viewport, windows: strokeWindows, dpr: window.devicePixelRatio || 1 })
      sendPercentageImage()
      paintStoryboard(latestState)
      if (flightTarget) prepareWorldLogo()
    })
    resizeObserver.observe(root)
    const onVisibilityChange = () => drawingWorker?.postMessage({ type: 'visibility', visible: !document.hidden })
    document.addEventListener('visibilitychange', onVisibilityChange)
    const scheduleProgress = () => {
      if (revealing || frame || paintingProgress) return
      lastTime = performance.now()
      frame = requestAnimationFrame(paintProgress)
    }
    const unsubscribe = progress.subscribe(scheduleProgress)
    scheduleProgress()
    return () => {
      unsubscribe()
      cancelAnimationFrame(frame)
      timeline?.kill()
      percentageEntrance.kill()
      resizeObserver.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      drawingWorker?.terminate()
      drawingCanvas?.remove()
    }
  }, [onComplete, progress])

  return (
    <div
      ref={rootRef}
      data-home-loader
      data-phase="loading"
      data-home-loading-shots="4"
      data-lenis-prevent
      className="fixed inset-0 z-[200] cursor-auto overflow-hidden text-[#dededb] [color-scheme:dark]"
    >
      <div ref={backdropRef} aria-hidden="true" className="absolute inset-0 bg-[#0a0a0a]" />
      <div ref={drawingRef} aria-hidden="true" className="pointer-events-none absolute inset-0" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center">
        <div ref={logoFlightRef} className="relative aspect-square w-[clamp(188px,23.6vw,402px)]">
          <div ref={logoShakeRef} className="relative size-full">
            <div ref={logoFaceRef} className="size-full [transform-style:preserve-3d]" style={{ backfaceVisibility: 'hidden' }}>
              <svg aria-hidden="true" viewBox="0 0 178.23 178.23" className="block size-full overflow-visible">
                <g ref={cameraRef} fill="none" stroke="#dededb" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
                  {HOME_LOADING_CORNERS.map(({ part }, index) => (
                    <path
                      key={`outline-${part}`}
                      ref={(element) => {
                        fragmentRefs.current[index] = element
                      }}
                      data-home-loading-fragment={index}
                      d={KKK_LOGO_PATHS[part]}
                      fill="#dededb"
                      fillOpacity="0"
                      opacity="0"
                    />
                  ))}
                  {HOME_LOADING_CORNERS.map(({ path }, index) => (
                    <path
                      key={`corner-${path}`}
                      ref={(element) => {
                        cornerRefs.current[index] = element
                      }}
                      data-home-loading-corner={index}
                      aria-hidden="true"
                      d={path}
                      opacity="0"
                    />
                  ))}
                </g>
              </svg>
            </div>
          </div>
        </div>
      </div>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[max(40px,7svh)] flex justify-center [perspective:800px]"
      >
        <div
          ref={percentageRef}
          data-home-loading-percentage
          className="invisible flex items-baseline gap-1 font-sans text-[clamp(64px,7.5vw,112px)] leading-none font-black tracking-[-0.06em] tabular-nums opacity-0 [transform-origin:50%_100%] [backface-visibility:hidden]"
        >
          <span ref={percentageValueRef}>0</span>
          <span className="text-[0.42em] tracking-[-0.03em]">%</span>
        </div>
      </div>
      <div
        ref={progressRef}
        role="progressbar"
        aria-label="首页加载进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        className="sr-only"
      />
    </div>
  )
}
