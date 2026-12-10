import { drawHomeLoadingPercentage, getHomeLoadingPercentageFrame } from './home-loading-percentage'
import type { HomeLoadingPercentageImage } from './home-loading-percentage'
import {
  createHomeLoadingStoryboard,
  getHomeLoadingShotFrame,
  HOME_LOADING_CORNERS,
  HOME_LOADING_STROKE_WIDTH
} from './home-loading-storyboard'
import type { HomeLoadingStoryboardState, HomeLoadingViewport } from './home-loading-storyboard'
import { KKK_LOGO_PATHS } from './kkk-logo'

type StrokeWindow = { start: number; length: number; total: number; cutProgress: number }
type DrawingMessage =
  | {
      type: 'init'
      canvas: OffscreenCanvas
      viewport: HomeLoadingViewport
      windows: StrokeWindow[]
      dpr: number
      visible: boolean
      percentage?: HomeLoadingPercentageImage
    }
  | { type: 'resize'; viewport: HomeLoadingViewport; windows: StrokeWindow[]; dpr: number }
  | { type: 'percentage'; percentage: HomeLoadingPercentageImage }
  | { type: 'visibility'; visible: boolean }

const story = createHomeLoadingStoryboard()
const outlines = HOME_LOADING_CORNERS.map(({ part }) => new Path2D(KKK_LOGO_PATHS[part]))
const corners = HOME_LOADING_CORNERS.map(({ path }) => new Path2D(path))
let canvas: OffscreenCanvas
let context: OffscreenCanvasRenderingContext2D
let viewport: HomeLoadingViewport
let windows: StrokeWindow[]
let dpr = 1
let visible = true
let frame = 0
let previous = 0
let publishedShot = -1
let percentagePublished = false
let state: HomeLoadingStoryboardState | undefined
let percentage: HomeLoadingPercentageImage | undefined
let fourthElapsedMs = 0

const isSettled = () =>
  state?.shot === 3 && state.shotProgress === 1 && (!percentage || getHomeLoadingPercentageFrame(fourthElapsedMs).complete)

const draw = () => {
  if (!state) return
  const shot = getHomeLoadingShotFrame(state.shot, state.shotProgress, false, viewport)
  const base = viewport.logoSize / 178.23
  const scale = base * shot.camera.scale
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, viewport.width, viewport.height)
  context.translate(viewport.width / 2 + base * shot.camera.x, viewport.height / 2 + base * shot.camera.y)
  context.scale(scale, scale)
  context.translate(-89.115, -89.115)
  context.strokeStyle = '#dededb'
  context.lineWidth = HOME_LOADING_STROKE_WIDTH / scale
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (let index = 0; index < corners.length; index++) {
    const part = shot.parts[index]!
    if (state.shot === 3 && part.opacity > 0) {
      context.globalAlpha = part.opacity
      context.setLineDash([])
      context.stroke(outlines[index]!)
    }
    const opacity = state.shot === 3 ? Number(index === 2) * shot.cornerOpacity : part.opacity
    if (opacity <= 0 || part.draw <= 0) continue
    const window = windows[index]!
    context.globalAlpha = opacity
    context.setLineDash([window.length * part.draw, window.total])
    context.lineDashOffset = -window.start
    context.stroke(corners[index]!)
  }
  context.globalAlpha = 1
  if (percentage && state.shot === 3) drawHomeLoadingPercentage(context, percentage, viewport, fourthElapsedMs, dpr)
}

const tick = (now: number) => {
  frame = 0
  const delta = previous ? Math.max(0, now - previous) : 0
  const elapsed = delta > 250 ? 32 : delta
  const previousShot = state?.shot
  state = story.advance(elapsed, 0, false)
  if (state.shot === 3) fourthElapsedMs = previousShot === 3 ? fourthElapsedMs + elapsed : state.shotElapsedMs
  previous = now
  draw()
  const settled = isSettled()
  if (state.shot !== publishedShot || (!percentagePublished && state.shot === 3 && state.shotProgress >= 0.5) || settled) {
    publishedShot = state.shot
    percentagePublished ||= state.shot === 3 && state.shotProgress >= 0.5
    self.postMessage({ type: settled ? 'settled' : 'frame', state })
  }
  if (!settled && visible) frame = requestAnimationFrame(tick)
}

self.onmessage = ({ data }: MessageEvent<DrawingMessage>) => {
  if (data.type === 'init') {
    canvas = data.canvas
    // Keep this tiny line drawing on the CPU: the 3D texture uploads must not
    // serialize its raster work through the same WebGL/GPU command queue.
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Loading storyboard drawing context unavailable')
    context = ctx
    visible = data.visible
    percentage = data.percentage
  }
  if (data.type === 'init' || data.type === 'resize') {
    viewport = data.viewport
    windows = data.windows
    dpr = data.dpr
    canvas.width = Math.max(1, Math.round(viewport.width * dpr))
    canvas.height = Math.max(1, Math.round(viewport.height * dpr))
    story.setCutProgress(windows.map((window) => window.cutProgress))
    draw()
  } else if (data.type === 'percentage') {
    percentage?.bitmap.close()
    percentage = data.percentage
  } else {
    visible = data.visible
    if (!visible) {
      cancelAnimationFrame(frame)
      frame = 0
      previous = 0
    }
  }
  if (visible && !frame && !isSettled()) frame = requestAnimationFrame(tick)
}
