import { drawDither, drawMeshGradient, seedFromString } from '@outpacelabs/avatars'

interface SvgRect {
  x: number
  y: number
  width: number
  height: number
  fill: string | SvgRadialGradient
}

interface SvgGradientStop {
  offset: number
  color: string
}

interface SvgRadialGradient {
  id: string
  x0: number
  y0: number
  r0: number
  x1: number
  y1: number
  r1: number
  stops: SvgGradientStop[]
  addColorStop(offset: number, color: string): void
}

const AVATAR_SIZE = 256

function formatNumber(value: number) {
  return String(Math.round(value * 100) / 100)
}

function escapeAttribute(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

function normalizeColor(value: string) {
  const match = /^#([\da-f]{6})([\da-f]{2})$/i.exec(value)
  if (!match) return { color: value, opacity: undefined }

  const opacity = Number.parseInt(match[2]!, 16) / 255
  return { color: `#${match[1]}`, opacity: opacity < 0.999 ? formatNumber(opacity) : undefined }
}

function createSvgPaintContext(idPrefix = 'home') {
  const rectangles: SvgRect[] = []
  const gradients: SvgRadialGradient[] = []
  let fillStyle: string | CanvasGradient | CanvasPattern = '#000000'

  const context = {
    get fillStyle() {
      return fillStyle
    },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) {
      fillStyle = value
    },
    globalCompositeOperation: 'source-over' as GlobalCompositeOperation,
    fillRect(x: number, y: number, width: number, height: number) {
      rectangles.push({ x, y, width, height, fill: fillStyle as string | SvgRadialGradient })
    },
    createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
      const gradient: SvgRadialGradient = {
        id: `${idPrefix}-mesh-${gradients.length}`,
        x0,
        y0,
        r0,
        x1,
        y1,
        r1,
        stops: [],
        addColorStop(offset, color) {
          gradient.stops.push({ offset, color })
        }
      }
      gradients.push(gradient)
      return gradient as unknown as CanvasGradient
    }
  }

  return { context, rectangles, gradients }
}

function renderGradientDefinitions(gradients: SvgRadialGradient[]) {
  if (gradients.length === 0) return ''

  return `<defs>${gradients
    .map((gradient) => {
      const stops = gradient.stops
        .map(({ offset, color }) => {
          const normalized = normalizeColor(color)
          const opacity = normalized.opacity ? ` stop-opacity="${normalized.opacity}"` : ''
          return `<stop offset="${formatNumber(offset)}" stop-color="${escapeAttribute(normalized.color)}"${opacity}/>`
        })
        .join('')

      return `<radialGradient id="${gradient.id}" cx="${formatNumber(gradient.x1)}" cy="${formatNumber(gradient.y1)}" r="${formatNumber(gradient.r1)}" fx="${formatNumber(gradient.x0)}" fy="${formatNumber(gradient.y0)}" fr="${formatNumber(gradient.r0)}" gradientUnits="userSpaceOnUse">${stops}</radialGradient>`
    })
    .join('')}</defs>`
}

/** Use the avatars package's Bayer-ordered dither engine and serialize its cells as compact SVG paths. */
export function createHomeDitherCellsMarkup(seed: string | number, displaySize = 56) {
  const { context, rectangles } = createSvgPaintContext()
  drawDither(context, seed, AVATAR_SIZE, { displaySize: Math.max(16, Math.min(96, displaySize)) })

  const pathsByColor = new Map<string, string[]>()
  for (const rect of rectangles) {
    const color = normalizeColor(String(rect.fill)).color
    const paths = pathsByColor.get(color) ?? []
    paths.push(
      `M${formatNumber(rect.x)} ${formatNumber(rect.y)}h${formatNumber(rect.width)}v${formatNumber(rect.height)}h-${formatNumber(rect.width)}z`
    )
    pathsByColor.set(color, paths)
  }

  // Keep the library's size-dependent ordered dither density while capping markup for tall template posters.
  const actualCells = rectangles.length
  if (actualCells === 0) return ''

  return `<g shape-rendering="crispEdges" data-dither-cells="${actualCells}">${[...pathsByColor]
    .map(([color, paths]) => `<path fill="${escapeAttribute(color)}" d="${paths.join('')}"/>`)
    .join('')}</g>`
}

/** Use the avatars package's mesh-gradient algorithm and serialize it as live SVG gradients, never image bytes. */
export function createHomeMeshGradientMarkup(seed: string | number) {
  const idPrefix = `seed-${seedFromString(String(seed)).toString(36)}`
  const { context, rectangles, gradients } = createSvgPaintContext(idPrefix)
  drawMeshGradient(context, seed, AVATAR_SIZE)

  const fills = rectangles
    .map(({ x, y, width, height, fill }) => {
      const fillValue = typeof fill === 'string' ? normalizeColor(fill) : { color: `url(#${fill.id})`, opacity: undefined }
      const opacity = fillValue.opacity ? ` opacity="${fillValue.opacity}"` : ''
      return `<rect x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(width)}" height="${formatNumber(height)}" fill="${escapeAttribute(fillValue.color)}"${opacity}/>`
    })
    .join('')

  return `${renderGradientDefinitions(gradients)}<g>${fills}</g><rect width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" fill="#090a10" opacity="0.13"/>`
}

/** Choose once after mount; exclude the previous document's seed even if the random source repeats. */
export function createHomeMediaPageSeed(previousSeed: string | null, random = Math.random) {
  const previous = /^home-media-([\da-f]{1,8})$/i.exec(previousSeed ?? '')
  const previousIndex = previous ? Number.parseInt(previous[1]!, 16) : undefined
  const choices = 2 ** 32 - (previousIndex === undefined ? 0 : 1)
  const sample = Math.min(1 - Number.EPSILON, Math.max(0, random()))
  let index = Math.floor(sample * choices)
  if (previousIndex !== undefined && index >= previousIndex) index++
  return `home-media-${index.toString(16)}`
}

/** Personalize only our generated SVG artwork before either the iframe or WebGL texture sees it. */
export function randomizeHomeTemplateMediaMarkup(markup: string, pageSeed: string) {
  return markup.replace(
    /<svg\b([^>]*\bdata-ktr-media-generator="(ordered-dither|mesh-gradient)"[^>]*)>(<svg\b[^>]*>)([\s\S]*?)<\/svg><\/svg>/g,
    (_match, attributes: string, generator: string, viewport: string, artwork: string) => {
      // New builds carry the source identity. Hashing old artwork also supports cached previews
      // from an earlier deployment without leaking fixture URLs or changing media geometry.
      const existingSeed = /\bdata-ktr-media-seed="(\d+)"/.exec(attributes)?.[1]
      const mediaSeed = existingSeed ?? String(seedFromString(artwork))
      const seededAttributes = existingSeed ? attributes : `${attributes} data-ktr-media-seed="${mediaSeed}"`
      const dimensions = /\bviewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(attributes)
      const displaySize = dimensions ? Math.min(Number(dimensions[1]), Number(dimensions[2])) : 56
      const seed = `${pageSeed}:${mediaSeed}`
      const randomized =
        generator === 'ordered-dither' ? createHomeDitherCellsMarkup(seed, displaySize) : createHomeMeshGradientMarkup(seed)
      return `<svg${seededAttributes}>${viewport}${randomized}</svg></svg>`
    }
  )
}

/** KTR fixture slugs identify avatar media; circular user slots are a safe fallback when a URL is opaque. */
export function isHomeAvatarMedia(src: string, alt: string, className: string) {
  const value = `${src} ${alt} ${className}`
  if (/(?:qr[-_ ]?code|qrcode|二维码)/i.test(value)) return false
  return (
    /(?:avatar|avater|profile[-_/ ]?(?:image|photo|pic)?|user[-_/ ]?(?:image|photo|pic)|head[-_/ ]?image|portrait|face|头像|头图|用户照)/i.test(
      value
    ) || /(?:^|\s)rounded-full(?:\s|$)/.test(className)
  )
}
