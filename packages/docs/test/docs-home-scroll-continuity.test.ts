import { describe, expect, it } from 'vitest'

import * as motion from '../lib/home-motion'
import * as scrollSource from '../lib/scroll-source'

const worldAtScroll = (scroll: number, start = 56, heroSpan = 800, end = 7096) => {
  expect(motion.getHomeWorldScrollState).toBeTypeOf('function')
  const state = motion.getHomeWorldScrollState(scroll, start, heroSpan, end)
  return { state, view: motion.getHomeWorldJourney(state.journey, state.transition) }
}

describe('continuous scroll delivery to the camera', () => {
  it('uses the restored native position until Lenis synchronizes, then preserves fractional positions and reversals', () => {
    const createReader = (
      scrollSource as typeof scrollSource & {
        createScrollReader?: (source: ReturnType<typeof scrollSource.createScrollSource>, native: () => number) => () => number
      }
    ).createScrollReader
    expect(createReader).toBeTypeOf('function')
    if (!createReader) return

    const source = scrollSource.createScrollSource()
    let native = 0
    const read = createReader(source, () => native)
    source.publish(0)
    expect(read()).toBe(0)
    // Browser restoration can arrive after Lenis's first zero sample.
    native = 1600
    expect(read()).toBe(1600)
    expect(read()).toBe(1600)
    source.publish(1600.25)
    expect(read()).toBe(1600.25)
    // After handoff, never snap back to the rounded native position or clamp a reversal.
    source.publish(1599.9)
    expect(read()).toBe(1599.9)
    native = 0
    source.publish(0)
    expect(read()).toBe(0)
  })

  it('keeps turning during the subpixel tail of a wheel step even when native scroll stays on the same pixel', () => {
    const source = scrollSource.createScrollSource()
    const frames: ReturnType<typeof worldAtScroll>[] = []
    source.subscribe((scroll) => frames.push(worldAtScroll(scroll)))

    // All three positions round to 519px in the browser; the camera must still advance every time.
    source.publish(519.1)
    source.publish(519.2)
    source.publish(519.3)

    expect(frames).toHaveLength(3)
    for (const [index, transition] of [0.578875, 0.579, 0.579125].entries()) {
      expect(frames[index]!.state.transition).toBeCloseTo(transition, 12)
    }
    for (let index = 1; index < frames.length; index++) {
      const pitchDelta = frames[index]!.view.pitch - frames[index - 1]!.view.pitch
      expect(pitchDelta).toBeGreaterThan(0)
      expect(pitchDelta).toBeLessThan(0.001)
    }
  })

  it('applies fractional reversals and native scroll restoration immediately without a second easing clock', () => {
    const source = scrollSource.createScrollSource()
    expect(source.getScroll()).toBeNull()
    const positions: number[] = []
    source.subscribe((scroll) => positions.push(scroll))

    for (const scroll of [519.3, 519.1, 518.95, 0, 860, 400.25]) {
      source.publish(scroll)
      expect(positions.at(-1)).toBe(scroll)
      expect(source.getScroll()).toBe(scroll)
    }
    expect(positions).toEqual([519.3, 519.1, 518.95, 0, 860, 400.25])
  })

  it('disconnects the old camera subscriber when the homepage unmounts', () => {
    const source = scrollSource.createScrollSource()
    const oldPositions: number[] = []
    const unsubscribe = source.subscribe((scroll) => oldPositions.push(scroll))
    source.publish(400.25)
    unsubscribe()
    const newPositions: number[] = []
    source.subscribe((scroll) => newPositions.push(scroll))
    source.publish(400.5)

    expect(oldPositions).toEqual([400.25])
    expect(newPositions).toEqual([400.5])
    expect(source.getScroll()).toBe(400.5)
  })
})

describe('continuous camera scrub across the hero and content boundary', () => {
  it('uses the same scroll origin for the camera turn and continued ground travel', () => {
    const { state } = worldAtScroll(760)
    expect(state.transition).toBeCloseTo(0.88)
    // 56px integrated acceleration + 48px full-speed travel over a 6440px effective route.
    expect(state.journey).toBeCloseTo(0.016149068322981, 12)
    expect(worldAtScroll(856).state.transition).toBe(1)
    expect(worldAtScroll(856).state.journey).toBeGreaterThan(state.journey)
  })

  it('never parks the camera in the last 18% of the hero while the content keeps scrolling', () => {
    let previous = worldAtScroll(712).view
    expect(previous.pitch).toBe(Math.PI / 2)
    for (let scroll = 720; scroll <= 960; scroll += 8) {
      const { view } = worldAtScroll(scroll)
      expect(view.cameraZ - previous.cameraZ).toBeGreaterThan(0.04)
      expect(view.groundTravel - previous.groundTravel).toBeGreaterThan(0.04)
      expect(view.cameraY).toBe(11)
      expect(view.pitch).toBe(Math.PI / 2)
      previous = view
    }
  })

  it('already moves the terrain before the camera reaches its final overhead shot', () => {
    const turning = worldAtScroll(640).view
    const overhead = worldAtScroll(712).view
    expect(turning.pitch).toBeLessThan(Math.PI / 2)
    expect(turning.groundTravel).toBeGreaterThan(0.01)
    expect(overhead.groundTravel).toBeGreaterThan(turning.groundTravel)
  })

  it('ramps travel speed up without rapidly catching up scroll accumulated before the overhead shot', () => {
    const fullSpeed = worldAtScroll(880).view.groundTravel - worldAtScroll(872).view.groundTravel
    let previous = worldAtScroll(600).view.groundTravel
    for (let scroll = 608; scroll <= 712; scroll += 8) {
      const current = worldAtScroll(scroll).view.groundTravel
      expect(current - previous).toBeGreaterThanOrEqual(0)
      expect(current - previous).toBeLessThanOrEqual(fullSpeed + 1e-10)
      previous = current
    }
  })

  it('keeps the same travel speed on either side of the hero timeline end', () => {
    const before = worldAtScroll(852).view.cameraZ - worldAtScroll(844).view.cameraZ
    const across = worldAtScroll(860).view.cameraZ - worldAtScroll(852).view.cameraZ
    const after = worldAtScroll(868).view.cameraZ - worldAtScroll(860).view.cameraZ
    expect(before).toBeGreaterThan(0)
    expect(across).toBeCloseTo(before, 12)
    expect(after).toBeCloseTo(before, 12)
  })

  it('reverses through the boundary without a different path or a resumed-motion jump', () => {
    const scrolls = [640, 700, 712, 760, 840, 856, 880, 1000]
    const forward = scrolls.map((scroll) => worldAtScroll(scroll).view)
    for (let index = scrolls.length - 1; index >= 0; index--) {
      expect(worldAtScroll(scrolls[index]!).view).toEqual(forward[index])
    }
  })

  it('uses the refreshed viewport and document ranges instead of assuming desktop dimensions', () => {
    for (const [start, heroSpan, end] of [
      [56, 480, 11056],
      [56, 1000, 5056]
    ] as const) {
      const landing = start + heroSpan * 0.82
      const first = worldAtScroll(landing, start, heroSpan, end).view
      const next = worldAtScroll(landing + 16, start, heroSpan, end).view
      expect(first.pitch).toBeCloseTo(Math.PI / 2)
      expect(next.cameraZ).toBeGreaterThan(first.cameraZ)
      expect(first.cameraY).toBe(11)
      expect(next.cameraY).toBe(11)
    }
  })

  it('clamps restored scroll positions and handles collapsed ranges without NaN', () => {
    expect(worldAtScroll(-100).state).toEqual({ transition: 0, journey: 0 })
    expect(worldAtScroll(10000).state).toEqual({ transition: 1, journey: 1 })
    expect(worldAtScroll(56, 56, 0, 56).state).toEqual({ transition: 0, journey: 0 })
    expect(worldAtScroll(57, 56, 0, 56).state).toEqual({ transition: 1, journey: 1 })
  })
})
