import { describe, expect, it } from 'vitest'

import {
  createHomeLoadingStoryboard,
  getHomeLoadingShotFrame,
  getHomeLoadingStrokeWindow,
  shouldShowHomeLoadingPercentage,
  HOME_LOADING_SHOT_COUNT
} from '../lib/home-loading-storyboard'

describe('four-shot homepage loading story', () => {
  it('brings in the percentage only after the fourth camera is halfway through its aggregation', () => {
    for (const shot of [0, 1, 2]) expect(shouldShowHomeLoadingPercentage(shot, 1)).toBe(false)
    expect(shouldShowHomeLoadingPercentage(3, 0.49)).toBe(false)
    expect(shouldShowHomeLoadingPercentage(3, 0.5)).toBe(true)
    expect(shouldShowHomeLoadingPercentage(3, 1)).toBe(true)
    expect(shouldShowHomeLoadingPercentage(3, 0, true)).toBe(true)
  })

  it('cuts at the measured screen exit without retiming the comfortable drawing curve', () => {
    const story = createHomeLoadingStoryboard()
    story.setCutProgress([0.72, 0.7, 0.68])
    const shots = new Set<number>()
    for (let time = 10; time <= 3090; time += 10) {
      const state = story.advance(10, 1, true)
      shots.add(state.shot)
      expect(state.complete, `at ${time} ms`).toBe(false)
      expect(state.shot).toBe(time < 720 ? 0 : time < 1420 ? 1 : time < 2100 ? 2 : 3)
      if (time === 500) {
        expect(state.shotProgress).toBe(0.5)
        expect(getHomeLoadingShotFrame(0, state.shotProgress).parts[0]!.draw).toBe(0.9375)
      }
    }
    expect(HOME_LOADING_SHOT_COUNT).toBe(4)
    expect([...shots]).toEqual([0, 1, 2, 3])
    expect(story.advance(10, 1, true)).toEqual({ shot: 3, shotProgress: 1, shotElapsedMs: 1000, progress: 1, complete: true })
  })

  it('measures the stroke cap leaving the real viewport, excluding the slow offscreen tail', () => {
    // In this measured camera the analytic path projects to (229.6, distance - 100).
    const path = {
      getTotalLength: () => 1000,
      getPointAtLength: (distance: number) => ({ x: 0, y: 7.37 + (distance - 317.6) / 10 })
    }
    const window = getHomeLoadingStrokeWindow(path, 0, { width: 820, height: 680, logoSize: 178.23 })
    expect(window.start).toBeCloseTo(88, 3)
    expect(window.length).toBeCloseTo(704, 3)
    const cutDraw = 1 - (1 - window.cutProgress) ** 4
    expect(window.start + window.length * cutDraw - 100).toBeCloseTo(681.6, 3)
    expect(window.cutProgress).toBeLessThan(0.7)
    const story = createHomeLoadingStoryboard()
    story.setCutProgress([window.cutProgress, 1, 1])
    let elapsed = 0
    while (elapsed + 50 < window.cutProgress * 1000) {
      story.advance(50, 0.1, false)
      elapsed += 50
    }
    expect(story.advance(window.cutProgress * 1000 - elapsed, 0.1, false).shot).toBe(1)
  })

  it('bounds native SVG measurements while retaining a precise screen-exit cut', () => {
    let pointQueries = 0
    const path = {
      getTotalLength: () => 1000,
      getPointAtLength: (distance: number) => {
        pointQueries++
        return { x: 0, y: 7.37 + (distance - 317.6) / 10 }
      }
    }
    const measured = getHomeLoadingStrokeWindow(path, 0, { width: 820, height: 680, logoSize: 178.23 })
    const exitY = measured.start + measured.length * (1 - (1 - measured.cutProgress) ** 4) - 100
    expect(exitY).toBeCloseTo(681.6, 3)
    expect(pointQueries).toBeLessThanOrEqual(128)
  })

  it('keeps cutting while downloads stall, instead of holding a completed out-of-screen stroke', () => {
    const story = createHomeLoadingStoryboard()
    const shots = new Set<number>()
    for (let frame = 0; frame < 500; frame++) {
      const state = story.advance(10, 0.12, false)
      shots.add(state.shot)
      if (state.shot < 3) expect(state.shotProgress).toBeLessThan(1)
    }
    const waiting = story.advance(10, 0.12, false)
    expect([...shots]).toEqual([0, 1, 2, 3])
    expect(waiting.shot).toBe(3)
    expect(waiting.shotProgress).toBe(1)
    expect(waiting.complete).toBe(false)
    expect(waiting.progress).toBeCloseTo(0.12)
    expect(story.advance(10, 0.08, false)).toEqual(waiting)
  })

  it('does not replay the drawings when the stalled scene becomes ready', () => {
    const story = createHomeLoadingStoryboard()
    for (let frame = 0; frame < 600; frame++) story.advance(10, 0.04, false)
    const resumed = story.advance(10, 1, true)
    expect(resumed).toEqual({ shot: 3, shotProgress: 1, shotElapsedMs: 1000, progress: 1, complete: true })
  })

  it('holds the finished centred frame until decoding and the prepared scene are actually ready', () => {
    const story = createHomeLoadingStoryboard()
    for (let frame = 0; frame < 600; frame++) story.advance(10, 1, false)
    expect(story.advance(10, 1, false)).toEqual({ shot: 3, shotProgress: 1, shotElapsedMs: 1000, progress: 1, complete: false })
    expect(story.advance(10, 1, true).complete).toBe(true)
    expect(story.advance(10, 0, false).complete).toBe(true)
  })

  it('does not skip its current shot when a background tab resumes after a long frame gap', () => {
    const story = createHomeLoadingStoryboard()
    const resumed = story.advance(60_000, 1, true)
    expect(resumed.shot).toBe(0)
    expect(resumed.shotProgress).toBeLessThan(0.1)
    expect(resumed.complete).toBe(false)
  })

  it('preserves wall-clock timing and cut overshoot at ordinary 20fps', () => {
    const story = createHomeLoadingStoryboard()
    const reference = createHomeLoadingStoryboard()
    const shots = new Set<number>()
    for (let time = 50; time <= 4000; time += 50) {
      const state = story.advance(50, 1, true)
      shots.add(state.shot)
      for (let step = 0; step < 5; step++) reference.advance(10, 1, true)
      expect(state).toEqual(reference.advance(0, 1, true))
    }
    expect([...shots]).toEqual([0, 1, 2, 3])
    expect(story.advance(50, 1, true)).toEqual({ shot: 3, shotProgress: 1, shotElapsedMs: 1000, progress: 1, complete: true })
  })

  it('collapses camera movement for reduced motion but still waits for the real scene', () => {
    const story = createHomeLoadingStoryboard(true)
    expect(story.advance(16, 0.4, false)).toEqual({ shot: 3, shotProgress: 1, shotElapsedMs: 1000, progress: 0.4, complete: false })
    expect(story.advance(16, 1, true)).toEqual({ shot: 3, shotProgress: 1, shotElapsedMs: 1000, progress: 1, complete: true })
  })

  it('ignores invalid clock and resource values instead of corrupting visible progress', () => {
    const story = createHomeLoadingStoryboard()
    expect(story.advance(Number.NaN, Number.NaN, false)).toEqual({
      shot: 0,
      shotProgress: 0,
      shotElapsedMs: 0,
      progress: 0,
      complete: false
    })
    expect(story.advance(-100, 2, false).progress).toBe(1)
    expect(story.advance(Number.POSITIVE_INFINITY, 1, false).progress).toBe(1)
    expect(story.advance(10, -1, false).progress).toBe(1)
  })
})

describe('sequential hard cuts and continuous corner strokes', () => {
  it.each([0, 1, 2])('draws only cropped corner segment %i before the cut', (shot) => {
    const early = getHomeLoadingShotFrame(shot, 0.2)
    const late = getHomeLoadingShotFrame(shot, 0.95)

    expect(early.parts.filter((part) => part.opacity > 0)).toHaveLength(1)
    expect(early.parts[shot]!.draw).toBeGreaterThan(0.5)
    expect(early.parts[shot]!.draw).toBeLessThan(late.parts[shot]!.draw)
    expect(late.parts[shot]!.draw).toBeLessThan(1)
    expect(getHomeLoadingShotFrame(shot, 1).parts[shot]!.draw).toBe(1)
    expect(late.camera).toEqual(getHomeLoadingShotFrame(shot, 0).camera)
    expect(late.camera.scale).toBeGreaterThan(2)
    expect(late.camera).toEqual(getHomeLoadingShotFrame(shot, 0.001).camera)
  })

  it.each([
    [1280, 800, 176],
    [390, 844, 128],
    [2560, 1080, 176]
  ])('aligns the outgoing and incoming edges on a %i × %i screen', (width, height, logoSize) => {
    const view = { width, height, logoSize }
    const middleExit = getHomeLoadingShotFrame(0, 1, false, view).camera
    const lowerEntry = getHomeLoadingShotFrame(1, 0, false, view).camera
    const upperEntry = getHomeLoadingShotFrame(2, 0, false, view).camera
    const base = logoSize / 178.23
    const project = (pose: typeof middleExit, x: number, y: number) => ({
      x: width / 2 + (pose.x + (x - 89.115) * pose.scale) * base,
      y: height / 2 + (pose.y + (y - 89.115) * pose.scale) * base
    })

    // The two downstrokes cross the screen edges at the same x, and the
    // second and third shots carry their horizontals at the same y.
    expect(project(middleExit, 0, 7.37).x).toBeCloseTo(width * 0.28)
    expect(project(lowerEntry, 0, 178.23).x).toBeCloseTo(width * 0.28)
    expect(project(lowerEntry, 12.96, 178.23).y).toBeCloseTo(height * 0.64)
    expect(project(upperEntry, 170.85, 0).y).toBeCloseTo(height * 0.64)
    expect(project(middleExit, 0, 56.59).y).toBeGreaterThan(height)
    expect(project(lowerEntry, 64.38, 178.23).x).toBeGreaterThan(width)
    expect(project(upperEntry, 55.72, 0).x).toBeLessThan(0)
    expect(project(upperEntry, 122.32, 65.95).y).toBeGreaterThan(height)
    expect(middleExit).not.toEqual(lowerEntry)
    expect(lowerEntry).not.toEqual(upperEntry)
  })

  it('aggregates all three independent outlines into the centred hand-off frame', () => {
    const arriving = getHomeLoadingShotFrame(3, 0.72)
    const settled = getHomeLoadingShotFrame(3, 1)

    expect(arriving.parts.every((part) => part.draw === 1)).toBe(true)
    expect(arriving.camera.scale).toBeGreaterThan(settled.camera.scale)
    expect(settled.camera).toEqual({ x: 0, y: 0, scale: 1 })
    expect(settled.parts.map((part) => part.opacity)).toEqual([1, 1, 1])
    expect(getHomeLoadingShotFrame(3, 0).camera).toEqual(getHomeLoadingShotFrame(2, 1).camera)
  })

  it('keeps all three complete original silhouettes static and centred for reduced motion', () => {
    for (let shot = 0; shot < 4; shot++) {
      const frame = getHomeLoadingShotFrame(shot, 0.3, true)
      expect(frame.camera).toEqual({ x: 0, y: 0, scale: 1 })
      expect(frame.parts.map((part) => part.opacity)).toEqual([1, 1, 1])
      expect(frame.parts.every((part) => part.draw === 1)).toBe(true)
    }
  })
})
