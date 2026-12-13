export const HOME_LOADING_SHOT_COUNT = 4
// The reference pace of the drawing curve, not a minimum duration for a cut.
export const HOME_LOADING_DRAW_DURATION_MS = 1000
export const HOME_LOADING_STROKE_WIDTH = 3.2

const LOGO_CENTER = 89.115
// Exact GSAP power3.out, shared with the drawing worker without loading a DOM animation runtime there.
const easeOut = (progress: number) => 1 - (1 - progress) ** 4

type CameraPose = { x: number; y: number; scale: number }

export interface HomeLoadingViewport {
  width: number
  height: number
  logoSize: number
}

// Open paths follow only the requested corners, in drawing order. Every control
// point is an exact (occasionally reversed) edge from KKK_LOGO_PATHS.
export const HOME_LOADING_CORNERS = [
  { part: 2, path: 'M174.85,164.3L12.66,2.17C8.03,-2.46,0,.82,0,7.37V56.59' },
  { part: 1, path: 'M.03,114.05L0,165.47C.02,172.51,5.92,178.21,12.96,178.23H64.38' },
  { part: 0, path: 'M55.72,0H170.85C177.42,0,180.7,7.95,176.04,12.58L122.32,65.95' }
] as const

export interface HomeLoadingShotFrame {
  camera: CameraPose
  cornerOpacity: number
  parts: { draw: number; opacity: number }[]
}

export interface HomeLoadingStoryboardState {
  shot: number
  shotProgress: number
  shotElapsedMs: number
  progress: number
  complete: boolean
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0))

const CAMERA_CENTRE: CameraPose = { x: 0, y: 0, scale: 1 }

export const shouldShowHomeLoadingPercentage = (shot: number, shotProgress: number, reducedMotion = false) =>
  shot === 3 && (reducedMotion || shotProgress >= 0.5)

/**
 * Return one drawing shot. Frames zero through two are static, overscanned
 * close-ups; shot three alone pulls those exact paths into the oversized mark.
 * The downstroke has the same screen x across cut one; the horizontal stroke
 * has the same screen y across cut two, including on portrait screens.
 */
export function getHomeLoadingShotFrame(
  shotIndex: number,
  progress: number,
  reducedMotion = false,
  viewport: HomeLoadingViewport = { width: 1280, height: 800, logoSize: 176 }
): HomeLoadingShotFrame {
  const shot = Math.min(3, Math.max(0, Math.trunc(Number.isFinite(shotIndex) ? shotIndex : 0)))
  const amount = clamp(progress)
  if (reducedMotion) {
    return {
      camera: CAMERA_CENTRE,
      cornerOpacity: 0,
      parts: HOME_LOADING_CORNERS.map(() => ({ draw: 1, opacity: 1 }))
    }
  }

  const baseScale = Math.max(1, viewport.logoSize) / 178.23
  const scale = Math.max(viewport.width / 82, viewport.height / 68) / baseScale
  const focus = (x: number, y: number, screenX: number, screenY: number): CameraPose => ({
    x: (screenX - viewport.width / 2) / baseScale - (x - LOGO_CENTER) * scale,
    y: (screenY - viewport.height / 2) / baseScale - (y - LOGO_CENTER) * scale,
    scale
  })
  const shotCameras = [
    focus(0, 7.37, viewport.width * 0.28, viewport.height * 0.32),
    focus(0, 178.23, viewport.width * 0.28, viewport.height * 0.64),
    focus(170.85, 0, viewport.width * 0.72, viewport.height * 0.64)
  ] as const

  let camera: CameraPose
  if (shot < 3) {
    camera = shotCameras[shot]!
  } else {
    // The final pose begins exactly where the upper-right detail left the camera.
    const from = shotCameras[2]
    const settle = easeOut(clamp(amount / 0.84))
    camera =
      settle === 1
        ? CAMERA_CENTRE
        : {
            x: from.x * (1 - settle),
            y: from.y * (1 - settle),
            scale: from.scale + (1 - from.scale) * settle
          }
  }

  const parts = HOME_LOADING_CORNERS.map((_, order) => ({
    draw: shot === 3 ? 1 : order === shot ? easeOut(amount) : 0,
    opacity: shot === 3 ? (order === 2 ? 1 : easeOut(clamp((amount - 0.04 - order * 0.03) / 0.24))) : Number(order === shot)
  }))

  return {
    camera,
    cornerOpacity: shot < 3 ? 1 : 1 - easeOut(clamp(amount / 0.2)),
    parts
  }
}

/** Measure once on resize. Keep the original easing domain, but cut when the round tip leaves the real viewport. */
export function getHomeLoadingStrokeWindow(
  path: { getTotalLength(): number; getPointAtLength(distance: number): { x: number; y: number } },
  shot: number,
  viewport: HomeLoadingViewport
) {
  const { camera } = getHomeLoadingShotFrame(shot, 0, false, viewport)
  const baseScale = viewport.logoSize / 178.23
  const total = path.getTotalLength()
  const inside = (distance: number, margin: number) => {
    const point = path.getPointAtLength(distance)
    const x = viewport.width / 2 + (camera.x + (point.x - LOGO_CENTER) * camera.scale) * baseScale
    const y = viewport.height / 2 + (camera.y + (point.y - LOGO_CENTER) * camera.scale) * baseScale
    return x >= -margin && x <= viewport.width + margin && y >= -margin && y <= viewport.height + margin
  }
  // Each of the three convex corner paths has one contiguous visible interval.
  // Find that interval cheaply; the same exact bisection still resolves its screen exit.
  const samples = 32
  const boundary = (from: number, to: number, startsInside: boolean, margin: number) => {
    let low = from
    let high = to
    for (let step = 0; step < 20; step++) {
      const middle = (low + high) / 2
      if (inside(middle, margin) === startsInside) low = middle
      else high = middle
    }
    return (low + high) / 2
  }
  let first = -1
  let last = -1
  for (let sample = 0; sample <= samples; sample++) {
    if (!inside((sample / samples) * total, 12)) continue
    if (first < 0) first = sample
    last = sample
  }
  if (first < 0) return { total, start: 0, length: 0, cutProgress: 0 }
  const start = first === 0 ? 0 : boundary(((first - 1) / samples) * total, (first / samples) * total, false, 12)
  const end = last === samples ? total : boundary((last / samples) * total, ((last + 1) / samples) * total, true, 12)
  const visibleEnd = inside(end, HOME_LOADING_STROKE_WIDTH / 2)
    ? end
    : boundary((start + end) / 2, end, true, HOME_LOADING_STROKE_WIDTH / 2)
  const visibleDraw = clamp((visibleEnd - start) / Math.max(0.0001, end - start))
  // Exact inverse of power3.out. Shortening the time axis preserves every earlier pen position and velocity.
  const cutProgress = 1 - Math.pow(1 - visibleDraw, 0.25)
  return { total, start, length: end - start, cutProgress }
}

/**
 * Wall-clock storyboard. The three close-ups cut as soon as their final
 * visible stroke leaves frame; only the aggregated mark waits for the scene
 * to be ready before its hand-off.
 */
export function createHomeLoadingStoryboard(reducedMotion = false) {
  let shot = 0
  let elapsed = 0
  let resourceProgress = 0
  let complete = false
  let cutProgress = [1, 1, 1]

  const getState = (ready: boolean): HomeLoadingStoryboardState => {
    const shotProgress = clamp(elapsed / HOME_LOADING_DRAW_DURATION_MS)
    return {
      shot,
      shotProgress,
      shotElapsedMs: elapsed,
      progress: resourceProgress,
      complete: complete || (shot === 3 && shotProgress === 1 && ready)
    }
  }

  return {
    setCutProgress(cuts: readonly number[]) {
      cutProgress = [0, 1, 2].map((index) => clamp(cuts[index] ?? 1))
    },
    advance(deltaMs: number, realProgress: number, ready: boolean): HomeLoadingStoryboardState {
      if (complete) return getState(ready)
      resourceProgress = Math.max(resourceProgress, clamp(realProgress))
      if (reducedMotion) {
        shot = 3
        elapsed = HOME_LOADING_DRAW_DURATION_MS
        complete = ready
        return getState(ready)
      }

      // Do not fast-forward all four cuts after a suspended tab resumes.
      const delta = Number.isFinite(deltaMs) ? (deltaMs > 250 ? 32 : Math.max(0, deltaMs)) : 0
      resourceProgress = Math.max(resourceProgress, clamp(realProgress))
      let remaining = delta
      while (remaining > 0 && shot < HOME_LOADING_SHOT_COUNT - 1) {
        const toCut = Math.max(0, HOME_LOADING_DRAW_DURATION_MS * cutProgress[shot]! - elapsed)
        if (remaining < toCut) {
          elapsed += remaining
          remaining = 0
        } else {
          remaining -= toCut
          shot += 1
          elapsed = 0
        }
      }
      if (shot === HOME_LOADING_SHOT_COUNT - 1) elapsed = Math.min(HOME_LOADING_DRAW_DURATION_MS, elapsed + remaining)
      if (shot === HOME_LOADING_SHOT_COUNT - 1 && elapsed >= HOME_LOADING_DRAW_DURATION_MS && ready) complete = true

      return getState(ready)
    }
  }
}
