'use client'

import { useEffect, useRef } from 'react'

/** 光标点位直接写入合成层，不经过 React state，也不对坐标做追随插值。 */
export function CustomCursor({ active = true }: { active?: boolean }) {
  const dotRef = useRef<HTMLSpanElement>(null)
  const haloRef = useRef<HTMLSpanElement>(null)
  const positionRef = useRef<HTMLDivElement>(null)
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null)
  const logoStateRef = useRef({ hovered: false, dragging: false })

  useEffect(() => {
    const dot = dotRef.current
    const halo = haloRef.current
    const position = positionRef.current
    if (!dot || !halo || !position || !window.matchMedia('(pointer:fine)').matches) return
    const scope = position.closest('[data-home-cursor-scope]')

    let cursorVisible = false
    let logoHovered = logoStateRef.current.hovered
    let logoDragging = logoStateRef.current.dragging
    let pointerTarget: EventTarget | null = null
    const setPosition = (x: number, y: number) => {
      // The translating layer never scales, so hover growth cannot move its origin.
      position.style.transform = `translate3d(${x}px, ${y}px, 0)`
      if (!cursorVisible) {
        position.style.opacity = '1'
        cursorVisible = true
      }
    }

    const setActive = (target: EventTarget | null) => {
      const interactive =
        logoHovered || (target instanceof Element && Boolean(target.closest('a, button, [role="button"], [data-cursor-hover]')))
      halo.style.scale = logoDragging ? '1.2' : interactive ? '1.62' : '1'
      halo.style.borderColor = interactive ? 'rgba(255,199,176,0.94)' : 'rgba(255,224,208,0.62)'
      halo.style.borderStyle = logoHovered ? 'dashed' : 'solid'
      dot.style.scale = logoDragging ? '1.2' : interactive ? '0.64' : '1'
    }

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      if (!active) return
      if (!(event.target instanceof Element) || !scope?.contains(event.target) || event.target.closest('dialog[open]')) {
        onLeave()
        return
      }
      setPosition(event.clientX, event.clientY)
    }
    const onPointerOver = (event: PointerEvent) => {
      pointerTarget = event.target
      setActive(pointerTarget)
    }
    const onPointerOut = (event: PointerEvent) => {
      pointerTarget = event.relatedTarget
      setActive(pointerTarget)
    }
    const onLogoPointer = (event: Event) => {
      const detail = (event as CustomEvent<{ hovered: boolean; dragging: boolean }>).detail
      logoHovered = detail.hovered
      logoDragging = detail.dragging
      logoStateRef.current = detail
      setActive(pointerTarget)
    }
    const onDown = (event: PointerEvent) => {
      onMove(event)
      halo.style.scale = '1.24'
    }
    const onUp = (event: PointerEvent) => setActive(event.target)
    const onLeave = () => {
      if (!cursorVisible) return
      position.style.opacity = '0'
      halo.style.scale = '1'
      dot.style.scale = '1'
      cursorVisible = false
    }
    const onWindowLeave = () => {
      lastPointerRef.current = null
      onLeave()
    }

    // Keep tracking while hidden so a stationary pointer appears at the correct place after the short shake.
    const lastPointer = lastPointerRef.current
    if (active && lastPointer) {
      pointerTarget = document.elementFromPoint(lastPointer.x, lastPointer.y)
      if (pointerTarget instanceof Element && scope?.contains(pointerTarget)) {
        setPosition(lastPointer.x, lastPointer.y)
        setActive(pointerTarget)
      }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerover', onPointerOver, { passive: true })
    window.addEventListener('pointerout', onPointerOut, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointerup', onUp, { passive: true })
    window.addEventListener('home-logo-pointer', onLogoPointer)
    document.documentElement.addEventListener('mouseleave', onWindowLeave)
    window.addEventListener('blur', onWindowLeave)

    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerover', onPointerOver)
      window.removeEventListener('pointerout', onPointerOut)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('home-logo-pointer', onLogoPointer)
      document.documentElement.removeEventListener('mouseleave', onWindowLeave)
      window.removeEventListener('blur', onWindowLeave)
    }
  }, [active])

  return (
    <div
      data-home-custom-cursor
      data-active={active}
      hidden={!active}
      className="pointer-events-none fixed inset-0 z-[90]"
      aria-hidden="true"
    >
      <div
        ref={positionRef}
        className="fixed left-0 top-0 size-0 opacity-0 transition-opacity duration-100"
        style={{ transform: 'translate3d(0,0,0)' }}
      >
        <span className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2">
          <span
            ref={haloRef}
            className="block size-[34px] rounded-full border bg-[radial-gradient(circle,rgba(255,178,151,0.14),rgba(160,123,250,0.05)_50%,transparent_72%)] shadow-[0_0_17px_rgba(255,176,149,0.2),inset_0_0_14px_rgba(186,139,255,0.12)] transition-[scale,border-color] duration-150"
            style={{ borderColor: 'rgba(255,224,208,0.62)', scale: '1' }}
          />
        </span>
        <span className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2">
          <span
            ref={dotRef}
            className="block size-[5px] rounded-full bg-[#fff5ed] shadow-[0_0_9px_rgba(255,226,205,0.82),0_0_24px_rgba(255,164,141,0.6)] transition-transform duration-100"
            style={{ scale: '1' }}
          />
        </span>
      </div>
    </div>
  )
}
