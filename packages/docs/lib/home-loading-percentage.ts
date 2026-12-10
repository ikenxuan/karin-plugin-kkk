export interface HomeLoadingPercentageImage {
  bitmap: ImageBitmap
  width: number
  height: number
  padding: number
  bottom: number
  dpr: number
}

const ENTRANCE_START_MS = 500
const ENTRANCE_DURATION_MS = 720
const PERSPECTIVE = 800

/** Exact GSAP back.out(1.7), on the same clock as the fourth camera. */
export function getHomeLoadingPercentageFrame(fourthElapsedMs: number) {
  const elapsed = Number.isFinite(fourthElapsedMs) ? Math.max(0, fourthElapsedMs - ENTRANCE_START_MS) : 0
  const time = Math.min(1, elapsed / ENTRANCE_DURATION_MS)
  const eased = time === 1 ? 1 : 1 + 2.7 * (time - 1) ** 3 + 1.7 * (time - 1) ** 2
  return {
    visible: fourthElapsedMs > ENTRANCE_START_MS,
    complete: time === 1,
    opacity: Math.min(1, Math.max(0, eased)),
    yPercent: 180 * (1 - eased),
    rotationX: -88 * (1 - eased)
  }
}

/** Rasterize only when the integer changes, using the page's already loaded font. */
export function createHomeLoadingPercentageRasterizer(element: HTMLElement) {
  const style = getComputedStyle(element)
  const suffixStyle = getComputedStyle(element.lastElementChild!)
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const suffixFont = `${suffixStyle.fontStyle} ${suffixStyle.fontWeight} ${suffixStyle.fontSize} ${suffixStyle.fontFamily}`
  const height = parseFloat(style.lineHeight) || parseFloat(style.fontSize)
  const padding = Math.max(2, Math.abs(parseFloat(style.letterSpacing) || 0) * 2)
  const bottom = parseFloat(getComputedStyle(element.parentElement!).bottom) || 0
  const gap = parseFloat(style.columnGap) || 0
  const dpr = window.devicePixelRatio || 1
  const canvas = new OffscreenCanvas(1, 1)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Loading percentage drawing context unavailable')
  context.font = font
  const metrics = context.measureText('0')
  const baseline = metrics.fontBoundingBoxAscent + (height - metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2

  return (value: number): HomeLoadingPercentageImage => {
    context.font = font
    context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
    const text = String(value)
    const numberWidth = context.measureText(text).width
    context.font = suffixFont
    context.letterSpacing = suffixStyle.letterSpacing === 'normal' ? '0px' : suffixStyle.letterSpacing
    const width = numberWidth + gap + context.measureText('%').width
    canvas.width = Math.max(1, Math.ceil((width + padding * 2) * dpr))
    canvas.height = Math.max(1, Math.ceil((height + padding * 2) * dpr))
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.fillStyle = style.color
    context.font = font
    context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
    context.fillText(text, padding, padding + baseline)
    context.font = suffixFont
    context.letterSpacing = suffixStyle.letterSpacing === 'normal' ? '0px' : suffixStyle.letterSpacing
    context.fillText('%', padding + numberWidth + gap, padding + baseline)
    return { bitmap: canvas.transferToImageBitmap(), width, height, padding, bottom, dpr }
  }
}

/** Project the X-axis flip into the existing CPU canvas; no concurrent DOM animation or GPU layer is needed. */
export function drawHomeLoadingPercentage(
  context: OffscreenCanvasRenderingContext2D,
  image: HomeLoadingPercentageImage,
  viewport: { width: number; height: number },
  fourthElapsedMs: number,
  dpr: number
) {
  const pose = getHomeLoadingPercentageFrame(fourthElapsedMs)
  if (!pose.visible) return
  const { bitmap, width, height, padding, bottom } = image
  const left = -width / 2 - padding
  const originX = viewport.width / 2
  const originY = viewport.height - bottom
  context.save()
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.globalAlpha = pose.opacity
  if (pose.complete) {
    context.drawImage(bitmap, originX + left, originY - height - padding, bitmap.width / image.dpr, bitmap.height / image.dpr)
  } else {
    const angle = (pose.rotationX * Math.PI) / 180
    const sin = Math.sin(angle)
    const cos = Math.cos(angle)
    const translate = (height * pose.yPercent) / 100
    const project = (sourceY: number) => {
      const y = sourceY / image.dpr - padding - height
      const scale = PERSPECTIVE / (PERSPECTIVE - y * sin)
      return { scale, y: originY - height / 2 + (height / 2 + translate + y * cos) * scale }
    }
    // Horizontal one-CSS-pixel strips preserve the perspective and the full bitmap resolution.
    for (let sourceY = 0; sourceY < bitmap.height; sourceY += image.dpr) {
      const sourceHeight = Math.min(image.dpr, bitmap.height - sourceY)
      const top = project(sourceY)
      const end = project(sourceY + sourceHeight)
      if (end.y <= top.y) continue
      const scale = (top.scale + end.scale) / 2
      context.drawImage(
        bitmap,
        0,
        sourceY,
        bitmap.width,
        sourceHeight,
        originX + left * scale,
        top.y,
        (bitmap.width / image.dpr) * scale,
        end.y - top.y + 0.01
      )
    }
  }
  context.restore()
}
