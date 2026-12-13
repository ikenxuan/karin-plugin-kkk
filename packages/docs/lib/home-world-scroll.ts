export const HOME_OVERHEAD_TRANSITION_END = 0.82

const clampProgress = (progress: number) => Math.min(1, Math.max(0, progress))

interface HomeWorldScrollAnchor {
  scroll: number
  journey: number
}

/** Pure scroll driver: keep Three.js in the lazy world bundle, not the homepage's DOM entry point. */
export function getHomeWorldScrollState(scroll: number, start: number, heroSpan: number, end: number, anchor?: HomeWorldScrollAnchor) {
  const distance = scroll - start
  const travelStart = heroSpan * 0.68
  const travelRamp = heroSpan * (HOME_OVERHEAD_TRANSITION_END - 0.68)
  const routeLength = end - start - travelStart - travelRamp / 2
  const ramp = clampProgress((distance - travelStart) / Math.max(1, travelRamp))
  // Integrate a smoothstep speed ramp. Multiplying accumulated scroll by a gate would cause a catch-up surge.
  const travelled = travelRamp * ramp ** 3 * (1 - ramp / 2) + Math.max(0, distance - travelStart - travelRamp)
  const journey = clampProgress(heroSpan > 0 && routeLength > 0 ? travelled / routeLength : distance / Math.max(1, end - start))
  let anchoredJourney = journey

  if (anchor) {
    const anchorDistance = anchor.scroll - start
    const anchorTravelStart = heroSpan * 0.68
    const anchorTravelRamp = heroSpan * (HOME_OVERHEAD_TRANSITION_END - 0.68)
    const anchorRamp = clampProgress((anchorDistance - anchorTravelStart) / Math.max(1, anchorTravelRamp))
    const anchorTravelled =
      anchorTravelRamp * anchorRamp ** 3 * (1 - anchorRamp / 2) + Math.max(0, anchorDistance - anchorTravelStart - anchorTravelRamp)
    const anchorRouteLength = end - start - anchorTravelStart - anchorTravelRamp / 2
    const baseAtAnchor = clampProgress(
      heroSpan > 0 && anchorRouteLength > 0 ? anchorTravelled / anchorRouteLength : anchorDistance / Math.max(1, end - start)
    )

    if (scroll <= anchor.scroll) {
      anchoredJourney = baseAtAnchor <= 1e-6 ? journey : anchor.journey * clampProgress(journey / baseAtAnchor)
    } else {
      anchoredJourney = anchor.journey + (1 - anchor.journey) * clampProgress((journey - baseAtAnchor) / Math.max(1e-6, 1 - baseAtAnchor))
    }
  }

  return { transition: clampProgress(distance / Math.max(1, heroSpan)), journey: anchoredJourney }
}
