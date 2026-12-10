import { describe, expect, it, vi } from 'vitest'

import { createHomeCopyRevealObserver, crossedHomeCopyRevealRange } from '../lib/home-copy-reveal'

describe('homepage copy reveal', () => {
  it('reveals a visible block once and unobserves it so a fast scroll cannot reset it to hidden', () => {
    let callback: IntersectionObserverCallback | undefined
    const observe = vi.fn()
    const unobserve = vi.fn()
    const disconnect = vi.fn()
    class FakeObserver {
      constructor(next: IntersectionObserverCallback, _options?: IntersectionObserverInit) {
        callback = next
      }
      observe = observe
      unobserve = unobserve
      disconnect = disconnect
    }

    const reveal = vi.fn()
    const observer = createHomeCopyRevealObserver(reveal, FakeObserver)
    const target = {} as HTMLElement
    observer.observe(target)
    const entry = { target, isIntersecting: true } as unknown as IntersectionObserverEntry

    callback?.([entry], {} as IntersectionObserver)
    callback?.([entry], {} as IntersectionObserver)

    expect(observe).toHaveBeenCalledOnce()
    expect(unobserve).toHaveBeenCalledOnce()
    expect(reveal).toHaveBeenCalledExactlyOnceWith(target)
    observer.disconnect()
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it('reveals copy crossed by one large scroll step even when its destination is already past the viewport', () => {
    expect(
      crossedHomeCopyRevealRange({
        elementTop: 2400,
        elementHeight: 120,
        previousScroll: 300,
        currentScroll: 3300,
        viewportHeight: 800
      })
    ).toBe(true)
    expect(
      crossedHomeCopyRevealRange({
        elementTop: 2400,
        elementHeight: 120,
        previousScroll: 0,
        currentScroll: 200,
        viewportHeight: 800
      })
    ).toBe(false)
    expect(
      crossedHomeCopyRevealRange({
        elementTop: 2400,
        elementHeight: 120,
        previousScroll: Number.NaN,
        currentScroll: 1950,
        viewportHeight: 800
      })
    ).toBe(true)
  })
})
