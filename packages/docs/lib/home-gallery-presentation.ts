function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

/** Quadratic ease-out preserves a perceptible tail instead of collapsing the final wheel travel into a few frames. */
export function easeHomeScroll(progress: number) {
  const value = clamp01(progress)
  return 1 - (1 - value) ** 2
}

/** Coalesce layout-driven ScrollTrigger refreshes until Lenis has stopped publishing scroll updates. */
export function createHomeLayoutRefreshScheduler(refresh: () => void, delay = 220) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let requested = false

  const schedule = () => {
    if (!requested) return
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      if (!requested) return
      requested = false
      refresh()
    }, delay)
  }

  return {
    request() {
      requested = true
      schedule()
    },
    noteScroll() {
      schedule()
    },
    cancel() {
      requested = false
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    }
  }
}

export const HOME_GALLERY_TEMPLATE_WIDTH = 1440
export const HOME_GALLERY_TEMPLATE_CORNER_RADIUS = 80

/** Prefer the card nearest the viewport, then the one in the direction the reader is travelling. */
export function getHomeGalleryPreparationPriority(top: number, height: number, viewportHeight: number, direction: number) {
  if (![top, height, viewportHeight].every(Number.isFinite) || height <= 0 || viewportHeight <= 0) return Number.POSITIVE_INFINITY
  const bottom = top + height
  if (bottom > 0 && top < viewportHeight) return 0
  const ahead = direction >= 0 ? top >= viewportHeight : bottom <= 0
  const distance = top >= viewportHeight ? top - viewportHeight : -bottom
  return Math.max(0, distance) + (ahead ? 0 : viewportHeight * 1.5)
}

export type HomeGalleryPanelRole = 'primary' | 'secondary' | 'focus' | 'tertiary'

/** Match page travel to the content that actually overflows the scaled reading window. */
export function getHomeGalleryReadingTravel(rootHeight: number, visibleHeight: number, scale: number) {
  if (![rootHeight, visibleHeight, scale].every(Number.isFinite) || rootHeight <= 0 || visibleHeight <= 0 || scale <= 0) return 0
  return Math.ceil(Math.max(0, rootHeight - visibleHeight) * scale)
}

let layoutChangeQueued = false

/** Coalesce card measurements into one page-wide geometry update per animation frame. */
export function scheduleHomeGalleryLayoutChange() {
  if (layoutChangeQueued || typeof window === 'undefined') return
  layoutChangeQueued = true
  window.requestAnimationFrame(() => {
    layoutChangeQueued = false
    window.dispatchEvent(new Event('home-gallery-layout-change'))
  })
}

interface HomeGalleryPanelWidth {
  stageWidth: number
  viewportHeight: number
  ratio: number
  role: HomeGalleryPanelRole
  panelCount: number
  desktop: boolean
}

/** Match each showcase panel's CSS width even while a mobile-only inactive panel is display:none. */
export function getHomeGalleryPanelWidth({ stageWidth, viewportHeight, ratio, role, panelCount, desktop }: HomeGalleryPanelWidth) {
  const stage = Math.max(0, Number.isFinite(stageWidth) ? stageWidth : 0)
  const height = Math.max(0, Number.isFinite(viewportHeight) ? viewportHeight : 0)
  const aspect = Math.max(0, Number.isFinite(ratio) ? ratio : 0)
  if (!stage || !aspect) return 0
  if (panelCount <= 1) return Math.min(stage, height * 0.7 * aspect)
  if (desktop) {
    if (role === 'primary') return Math.min(stage * 0.4, height * 0.66 * aspect)
    if (role === 'secondary') return Math.min(stage * 0.34, height * 0.62 * aspect)
    return stage * (role === 'focus' ? 0.34 : 0.2)
  }
  if (role === 'focus' || role === 'tertiary') return stage * 0.92
  return Math.min(stage, height * 0.66 * aspect)
}

/** Scale the DefaultLayout's 5rem corner radius from its native 1440px KTR canvas. */
export function getHomeGalleryFrameCornerRadius(frameWidth: number) {
  return Math.max(0, frameWidth) * (HOME_GALLERY_TEMPLATE_CORNER_RADIUS / HOME_GALLERY_TEMPLATE_WIDTH)
}

export interface HomeGalleryScrollView {
  scrollY: number
  frameTop: number
  frameHeight: number
  viewportHeight: number
  scrollRange: number
  scrollTravel?: number
}

/** Limit hover browsing to a short viewport-relative nudge, converted into native template pixels. */
export function getHomeGalleryHoverScrollOffset(
  progress: number | undefined,
  scrollRange: number,
  viewportHeight: number,
  contentScale = 1
) {
  if (
    progress === undefined ||
    !Number.isFinite(progress) ||
    !Number.isFinite(scrollRange) ||
    scrollRange <= 0 ||
    !Number.isFinite(viewportHeight) ||
    viewportHeight <= 0 ||
    !Number.isFinite(contentScale) ||
    contentScale <= 0
  ) {
    return 0
  }
  const normalizedProgress = clamp01(progress)
  const maxOffset = Math.min(scrollRange * 0.18, (viewportHeight * 0.08) / contentScale)
  return (0.5 - normalizedProgress) * maxOffset * 2
}

/** Keep page scroll as the base view and constrain the added hover travel to the texture's valid crop. */
export function combineHomeGalleryScrollOffset(pageOffset: number, hoverOffset: number, scrollRange: number) {
  if (!Number.isFinite(scrollRange) || scrollRange <= 0) return 0
  const halfRange = clamp01(scrollRange) / 2
  const base = Number.isFinite(pageOffset) ? pageOffset : 0
  const hover = Number.isFinite(hoverOffset) ? hoverOffset : 0
  return Math.min(halfRange, Math.max(-halfRange, base + hover))
}

/** Pan the original tall KTR document through its viewport while that frame crosses the page. */
export function getHomeGalleryScrollView({
  scrollY,
  frameTop,
  frameHeight,
  viewportHeight,
  scrollRange,
  scrollTravel
}: HomeGalleryScrollView) {
  const travel = Math.max(1, scrollTravel ?? frameHeight + viewportHeight)
  const start = frameTop - viewportHeight * (scrollTravel === undefined ? 1 : 0.1)
  const progress = clamp01((scrollY - start) / travel)
  const range = clamp01(scrollRange)
  const offsetY = range * (0.5 - progress)

  return { progress, offsetY: Math.abs(offsetY) < Number.EPSILON ? 0 : offsetY }
}

export interface HomeGalleryStickyOffset {
  scrollY: number
  frameTop: number
  viewportHeight: number
  scrollTravel: number
}

/** Lock a tall template's reading window to the viewport while the document scrolls through it. */
export function getHomeGalleryStickyOffset({ scrollY, frameTop, viewportHeight, scrollTravel }: HomeGalleryStickyOffset) {
  return clamp01((scrollY - (frameTop - viewportHeight * 0.1)) / Math.max(1, scrollTravel)) * Math.max(0, scrollTravel)
}

export interface HomeGalleryStickyTextPosition extends HomeGalleryStickyOffset {
  textOffset: number
}

/** Side copy lives inside the template's sticky container and follows its exact reading journey. */
export function getHomeGalleryStickyTextTop(position: HomeGalleryStickyTextPosition) {
  return position.frameTop + position.textOffset - position.scrollY + getHomeGalleryStickyOffset(position)
}

/** Compose cached glyph geometry with the live reveal and word-spacing offsets for pointer hit-testing. */
export function getHomeCopyCharacterScreenPosition({
  blockLeft,
  blockTop,
  characterX,
  characterY,
  lineOffsetY = 0,
  wordOffsetX = 0
}: {
  blockLeft: number
  blockTop: number
  characterX: number
  characterY: number
  lineOffsetY?: number
  wordOffsetX?: number
}) {
  return { x: blockLeft + characterX + wordOffsetX, y: blockTop + characterY + lineOffsetY }
}

/** Trigger copy motion only while its actual sticky box enters or crosses the readable viewport. */
export function crossedHomeGalleryStickyTextRevealRange({
  position,
  previousScroll,
  currentScroll,
  viewportHeight
}: {
  position: Omit<HomeGalleryStickyTextPosition, 'scrollY' | 'viewportHeight'> & { textHeight: number }
  previousScroll: number
  currentScroll: number
  viewportHeight: number
}) {
  if (!Number.isFinite(currentScroll) || !Number.isFinite(viewportHeight) || viewportHeight <= 0 || position.textHeight <= 0) return false
  const revealEdge = viewportHeight * 0.95
  const currentTop = getHomeGalleryStickyTextTop({ ...position, scrollY: currentScroll, viewportHeight })
  const previousTop = getHomeGalleryStickyTextTop({
    ...position,
    scrollY: Number.isFinite(previousScroll) ? previousScroll : 0,
    viewportHeight
  })
  const first = Math.min(previousTop, currentTop)
  const last = Math.max(previousTop, currentTop)
  return last >= -position.textHeight && first <= revealEdge
}
