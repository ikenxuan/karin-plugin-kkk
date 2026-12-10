import { afterEach, describe, expect, it, vi } from 'vitest'

import { drawHomeLoadingPercentage, getHomeLoadingPercentageFrame, HOME_LOADING_PERCENTAGE_BACK_OUT } from '../lib/home-loading-percentage'
import type { HomeLoadingStoryboardState } from '../lib/home-loading-storyboard'
import { KKK_LOGO_PATHS } from '../lib/kkk-logo'

// Only the browser drawing/message boundary is doubled. The actual worker,
// storyboard, camera, path selection and scheduling all execute unchanged.
async function startDrawing(visible = true, percentage?: object) {
  vi.resetModules()
  let now = 100
  let nextFrame = 0
  const frames = new Map<number, (time: number) => void>()
  const messages: Array<{ type: string; state: HomeLoadingStoryboardState }> = []
  const strokes: Array<{ path: string; alpha: number; width: number }> = []
  const images: unknown[][] = []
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
    transform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
    drawImage(...args: unknown[]) {
      images.push(args)
    },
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
    data: { type: 'init', canvas, visible, viewport: { width: 820, height: 680, logoSize: 178.23 }, windows, dpr: 2, percentage }
  })
  return {
    canvas,
    context,
    frames,
    messages,
    strokes,
    images,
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
  it('requests independent CPU raster work instead of competing with the 3D texture upload queue', async () => {
    const drawing = await startDrawing()
    expect(drawing.canvas.getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true })
    expect(drawing.canvas.width).toBe(1640)
    expect(drawing.canvas.height).toBe(1360)
  })

  it('finishes all four shots without resource callbacks, then leaves a crisp centred mark without a perpetual loop', async () => {
    const drawing = await startDrawing()
    for (let frame = 0; frame < 250 && drawing.tick(); frame++) {}
    expect([...new Set(drawing.messages.map((message) => message.state.shot))]).toEqual([0, 1, 2, 3])
    expect(drawing.messages).toHaveLength(6)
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

  it('draws the percentage on the same worker frame as the pullback, without main-thread animation callbacks', async () => {
    const bitmap = { width: 264, height: 200, close: vi.fn() }
    const drawing = await startDrawing(true, { bitmap, width: 128, height: 96, padding: 2, bottom: 48, dpr: 2 })
    while (drawing.messages.at(-1)?.state.shot !== 3) drawing.tick(10)
    for (let frame = 0; frame < 49; frame++) drawing.tick(10)
    expect(drawing.images).toHaveLength(0)
    for (let frame = 0; frame < 5; frame++) drawing.tick(10)
    expect(drawing.images.length).toBeGreaterThan(0)
    expect(drawing.images.every(([image]) => image === bitmap)).toBe(true)
    expect(drawing.messages.some((message) => message.type === 'settled')).toBe(false)
  })

  it('keeps the fourth frame until the percentage finishes its rebound before handing the image back to the DOM', async () => {
    const bitmap = { width: 264, height: 200, close: vi.fn() }
    const drawing = await startDrawing(true, { bitmap, width: 128, height: 96, padding: 2, bottom: 48, dpr: 2 })
    while (drawing.messages.at(-1)?.state.shot !== 3) drawing.tick(10)
    for (let frame = 0; frame < 100; frame++) drawing.tick(10)
    expect(drawing.messages.some((message) => message.type === 'settled')).toBe(false)
    expect(drawing.frames.size).toBe(1)
    for (let frame = 0; frame < 25; frame++) drawing.tick(10)
    expect(drawing.messages.at(-1)).toMatchObject({ type: 'settled', state: { shot: 3, shotProgress: 1 } })
    expect(drawing.frames.size).toBe(0)
  })

  it('releases the old percentage bitmap when resource progress supplies a new number', async () => {
    const bitmap = { width: 264, height: 200, close: vi.fn() }
    const drawing = await startDrawing(true, { bitmap, width: 128, height: 96, padding: 2, bottom: 48, dpr: 2 })
    const replacement = { width: 264, height: 200, close: vi.fn() }
    drawing.send({ type: 'percentage', percentage: { bitmap: replacement, width: 128, height: 96, padding: 2, bottom: 48, dpr: 2 } })
    expect(bitmap.close).toHaveBeenCalledOnce()
    expect(replacement.close).not.toHaveBeenCalled()
  })
})

describe('loading percentage camera and handoff', () => {
  it('retains the delayed X-axis flip, a compact rebound and a fully settled final pose', () => {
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

  it('lands the unchanged full-resolution number at its DOM baseline and horizontal centre', () => {
    const bitmap = { width: 264, height: 200 } as ImageBitmap
    const calls: unknown[][] = []
    const context = {
      globalAlpha: 1,
      save() {},
      restore() {},
      setTransform() {},
      drawImage(...args: unknown[]) {
        calls.push(args)
      }
    } as unknown as OffscreenCanvasRenderingContext2D
    drawHomeLoadingPercentage(
      context,
      { bitmap, width: 128, height: 96, padding: 2, bottom: 48, dpr: 2 },
      { width: 820, height: 680 },
      1220,
      2
    )
    // Content width 128 is centred at x=410; the 2px transparent padding
    // surrounds a 96px line box whose bottom is 48px above the viewport edge.
    expect(calls).toEqual([[bitmap, 344, 534, 132, 100]])
  })

  it('projects the moving percentage as one flat glyph instead of overlapping translucent scan strips', () => {
    const bitmap = { width: 264, height: 200 } as ImageBitmap
    const calls: unknown[][] = []
    const context = {
      globalAlpha: 1,
      save() {},
      restore() {},
      setTransform() {},
      translate: vi.fn(),
      scale: vi.fn(),
      drawImage(...args: unknown[]) {
        calls.push(args)
      }
    } as unknown as OffscreenCanvasRenderingContext2D

    drawHomeLoadingPercentage(
      context,
      { bitmap, width: 128, height: 96, padding: 2, bottom: 48, dpr: 2 },
      { width: 820, height: 680 },
      860,
      2
    )

    expect(calls).toHaveLength(1)
    expect(calls[0]?.[0]).toBe(bitmap)
    expect(context.scale).toHaveBeenCalledOnce()
  })
})
