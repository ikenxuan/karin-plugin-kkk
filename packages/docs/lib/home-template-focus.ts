export interface HomeTemplateFocusFrame {
  rootHeight: number
  targetTop: number
  viewportHeight: number
  targetPosition?: number
}

interface HomeTemplateComposedOffset {
  baseOffset: number
  pageOffset: number
  interactionOffset: number
  maxOffset: number
}

interface HomeTemplateReadingIntent {
  manualProgress: number | undefined
  selectionIntent: number
  currentIntent: number
}

/** Lenis may keep moving after the gesture that started it; only a newer user intent should cancel manual reading. */
export function shouldResumeHomeTemplatePageReading({ manualProgress, selectionIntent, currentIntent }: HomeTemplateReadingIntent) {
  return manualProgress !== undefined && selectionIntent !== currentIntent
}

/** Preserve the page-driven reading position while adding pointer browsing within the template bounds. */
export function getHomeTemplateComposedOffset({ baseOffset, pageOffset, interactionOffset, maxOffset }: HomeTemplateComposedOffset) {
  if (![baseOffset, pageOffset, interactionOffset, maxOffset].every(Number.isFinite)) return 0
  const maximum = Math.max(0, maxOffset)
  return Math.min(maximum, Math.max(0, baseOffset + pageOffset + interactionOffset))
}

/** Convert the visible combined template position into a normalized reading position. */
export function getHomeTemplateReadingProgress({ baseOffset, pageOffset, interactionOffset, maxOffset }: HomeTemplateComposedOffset) {
  if (![baseOffset, pageOffset, interactionOffset, maxOffset].every(Number.isFinite) || maxOffset <= 0) return 0
  return getHomeTemplateComposedOffset({ baseOffset, pageOffset, interactionOffset, maxOffset }) / maxOffset
}

/** Select an absolute template position while preserving the live page-scroll base. */
export function getHomeTemplateSelectionOffset({
  progress,
  baseOffset,
  pageOffset,
  maxOffset
}: Omit<HomeTemplateComposedOffset, 'interactionOffset'> & { progress: number }) {
  if (![progress, baseOffset, pageOffset, maxOffset].every(Number.isFinite) || maxOffset <= 0) return 0
  const targetOffset = Math.min(1, Math.max(0, progress)) * maxOffset
  const currentBase = getHomeTemplateComposedOffset({ baseOffset, pageOffset, interactionOffset: 0, maxOffset })
  return targetOffset - currentBase
}

/** Pointer browsing nudges the selected view, not an unrelated page position, and never exposes blank crop edges. */
export function getHomeTemplateInteractionTarget({
  baseOffset,
  pageOffset,
  maxOffset,
  manualProgress,
  hoverOffset = 0
}: Omit<HomeTemplateComposedOffset, 'interactionOffset'> & { manualProgress?: number; hoverOffset?: number }) {
  if (![baseOffset, pageOffset, maxOffset, hoverOffset].every(Number.isFinite) || maxOffset <= 0) return 0
  const base = getHomeTemplateComposedOffset({ baseOffset, pageOffset, interactionOffset: 0, maxOffset })
  const manual =
    manualProgress === undefined ? 0 : getHomeTemplateSelectionOffset({ progress: manualProgress, baseOffset, pageOffset, maxOffset })
  return Math.min(maxOffset - base, Math.max(-base, manual + hoverOffset))
}

/** Cached sticky geometry also works when the pointer is stationary and the page moves beneath it. */
export function getHomeTemplatePointerProgress(pointerY: number, frameTop: number, frameHeight: number) {
  if (![pointerY, frameTop, frameHeight].every(Number.isFinite) || frameHeight <= 0) return undefined
  const progress = (pointerY - frameTop) / frameHeight
  return progress < 0 || progress > 1 ? undefined : progress
}

/** Keep a selected line inside a clipped KTR viewport while placing it at a readable position. */
export function getHomeTemplateFocusOffset({ rootHeight, targetTop, viewportHeight, targetPosition = 0.5 }: HomeTemplateFocusFrame) {
  if (
    ![rootHeight, targetTop, viewportHeight, targetPosition].every(Number.isFinite) ||
    viewportHeight <= 0 ||
    rootHeight <= viewportHeight
  ) {
    return 0
  }

  const maxOffset = rootHeight - viewportHeight
  const visiblePosition = Math.min(1, Math.max(0, targetPosition))
  return Math.min(maxOffset, Math.max(0, targetTop - viewportHeight * visiblePosition))
}

interface HomeTemplateFocusView {
  rootWidth: number
  rootHeight: number
  viewportWidth: number
  viewportHeight: number
  targetX?: number
  targetY?: number
  targetPosition?: number
  zoom?: number
}

/** Magnify a crop of the original canvas; keep its layout and both crop edges intact. */
export function getHomeTemplateFocusView({
  rootWidth,
  rootHeight,
  viewportWidth,
  viewportHeight,
  targetX,
  targetY,
  targetPosition,
  zoom = 1
}: HomeTemplateFocusView) {
  const scale = (viewportWidth / rootWidth) * Math.max(1, zoom)
  const visibleWidth = Math.min(rootWidth, viewportWidth / scale)
  const visibleHeight = Math.min(rootHeight, viewportHeight / scale)
  const x = targetX === undefined ? 0 : Math.min(rootWidth - visibleWidth, Math.max(0, targetX - visibleWidth / 2))
  const y =
    targetY === undefined
      ? 0
      : getHomeTemplateFocusOffset({ rootHeight, targetTop: targetY, viewportHeight: visibleHeight, targetPosition })

  return { scale, x, y, visibleHeight }
}
