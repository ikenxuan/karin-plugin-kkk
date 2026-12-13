import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createHomeLoadingPercentageKeyframes,
  getHomeLoadingPercentageFrame,
  HOME_LOADING_PERCENTAGE_BACK_OUT
} from '../lib/home-loading-percentage'
import type { HomeLoadingStoryboardState } from '../lib/home-loading-storyboard'
import { KKK_LOGO_PATHS } from '../lib/kkk-logo'

// Only browser scheduling and the canvas boundary are doubled. The actual
// worker, storyboard, camera, path selection and scheduling execute unchanged.
async function startDrawing(visible = true) {
  vi.resetModules()
  let now = 100
  vi.stubGlobal('performance', { now: () => now })
  let nextFrame = 0
  const frames = new Map<number, (time: number) => void>()
  const messages: Array<{ type: string; state: HomeLoadingStoryboardState }> = []
  const strokes: Array<{ path: string; alpha: number; width: number }> = []
  class DrawingPath {
    constructor(readonly path: string) {}
  }
  const context = {
    globalAlpha: 1,
    lineWidth: 0,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    setLineDash: vi.fn(),
    stroke(path: DrawingPath) {
      strokes.push({ path: path.path, alpha: this.globalAlpha, width: this.lineWidth })
    }
  }
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => context) }
  const scope = {
    onmessage: (_event: { data: unknown }) => {},
    postMessage: (message: (typeof messages)[number]) => messages.push(message)
  }
  vi.stubGlobal('self', scope)
  vi.stubGlobal('Path2D', DrawingPath)
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  await import('../lib/home-loading-drawing.worker')
  const windows = Array.from({ length: 3 }, () => ({ start: 0, length: 100, total: 200, cutProgress: 0.7 }))
  scope.onmessage({
    data: { type: 'init', canvas, visible, viewport: { width: 820, height: 680, logoSize: 178.23 }, windows, dpr: 2 }
  })
  return {
    canvas,
    context,
    frames,
    messages,
    strokes,
    send(data: unknown) {
      scope.onmessage({ data })
    },
    tick(delta = 16) {
      now += delta
      const scheduled = frames.entries().next().value
      if (!scheduled) return false
      const [id, callback] = scheduled
      frames.delete(id)
      callback(now)
      return true
    }
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('off-main-thread loading drawing', () => {
  it('requests independent CPU drawing instead of competing with the 3D texture upload queue', async () => {
    const drawing = await startDrawing()
    expect(drawing.canvas.getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true })
    expect(drawing.canvas.width).toBe(1640)
    expect(drawing.canvas.height).toBe(1360)
  })

  it('finishes all four shots without resource callbacks, then hands off one crisp centred mark', async () => {
    const drawing = await startDrawing()
    for (let frame = 0; frame < 250 && drawing.tick(); frame++) {}
    expect([...new Set(drawing.messages.map((message) => message.state.shot))]).toEqual([0, 1, 2, 3])
    expect(drawing.messages.at(-1)).toMatchObject({
      type: 'settled',
      state: { shot: 3, shotProgress: 1, progress: 0, complete: false }
    })
    expect(drawing.frames.size).toBe(0)
    expect(drawing.strokes.slice(-3)).toEqual([2, 1, 0].map((part) => ({ path: KKK_LOGO_PATHS[part], alpha: 1, width: 3.2 })))
  })

  it('pauses a hidden tab without skipping the drawing when the tab returns', async () => {
    const drawing = await startDrawing()
    drawing.tick()
    drawing.tick()
    const beforePause = drawing.context.setLineDash.mock.lastCall
    drawing.send({ type: 'visibility', visible: false })
    expect(drawing.frames.size).toBe(0)
    expect(drawing.tick(60_000)).toBe(false)
    drawing.send({ type: 'visibility', visible: true })
    drawing.tick()
    expect(drawing.context.setLineDash.mock.lastCall).toEqual(beforePause)
    drawing.tick()
    expect(drawing.context.setLineDash.mock.lastCall).not.toEqual(beforePause)
    expect(drawing.messages.at(-1)?.state.shot).toBe(0)
  })

  it('does not start drawing in a background tab before it is visible', async () => {
    const drawing = await startDrawing(false)
    expect(drawing.frames.size).toBe(0)
    expect(drawing.strokes).toHaveLength(0)
    drawing.send({ type: 'visibility', visible: true })
    expect(drawing.tick()).toBe(true)
    expect(drawing.messages[0]?.state.shot).toBe(0)
  })

  it('holds the last camera through the percentage entrance before stopping its worker loop', async () => {
    const drawing = await startDrawing()
    while (drawing.messages.at(-1)?.state.shot !== 3) drawing.tick(10)
    for (let frame = 0; frame < 100; frame++) drawing.tick(10)
    expect(drawing.messages.some((message) => message.type === 'settled')).toBe(false)
    expect(drawing.frames.size).toBe(1)
    for (let frame = 0; frame < 25; frame++) drawing.tick(10)
    expect(drawing.messages.at(-1)).toMatchObject({ type: 'settled', state: { shot: 3, shotProgress: 1 } })
    expect(drawing.frames.size).toBe(0)
  })
})

describe('loading percentage camera and handoff', () => {
  it('gives the browser a complete transform and opacity track instead of requiring per-frame JS writes', () => {
    const keyframes = createHomeLoadingPercentageKeyframes()

    expect(keyframes).toHaveLength(61)
    expect(keyframes[0]).toMatchObject({ offset: 0, opacity: 0, transform: 'translate3d(0, 180%, 0) rotateX(-88deg)' })
    expect(keyframes.at(-1)).toMatchObject({ offset: 1, opacity: 1, transform: 'translate3d(0, 0%, 0) rotateX(0deg)' })
    expect(keyframes[30]!.opacity).toBeCloseTo(getHomeLoadingPercentageFrame(860).opacity)
    expect(keyframes.every((frame) => Object.keys(frame).every((key) => ['offset', 'transform', 'opacity'].includes(key)))).toBe(true)
  })

  it('removes percentage translation and rotation from the reduced-motion browser track', () => {
    expect(createHomeLoadingPercentageKeyframes(true)).toEqual([
      { offset: 0, opacity: 0, transform: 'none' },
      { offset: 1, opacity: 1, transform: 'none' }
    ])
  })

  it('retains the delayed X-axis flip, compact rebound and fully settled final pose', () => {
    expect(getHomeLoadingPercentageFrame(499).visible).toBe(false)
    const start = getHomeLoadingPercentageFrame(500)
    expect(start).toMatchObject({ opacity: 0, complete: false })
    expect(start.yPercent).toBeCloseTo(180)
    expect(start.rotationX).toBeCloseTo(-88)
    const rebound = getHomeLoadingPercentageFrame(860)
    expect(rebound.visible).toBe(true)
    expect(rebound.opacity).toBeCloseTo(0.9875)
    expect(rebound.yPercent).toBeCloseTo(2.25)
    expect(rebound.rotationX).toBeCloseTo(-1.1)
    expect(rebound.complete).toBe(false)
    expect(getHomeLoadingPercentageFrame(1220)).toEqual({ visible: true, complete: true, opacity: 1, yPercent: 0, rotationX: -0 })
    expect(getHomeLoadingPercentageFrame(10_000)).toEqual(getHomeLoadingPercentageFrame(1220))
  })

  it('keeps percentage rebound compact enough to read as one glyph instead of a translucent duplicate', () => {
    const frames = Array.from({ length: 61 }, (_, index) => getHomeLoadingPercentageFrame(500 + index * 12))

    expect(HOME_LOADING_PERCENTAGE_BACK_OUT).toBe(0.9)
    expect(Math.min(...frames.map(({ yPercent }) => yPercent))).toBeGreaterThan(-7)
    expect(Math.max(...frames.map(({ rotationX }) => rotationX))).toBeLessThan(3.5)
  })
})
