const ENTRANCE_START_MS = 500
export const HOME_LOADING_PERCENTAGE_ENTRANCE_DURATION_MS = 720
export const HOME_LOADING_PERCENTAGE_BACK_OUT = 0.9

/** Keep the storyboard's last camera cut in step with the DOM percentage entrance. */
export function getHomeLoadingPercentageFrame(fourthElapsedMs: number) {
  const elapsed = Number.isFinite(fourthElapsedMs) ? Math.max(0, fourthElapsedMs - ENTRANCE_START_MS) : 0
  const time = Math.min(1, elapsed / HOME_LOADING_PERCENTAGE_ENTRANCE_DURATION_MS)
  const eased =
    time === 0
      ? 0
      : time === 1
        ? 1
        : 1 + (HOME_LOADING_PERCENTAGE_BACK_OUT + 1) * (time - 1) ** 3 + HOME_LOADING_PERCENTAGE_BACK_OUT * (time - 1) ** 2
  return {
    visible: fourthElapsedMs > ENTRANCE_START_MS,
    complete: time === 1,
    opacity: Math.min(1, Math.max(0, eased)),
    yPercent: 180 * (1 - eased),
    rotationX: -88 * (1 - eased)
  }
}

/** Hand the existing compact rebound to the compositor, without sampling styles on the main thread. */
export function createHomeLoadingPercentageKeyframes(reducedMotion = false): Keyframe[] {
  if (reducedMotion) {
    return [
      { offset: 0, opacity: 0, transform: 'none' },
      { offset: 1, opacity: 1, transform: 'none' }
    ]
  }
  return Array.from({ length: 61 }, (_, index) => {
    const offset = index / 60
    const frame = getHomeLoadingPercentageFrame(ENTRANCE_START_MS + offset * HOME_LOADING_PERCENTAGE_ENTRANCE_DURATION_MS)
    return {
      offset,
      opacity: frame.opacity,
      transform: `translate3d(0, ${frame.yPercent}%, 0) rotateX(${frame.rotationX}deg)`
    }
  })
}
