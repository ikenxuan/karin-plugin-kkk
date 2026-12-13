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
const HOME_MEDIA_PALETTES = [
  ['#17252a', '#34535a', '#66837e', '#a69b7c', '#d2c3a3'],
  ['#1f2633', '#425a70', '#7895a3', '#c29c7a', '#dec8a2'],
  ['#28232a', '#5e4750', '#91736f', '#bd9a77', '#ded0b5']
]

function getHomeMediaPalette(seed: string | number) {
  return HOME_MEDIA_PALETTES[seedFromString(String(seed)) % HOME_MEDIA_PALETTES.length]!
}

function getSeededFraction(seed: string | number, salt: string) {
  return seedFromString(`${seed}:${salt}`) / 0xffffffff
}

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
  drawDither(context, seed, AVATAR_SIZE, {
    colors: getHomeMediaPalette(seed),
    displaySize: Math.max(16, Math.min(96, displaySize))
  })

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
  const palette = getHomeMediaPalette(seed)
  drawMeshGradient(context, seed, AVATAR_SIZE, { colors: palette })

  const fills = rectangles
    .map(({ x, y, width, height, fill }) => {
      const fillValue = typeof fill === 'string' ? normalizeColor(fill) : { color: `url(#${fill.id})`, opacity: undefined }
      const opacity = fillValue.opacity ? ` opacity="${fillValue.opacity}"` : ''
      return `<rect x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(width)}" height="${formatNumber(height)}" fill="${escapeAttribute(fillValue.color)}"${opacity}/>`
    })
    .join('')

  const horizon = 136 + getSeededFraction(seed, 'horizon') * 28
  const sunX = 56 + getSeededFraction(seed, 'sun-x') * 144
  const sunY = 52 + getSeededFraction(seed, 'sun-y') * 48
  const sunRadius = 24 + getSeededFraction(seed, 'sun-size') * 16
  const leftPeak = 50 + getSeededFraction(seed, 'left-peak') * 60
  const rightPeak = 190 + getSeededFraction(seed, 'right-peak') * 48
  const scene = `<g data-home-scene-artwork="true">
    <circle cx="${formatNumber(sunX)}" cy="${formatNumber(sunY)}" r="${formatNumber(sunRadius)}" fill="${palette[4]}" opacity="0.72"/>
    <path d="M0 ${formatNumber(horizon + 22)} Q${formatNumber(leftPeak)} ${formatNumber(horizon - 45)} 112 ${formatNumber(horizon + 4)} T256 ${formatNumber(horizon - 12)} V256 H0Z" fill="${palette[0]}" opacity="0.68"/>
    <path d="M0 ${formatNumber(horizon + 48)} Q72 ${formatNumber(horizon + 5)} 128 ${formatNumber(horizon + 34)} T256 ${formatNumber(horizon + 19)} V256 H0Z" fill="${palette[1]}" opacity="0.72"/>
    <path d="M0 ${formatNumber(horizon + 68)} Q${formatNumber(rightPeak)} ${formatNumber(horizon + 28)} 256 ${formatNumber(horizon + 58)} V256 H0Z" fill="${palette[2]}" opacity="0.68"/>
    <path d="M0 ${formatNumber(horizon + 48)} Q64 ${formatNumber(horizon + 8)} 128 ${formatNumber(horizon + 34)} T256 ${formatNumber(horizon + 19)}" fill="none" stroke="${palette[4]}" stroke-width="1.5" opacity="0.42"/>
  </g>`

  return `${renderGradientDefinitions(gradients)}<g>${fills}</g>${scene}<rect width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" fill="#090a10" opacity="0.13"/>`
}

/** Render a deterministic QR-style demo vector without generating a slow bitmap or pretending it is scannable. */
export function createHomeQrCodeMarkup(seed: string | number, content = String(seed)) {
  const size = 33
  const quietZone = 4
  const moduleSize = 24
  const offset = quietZone * moduleSize
  const modules = Array.from({ length: size }, () => Array.from({ length: size }, () => false))
  const reserved = Array.from({ length: size }, () => Array.from({ length: size }, () => false))
  const finderPatterns: string[] = []

  const drawFinder = (left: number, top: number, name: string) => {
    finderPatterns.push(`<g data-qr-finder-pattern="${name}"/>`)
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const outer = x === 0 || x === 6 || y === 0 || y === 6
        const center = x >= 2 && x <= 4 && y >= 2 && y <= 4
        modules[top + y]![left + x] = outer || center
        reserved[top + y]![left + x] = true
      }
    }
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        const row = top + y
        const column = left + x
        if (row >= 0 && row < size && column >= 0 && column < size) reserved[row]![column] = true
      }
    }
  }

  drawFinder(0, 0, 'top-left')
  drawFinder(size - 7, 0, 'top-right')
  drawFinder(0, size - 7, 'bottom-left')

  for (let index = 8; index < size - 8; index++) {
    modules[6]![index] = index % 2 === 0
    modules[index]![6] = index % 2 === 0
    reserved[6]![index] = true
    reserved[index]![6] = true
  }

  let state = seedFromString(content) || 1
  for (let y = size - 1; y >= 0; y--) {
    for (let x = size - 1; x >= 0; x--) {
      if (reserved[y]![x]) continue
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      modules[y]![x] = (state & 1) === 1
    }
  }

  const cells = modules.flatMap((row, y) =>
    row.flatMap((active, x) => (active ? [`M${offset + x * moduleSize} ${offset + y * moduleSize}h${moduleSize}v${moduleSize}h-${moduleSize}z`] : []))
  )

  return `<g data-home-qr-illustration="true"><rect width="${size * moduleSize + offset * 2}" height="${size * moduleSize + offset * 2}" fill="#ffffff"/><g shape-rendering="crispEdges"><path fill="#111827" d="${cells.join('')}"/>${finderPatterns.join('')}</g></g>`
}

/** QR slots in the docs preview are intentionally illustrative, never valid login credentials. */
export function isHomeQrMedia(src: string, alt: string, className: string) {
  return /(?:qr[-_ ]?code|qrcode|二维码)/i.test(`${src} ${alt} ${className}`)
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
    /<svg\b([^>]*\bdata-ktr-media-generator="(ordered-dither|mesh-gradient|qr-matrix)"[^>]*)>(<svg\b[^>]*>)?([\s\S]*?)<\/svg>(?:<\/svg>)?/g,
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
        generator === 'ordered-dither'
          ? createHomeDitherCellsMarkup(seed, displaySize)
          : generator === 'qr-matrix'
            ? createHomeQrCodeMarkup(seed, `${pageSeed}:${mediaSeed}:qr`)
            : createHomeMeshGradientMarkup(seed)
      return viewport ? `<svg${seededAttributes}>${viewport}${randomized}</svg></svg>` : `<svg${seededAttributes}>${randomized}</svg>`
    }
  )
}

/** KTR fixture slugs identify avatar media; circular user slots are a safe fallback when a URL is opaque. */
export function isHomeAvatarMedia(src: string, alt: string, className: string) {
  if (isHomeQrMedia(src, alt, className)) return false
  const value = `${src} ${alt} ${className}`
  return (
    /(?:avatar|avater|profile[-_/ ]?(?:image|photo|pic)?|user[-_/ ]?(?:image|photo|pic)|head[-_/ ]?image|portrait|face|头像|头图|用户照)/i.test(
      value
    ) || /(?:^|\s)rounded-full(?:\s|$)/.test(className)
  )
}
