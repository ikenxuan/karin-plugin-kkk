import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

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

const lastPageIndex = configFiles.length - 1

const getPageStride = (track: HTMLElement) => {
  const firstSlide = track.firstElementChild
  if (!(firstSlide instanceof HTMLElement)) return 0

  const styles = window.getComputedStyle(track)
  const gap = Number.parseFloat(styles.columnGap) || Number.parseFloat(styles.gap) || 0
  return firstSlide.getBoundingClientRect().width + gap
}

const scrollToPage = (track: HTMLElement, pageIndex: number, animate: boolean) => {
  const stride = getPageStride(track)
  if (stride === 0) return

  const offset = pageIndex * stride
  if (Math.abs(track.scrollLeft - offset) < 1) return

  if (animate && !prefersReducedMotion()) {
    track.scrollTo({ left: offset, behavior: 'smooth' })
    return
  }

  track.scrollLeft = offset
}

/** 将所有配置页放在同一条可吸附轨道上，Tabs 点击和手机滑动共用轨道。 */
export const ConfigPageTrack = ({ activeFile, device, onChange, children }: ConfigPageTrackProps) => {
  const classes = getLayoutClasses(device)
  const trackRef = useRef<HTMLDivElement>(null)
  const scrollEndTimeoutRef = useRef<number | null>(null)
  const mountedRef = useRef(false)
  const [viewportHeight, setViewportHeight] = useState<number>()
  const activeIndex = configFiles.findIndex((file) => file.key === activeFile)

  useLayoutEffect(() => {
    const track = trackRef.current
    const activeSlide = track?.querySelector<HTMLElement>('[data-config-slide="' + activeFile + '"]')
    if (!track || !activeSlide) return
    if (scrollEndTimeoutRef.current !== null) {
      window.clearTimeout(scrollEndTimeoutRef.current)
      scrollEndTimeoutRef.current = null
    }

    const updateHeight = () => {
      const height = activeSlide.getBoundingClientRect().height
      setViewportHeight((currentHeight) => (currentHeight === height ? currentHeight : height))
    }

    updateHeight()
    scrollToPage(track, activeIndex, mountedRef.current)
    mountedRef.current = true

    let observedWidth = track.clientWidth
    const resizeObserver = new ResizeObserver(() => {
      updateHeight()
      const nextWidth = track.clientWidth
      if (nextWidth === observedWidth) return

      observedWidth = nextWidth
      scrollToPage(track, activeIndex, false)
    })
    resizeObserver.observe(activeSlide)
    resizeObserver.observe(track)

    return () => resizeObserver.disconnect()
  }, [activeFile, activeIndex])

  useEffect(
    () => () => {
      if (scrollEndTimeoutRef.current !== null) window.clearTimeout(scrollEndTimeoutRef.current)
    },
    []
  )

  const handleScroll = () => {
    if (scrollEndTimeoutRef.current !== null) window.clearTimeout(scrollEndTimeoutRef.current)

    scrollEndTimeoutRef.current = window.setTimeout(() => {
      const track = trackRef.current
      if (!track) return

      const stride = getPageStride(track)
      if (stride === 0) return

      const index = Math.max(0, Math.min(lastPageIndex, Math.round(track.scrollLeft / stride)))
      const nextFile = configFiles[index]?.key
      if (nextFile && nextFile !== activeFile) onChange(nextFile)
    }, 120)
  }

  return (
    <div
      ref={trackRef}
      className={classes.pageViewport + ' ' + classes.pageTrack}
      style={viewportHeight === undefined ? undefined : { height: viewportHeight }}
      onScroll={handleScroll}
    >
      {configFiles.map(({ key }) => (
        <div key={key} className={classes.pageSlide} data-config-slide={key} aria-hidden={key !== activeFile} inert={key !== activeFile}>
          {children(key)}
        </div>
      ))}
    </div>
  )
}
