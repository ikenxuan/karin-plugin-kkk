type RevealObserver = Pick<IntersectionObserver, 'observe' | 'unobserve' | 'disconnect'>
type RevealObserverConstructor = new (callback: IntersectionObserverCallback, options?: IntersectionObserverInit) => RevealObserver

/** Reveal each copy block on its first actual viewport entry; never reset it after a fast scroll. */
export function createHomeCopyRevealObserver(
  onReveal: (element: HTMLElement) => void,
  Observer: RevealObserverConstructor = IntersectionObserver
) {
  const revealed = new WeakSet<Element>()
  const observer = new Observer(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || revealed.has(entry.target)) continue
        revealed.add(entry.target)
        observer.unobserve(entry.target)
        onReveal(entry.target as HTMLElement)
      }
    },
    { rootMargin: '100% 0px' }
  )

  return observer
}

/** Include the traversed scroll interval so a large wheel delta cannot jump over hidden copy. */
export function crossedHomeCopyRevealRange({
  elementTop,
  elementHeight,
  previousScroll,
  currentScroll,
  viewportHeight
}: {
  elementTop: number
  elementHeight: number
  previousScroll: number
  currentScroll: number
  viewportHeight: number
}) {
  if (![elementTop, elementHeight, currentScroll, viewportHeight].every(Number.isFinite) || elementHeight <= 0 || viewportHeight <= 0) {
    return false
  }
  const start = elementTop - viewportHeight * 1.15
  const end = elementTop + elementHeight + viewportHeight * 0.15
  const low = Math.min(previousScroll, currentScroll)
  const high = Math.max(previousScroll, currentScroll)
  return (currentScroll >= start && currentScroll <= end) || (Number.isFinite(previousScroll) && low <= end && high >= start)
}
