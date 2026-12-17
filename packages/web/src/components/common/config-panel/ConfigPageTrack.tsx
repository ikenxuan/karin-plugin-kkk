import { useMemoizedFn } from 'ahooks'
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type TransitionEvent } from 'react'

import { prefersReducedMotion } from '../../../utils/animations'
import { getLayoutClasses } from './layout'
import { configFiles } from './options'
import type { ConfigFileKey, DeviceLayout } from './types'

interface ConfigPageTrackProps {
  activeFile: ConfigFileKey
  device: DeviceLayout
  onChange: (file: ConfigFileKey) => void
  children: (file: ConfigFileKey) => ReactNode
}

interface SwipeState {
  pointerId: number
  startX: number
  startY: number
  lastX: number
  lastTime: number
  velocity: number
  startOffset: number
  stride: number
  dragging: boolean
}

const lastPageIndex = configFiles.length - 1

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

const setTrackOffset = (track: HTMLElement, offset: number) => {
  track.style.transform = `translate3d(${-offset}px, 0, 0)`
}

const readTrackOffset = (track: HTMLElement) => {
  const transform = window.getComputedStyle(track).transform
  if (transform === 'none') return 0

  const values = transform
    .match(/matrix(?:3d)?\(([^)]+)\)/)?.[1]
    ?.split(',')
    .map(Number)
  if (!values) return 0

  const translateX = values.length === 16 ? values[12] : values[4]
  return Number.isFinite(translateX) ? -translateX : 0
}

const getPageStride = (track: HTMLElement) => {
  const firstSlide = track.firstElementChild
  if (!(firstSlide instanceof HTMLElement)) return 0

  const styles = window.getComputedStyle(track)
  const gap = Number.parseFloat(styles.columnGap) || Number.parseFloat(styles.gap) || 0
  return firstSlide.getBoundingClientRect().width + gap
}

/** 将配置页放在同一条轨道上，桌面点击和手机拖动共用吸附逻辑。 */
export const ConfigPageTrack = ({ activeFile, device, onChange, children }: ConfigPageTrackProps) => {
  const classes = getLayoutClasses(device)
  const trackRef = useRef<HTMLDivElement>(null)
  const swipeRef = useRef<SwipeState | null>(null)
  const frameRef = useRef<number | null>(null)
  const timeoutRef = useRef<number | null>(null)
  const transitionTokenRef = useRef(0)
  const transitionTargetRef = useRef<number | null>(null)
  const mountedRef = useRef(false)
  const [viewportHeight, setViewportHeight] = useState<number>()
  const activeIndex = configFiles.findIndex((file) => file.key === activeFile)

  const clearTransition = useMemoizedFn(() => {
    const track = trackRef.current
    if (!track) return

    transitionTokenRef.current += 1
    transitionTargetRef.current = null

    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }

    const currentOffset = readTrackOffset(track)
    track.style.transition = 'none'
    setTrackOffset(track, currentOffset)
  })

  const finishTransition = useMemoizedFn((token: number, targetIndex: number) => {
    const track = trackRef.current
    if (!track || token !== transitionTokenRef.current || transitionTargetRef.current !== targetIndex) return

    transitionTargetRef.current = null
    frameRef.current = null
    timeoutRef.current = null
    track.style.transition = 'none'
    const stride = getPageStride(track)
    setTrackOffset(track, targetIndex * stride)

    if (targetIndex !== activeIndex) onChange(configFiles[targetIndex].key)
  })

  const settle = useMemoizedFn((targetIndex: number, velocity = 0, animate = true) => {
    const track = trackRef.current
    if (!track) return

    const stride = getPageStride(track)
    if (stride === 0) return

    const target = clamp(targetIndex, 0, lastPageIndex)
    const maxOffset = lastPageIndex * stride
    const currentOffset = clamp(readTrackOffset(track), 0, maxOffset)
    const targetOffset = target * stride
    const distance = targetOffset - currentOffset
    const token = transitionTokenRef.current + 1

    clearTransition()
    transitionTokenRef.current = token

    if (!animate || Math.abs(distance) < 0.5 || prefersReducedMotion()) {
      setTrackOffset(track, targetOffset)
      if (target !== activeIndex) onChange(configFiles[target].key)
      return
    }

    transitionTargetRef.current = target
    const distanceRatio = Math.min(Math.abs(distance) / stride, 1)
    const duration = Math.round(clamp(220 + distanceRatio * 60 - Math.min(Math.abs(velocity) * 60, 50), 180, 300))

    frameRef.current = window.requestAnimationFrame(() => {
      if (token !== transitionTokenRef.current || transitionTargetRef.current !== target) return

      track.style.transition = 'transform ' + duration + 'ms cubic-bezier(0.32, 0.72, 0, 1)'
      setTrackOffset(track, targetOffset)
      timeoutRef.current = window.setTimeout(() => finishTransition(token, target), duration + 40)
    })
  })

  useLayoutEffect(() => {
    const track = trackRef.current
    const viewport = track?.parentElement
    const activeSlide = track?.querySelector<HTMLElement>('[data-config-slide="' + activeFile + '"]')
    if (!track || !viewport || !activeSlide) return

    settle(activeIndex, 0, mountedRef.current)
    mountedRef.current = true

    const updateHeight = () => {
      const height = activeSlide.getBoundingClientRect().height
      setViewportHeight((currentHeight) => (currentHeight === height ? currentHeight : height))
    }

    let viewportWidth = viewport.getBoundingClientRect().width
    updateHeight()

    const resizeObserver = new ResizeObserver(() => {
      updateHeight()
      const nextWidth = viewport.getBoundingClientRect().width
      if (nextWidth === viewportWidth) return

      viewportWidth = nextWidth
      settle(transitionTargetRef.current ?? activeIndex, 0, false)
    })
    resizeObserver.observe(activeSlide)
    resizeObserver.observe(viewport)

    return () => resizeObserver.disconnect()
  }, [activeFile, activeIndex, settle])

  useLayoutEffect(
    () => () => {
      swipeRef.current = null
      clearTransition()
    },
    [clearTransition]
  )

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (device !== 'mobile' || event.pointerType !== 'touch' || !event.isPrimary || event.button !== 0) return
    if (
      event.target instanceof Element &&
      event.target.closest(
        'a, button, input, textarea, select, summary, [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"], [role="tab"], [role="combobox"], [role="menuitem"], [contenteditable="true"], [data-config-swipe-ignore]'
      )
    )
      return

    swipeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocity: 0,
      startOffset: 0,
      stride: 0,
      dragging: false
    }
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current
    const track = trackRef.current
    if (!swipe || swipe.pointerId !== event.pointerId || !track) return

    const deltaX = swipe.startX - event.clientX
    if (!swipe.dragging) {
      const deltaY = Math.abs(event.clientY - swipe.startY)
      const horizontalDistance = Math.abs(deltaX)
      if (Math.max(horizontalDistance, deltaY) < 8) return
      if (deltaY > horizontalDistance * 1.1) {
        swipeRef.current = null
        return
      }

      swipe.startOffset = readTrackOffset(track)
      swipe.stride = getPageStride(track)
      if (swipe.stride === 0) {
        swipeRef.current = null
        return
      }

      swipe.dragging = true
      clearTransition()
      event.currentTarget.setPointerCapture(event.pointerId)
    }

    const elapsed = event.timeStamp - swipe.lastTime
    if (elapsed > 0) {
      const nextVelocity = (swipe.lastX - event.clientX) / elapsed
      swipe.velocity += (nextVelocity - swipe.velocity) * Math.min(elapsed / 32, 1)
      swipe.lastX = event.clientX
      swipe.lastTime = event.timeStamp
    }

    const maxOffset = lastPageIndex * swipe.stride
    const rawOffset = swipe.startOffset + deltaX
    const clampedOffset = clamp(rawOffset, 0, maxOffset)
    const resistedOffset = clampedOffset + (rawOffset - clampedOffset) * 0.18
    setTrackOffset(track, resistedOffset)

    if (event.cancelable) event.preventDefault()
  }

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current
    if (!swipe || swipe.pointerId !== event.pointerId) return

    swipeRef.current = null
    if (!swipe.dragging) return

    if (event.type !== 'pointerup') {
      settle(Math.round(swipe.startOffset / swipe.stride))
      return
    }

    const rawOffset = swipe.startOffset + swipe.startX - event.clientX
    const currentOffset = clamp(rawOffset, 0, lastPageIndex * swipe.stride)
    const startIndex = clamp(Math.round(swipe.startOffset / swipe.stride), 0, lastPageIndex)
    const relativeOffset = currentOffset - startIndex * swipe.stride
    const recentVelocity = event.timeStamp - swipe.lastTime < 100 ? swipe.velocity : 0
    const projectedOffset = relativeOffset + recentVelocity * 160
    const distancePassed = Math.abs(relativeOffset) >= swipe.stride * 0.22
    const quickFlick = Math.abs(recentVelocity) >= 0.45 && Math.abs(relativeOffset) >= swipe.stride * 0.06
    const shouldAdvance = distancePassed || quickFlick || Math.abs(projectedOffset) >= swipe.stride * 0.28
    const direction = shouldAdvance ? Math.sign(projectedOffset) : 0
    const targetIndex = clamp(startIndex + direction, 0, lastPageIndex)

    settle(targetIndex, recentVelocity)
  }

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'transform') return
    const targetIndex = transitionTargetRef.current
    if (targetIndex === null) return

    finishTransition(transitionTokenRef.current, targetIndex)
  }

  return (
    <div
      className={classes.pageViewport}
      style={viewportHeight === undefined ? undefined : { height: viewportHeight }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
    >
      <div ref={trackRef} className={classes.pageTrack} onTransitionEnd={handleTransitionEnd}>
        {configFiles.map(({ key }) => (
          <div key={key} className={classes.pageSlide} data-config-slide={key} aria-hidden={key !== activeFile} inert={key !== activeFile}>
            {children(key)}
          </div>
        ))}
      </div>
    </div>
  )
}
