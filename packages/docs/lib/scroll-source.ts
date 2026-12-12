/** Scroll position shared without running React renders on each animation frame. */
export function createScrollSource() {
  let currentScroll: number | null = null
  const listeners = new Set<(scroll: number) => void>()
  return {
    getScroll: () => currentScroll,
    publish(scroll: number) {
      if (scroll === currentScroll) return
      currentScroll = scroll
      for (const listener of listeners) listener(scroll)
    },
    subscribe(listener: (scroll: number) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}

/** Use native restoration until the shared clock catches up, then retain Lenis's subpixel precision. */
export function createScrollReader(source: ReturnType<typeof createScrollSource> | null, native = () => window.scrollY) {
  let synchronized = false
  return () => {
    const position = source?.getScroll()
    if (position === null || position === undefined) return native()
    if (!synchronized) {
      const restored = native()
      if (Math.abs(position - restored) > 1 || (position === 0 && restored === 0)) return restored
      synchronized = true
    }
    return position
  }
}
