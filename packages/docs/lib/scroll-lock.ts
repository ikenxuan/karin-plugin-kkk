interface ScrollDriver {
  stop: () => void
  start: () => void
}

/** Loading can acquire its lock before the parent effect creates Lenis. */
export function createScrollLock() {
  let driver: ScrollDriver | undefined
  const locks = new Set<symbol>()
  return {
    connect(next: ScrollDriver) {
      driver = next
      if (locks.size) driver.stop()
      return () => {
        if (driver === next) driver = undefined
      }
    },
    acquire() {
      const token = Symbol('scroll-lock')
      locks.add(token)
      if (locks.size === 1) driver?.stop()
      return () => {
        if (locks.delete(token) && locks.size === 0) driver?.start()
      }
    }
  }
}
