export interface HomeScrollActivity {
  active: boolean
  started: boolean
  settled: boolean
}

/** Keep pointer-driven text effects still until the shared scroll samples have gone quiet. */
export function createHomeScrollActivityTracker(idleDelay = 80) {
  let active = false
  let lastScrollAt = 0

  return {
    update(scrollChanged: boolean, now: number): HomeScrollActivity {
      if (scrollChanged) {
        const started = !active
        active = true
        lastScrollAt = now
        return { active, started, settled: false }
      }

      if (active && now - lastScrollAt >= idleDelay) {
        active = false
        return { active, started: false, settled: true }
      }

      return { active, started: false, settled: false }
    }
  }
}
