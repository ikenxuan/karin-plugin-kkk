import { yieldHomePreparation } from './home-preparation'

const RASTER_CACHE_NAME = 'home-ktr-raster-v3'
const RASTER_CACHE_BASE = 'https://home-ktr-cache.invalid/raster/'
const RASTER_CACHE_MAX_ENTRIES = 32
const RASTER_CACHE_MAX_BYTES = 48 * 1024 * 1024
const RASTER_CACHE_MAX_ENTRY_BYTES = 16 * 1024 * 1024
const FONT_DATA_URL_CACHE_MAX_ENTRIES = 24

type KtrRasterCache = Pick<Cache, 'keys' | 'match' | 'put' | 'delete'>
let rasterCachePromise: Promise<ReturnType<typeof createHomeKtrRasterCache> | undefined> | undefined
const fontDataUrlCache = new Map<string, Promise<string>>()

/** Content-address a clean raster by route revision and output dimensions. */
export async function getHomeTemplateRasterCacheKey(route: string, width: number, height: number, revision = '') {
  if (!globalThis.crypto?.subtle) return undefined
  const source = new TextEncoder().encode(`home-ktr-foreignobject-v2\0${route}\0${width}\0${height}\0${revision}`)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', source)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function cacheRequest(key: string) {
  return new Request(`${RASTER_CACHE_BASE}${key}.png`)
}

/** Store only completed PNG rasters and keep the persistent cache bounded on disk. */
export function createHomeKtrRasterCache(cache: KtrRasterCache, now = () => Date.now()) {
  const prune = async () => {
    const entries = await Promise.all(
      (await cache.keys()).map(async (request) => {
        const response = await cache.match(request)
        if (!response) return { request, size: 0, created: 0 }
        return {
          request,
          size: Number(response.headers.get('x-home-ktr-size')) || 0,
          created: Number(response.headers.get('x-home-ktr-created')) || 0
        }
      })
    )
    let bytes = entries.reduce((sum, entry) => sum + entry.size, 0)
    let count = entries.length
    for (const entry of entries.sort((left, right) => left.created - right.created)) {
      if (count <= RASTER_CACHE_MAX_ENTRIES && bytes <= RASTER_CACHE_MAX_BYTES) break
      await cache.delete(entry.request)
      bytes -= entry.size
      count--
    }
  }

  return {
    async load(key: string) {
      try {
        const request = cacheRequest(key)
        const response = await cache.match(request)
        if (!response) return undefined
        const blob = await response.blob()
        if (blob.size !== Number(response.headers.get('x-home-ktr-size'))) {
          await cache.delete(request)
          return undefined
        }
        return blob
      } catch {
        return undefined
      }
    },
    async store(key: string, blob: Blob) {
      if (blob.size === 0 || blob.size > RASTER_CACHE_MAX_ENTRY_BYTES) return
      try {
        const request = cacheRequest(key)
        await cache.put(
          request,
          new Response(blob, {
            headers: {
              'content-type': 'image/png',
              'x-home-ktr-size': String(blob.size),
              'x-home-ktr-created': String(now())
            }
          })
        )
        await prune()
      } catch {
        // Browser storage is best-effort; a quota denial must not prevent the live KTR raster.
      }
    },
    async remove(key: string) {
      try {
        await cache.delete(cacheRequest(key))
      } catch {
        // A failed cache deletion must not prevent a fresh origin-clean raster.
      }
    }
  }
}

async function getRasterCache() {
  if (!rasterCachePromise) {
    rasterCachePromise = (async () => {
      if (!globalThis.caches) return undefined
      const cache = await globalThis.caches.open(RASTER_CACHE_NAME)
      return createHomeKtrRasterCache(cache)
    })().catch(() => undefined)
  }
  return rasterCachePromise
}

async function canvasFromBlob(blob: Blob, width: number, height: number, signal: AbortSignal) {
  const image = new Image()
  const objectUrl = URL.createObjectURL(blob)
  image.src = objectUrl
  try {
    await image.decode()
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('浏览器不支持 KTR 预览绘制')
    context.drawImage(image, 0, 0, width, height)
    return canvas
  } finally {
    image.src = ''
    URL.revokeObjectURL(objectUrl)
  }
}

function canvasToBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob | undefined>((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/png')
    } catch {
      // An unexpected non-origin-clean asset should not create an unhandled rejection.
      resolve(undefined)
    }
  })
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize)))
  }
  return btoa(binary)
}

async function getFontDataUrl(url: string, signal: AbortSignal) {
  let pending = fontDataUrlCache.get(url)
  if (!pending) {
    pending = fetch(url, { signal, credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`KTR 字体加载失败 (${response.status})`)
        const mime = response.headers.get('content-type')?.split(';')[0] || 'font/woff2'
        return `data:${mime};base64,${bytesToBase64(new Uint8Array(await response.arrayBuffer()))}`
      })
      .catch((error: unknown) => {
        fontDataUrlCache.delete(url)
        throw error
      })
    fontDataUrlCache.set(url, pending)
    while (fontDataUrlCache.size > FONT_DATA_URL_CACHE_MAX_ENTRIES) {
      const oldest = fontDataUrlCache.keys().next().value
      if (!oldest) break
      fontDataUrlCache.delete(oldest)
    }
  }
  signal.throwIfAborted()
  return pending
}

/** Inline used font subsets so the standalone data-URL SVG remains both faithful and origin-clean. */
async function inlineKtrTemplateFonts(css: string, stylesheetUrl: string, signal: AbortSignal) {
  const rules = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)]
  for (const match of rules) {
    const rule = match[0]
    const urls = [...rule.matchAll(/url\((['"]?)([^'")]+)\1\)/g)]
    let inlined = rule
    for (const urlMatch of urls) {
      const source = urlMatch[2]!
      if (source.startsWith('data:')) continue
      const dataUrl = await getFontDataUrl(new URL(source, stylesheetUrl).href, signal)
      inlined = inlined.replace(urlMatch[0], `url("${dataUrl}")`)
    }
    css = css.replace(rule, inlined)
  }
  return css
}

/** The data URL itself, rather than a Blob URL, lets Chromium raster foreignObject without tainting Canvas. */
export function createKtrTemplateSvgSource(
  markup: string,
  css: string,
  naturalWidth: number,
  naturalHeight: number,
  pixelWidth: number,
  pixelHeight: number,
  theme: 'light' | 'dark' = 'dark'
) {
  const safeCss = css.replaceAll(']]>', ']]]]><![CDATA[>')
  const document = `<html xmlns="http://www.w3.org/1999/xhtml" style="color-scheme:${theme}"><head><style><![CDATA[${safeCss}]]></style></head><body class="${theme}" data-theme="${theme}" style="display:block;width:${naturalWidth}px;height:${naturalHeight}px;margin:0;padding:0;overflow:hidden"><div id="container" style="position:relative;width:${naturalWidth}px;min-height:${naturalHeight}px;flex-shrink:0;isolation:isolate;transform-origin:top left;background:transparent">${markup}</div></body></html>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelWidth}" height="${pixelHeight}" viewBox="0 0 ${naturalWidth} ${naturalHeight}"><foreignObject x="0" y="0" width="${naturalWidth}" height="${naturalHeight}">${document}</foreignObject></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export interface KtrTemplateFont {
  family: string
  weight: string
  style: string
  unicodeRange: string
}

const normalizeFamily = (family: string) =>
  family
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .toLowerCase()
const normalizeWeight = (weight: string) => ({ normal: '400', bold: '700' })[weight] ?? weight
const normalizeRange = (range: string) => range.replace(/\s+/g, '').toUpperCase()

/** FontFaceSet tells us which original faces are actually used, without measuring every text node. */
export function selectKtrTemplateFontFaces(css: string, fonts?: readonly KtrTemplateFont[]) {
  if (!fonts) return css
  return css.replace(/@font-face\s*\{[^}]*\}/g, (rule) => {
    const descriptor = (name: string, fallback: string) => new RegExp(`${name}:\\s*([^;}]+)`).exec(rule)?.[1]?.trim() ?? fallback
    const family = normalizeFamily(descriptor('font-family', ''))
    const weight = normalizeWeight(descriptor('font-weight', 'normal'))
    const style = descriptor('font-style', 'normal')
    const unicodeRange = normalizeRange(descriptor('unicode-range', 'U+0-10FFFF'))
    return fonts.some(
      (font) =>
        normalizeFamily(font.family) === family &&
        normalizeWeight(font.weight) === weight &&
        font.style === style &&
        normalizeRange(font.unicodeRange) === unicodeRange
    )
      ? rule
      : ''
  })
}

interface KtrTemplateRasterSizeOptions {
  frameRatio: number
  displayWidth: number
  devicePixelRatio: number
  templateHeight?: number
}

/** Preserve the KTR document's native aspect ratio so scroll can reveal its full vertical content. */
export function getKtrTemplateRasterSize({ frameRatio, displayWidth, devicePixelRatio, templateHeight }: KtrTemplateRasterSizeOptions) {
  const naturalWidth = 1440
  const naturalHeight = Math.max(Math.ceil(naturalWidth / Math.max(0.01, frameRatio)), Math.ceil(templateHeight || 0))
  const pixelWidth = Math.min(2048, Math.max(1, Math.ceil(displayWidth * Math.min(Math.max(1, devicePixelRatio), 2))))
  const pixelHeight = Math.ceil((pixelWidth * naturalHeight) / naturalWidth)

  return { naturalWidth, naturalHeight, pixelWidth, pixelHeight }
}

/**
 * Rasterise the original, code-generated KTR document only at runtime. A self-contained SVG data URL
 * preserves the original layout and produces an origin-clean Canvas for WebGL upload.
 */
export async function createKtrTemplateCanvas(
  route: string,
  ratio: number,
  displayWidth: number,
  signal: AbortSignal,
  templateRoot: HTMLElement,
  stylesheetUrl: string,
  theme: 'light' | 'dark',
  templateHeight?: number,
  schedule?: (task: () => Promise<HTMLCanvasElement>) => Promise<HTMLCanvasElement>
) {
  signal.throwIfAborted()
  // Fetch every card's compact stylesheet and fonts while another card rasterises.
  // Only the CPU-heavy SVG decode and Canvas draw need the serial preparation queue.
  const stylesheetResponse = await fetch(stylesheetUrl, { signal, credentials: 'same-origin' })
  if (!stylesheetResponse.ok) throw new Error(`KTR 样式加载失败 (${stylesheetResponse.status})`)
  const sourceCss = await stylesheetResponse.text()
  const documentFonts = templateRoot.ownerDocument.fonts
  const fonts = [...documentFonts]
    .filter((font) => font.status === 'loaded')
    .map(({ family, weight, style, unicodeRange }) => ({ family, weight, style, unicodeRange }))
  const selectedCss = selectKtrTemplateFontFaces(sourceCss, fonts)
  const css = await inlineKtrTemplateFonts(selectedCss, stylesheetUrl, signal)
  signal.throwIfAborted()

  const rasterize = async () => {
    signal.throwIfAborted()
    const { naturalWidth, naturalHeight, pixelWidth, pixelHeight } = getKtrTemplateRasterSize({
      frameRatio: ratio,
      displayWidth,
      devicePixelRatio: window.devicePixelRatio || 1,
      templateHeight
    })
    const markup = new XMLSerializer().serializeToString(templateRoot)
    const revision = `${theme}\0${css}\0${markup}`
    const cacheKey = await getHomeTemplateRasterCacheKey(route, pixelWidth, pixelHeight, revision)
    const rasterCache = cacheKey ? await getRasterCache() : undefined
    const cachedBlob = cacheKey ? await rasterCache?.load(cacheKey) : undefined
    if (cachedBlob) {
      try {
        return await canvasFromBlob(cachedBlob, pixelWidth, pixelHeight, signal)
      } catch {
        signal.throwIfAborted()
        await rasterCache?.remove(cacheKey!)
      }
    }

    await yieldHomePreparation()
    signal.throwIfAborted()
    const source = createKtrTemplateSvgSource(markup, css, naturalWidth, naturalHeight, pixelWidth, pixelHeight, theme)
    const image = new Image()
    image.src = source
    let output: HTMLCanvasElement | undefined
    let completed = false
    try {
      await image.decode()
      signal.throwIfAborted()
      const canvas = document.createElement('canvas')
      output = canvas
      canvas.width = pixelWidth
      canvas.height = pixelHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('浏览器不支持 KTR 预览绘制')
      context.drawImage(image, 0, 0, pixelWidth, pixelHeight)
      // Catch a non-origin-clean source before handing over the DOM preview or touching WebGL.
      context.getImageData(0, 0, 1, 1)
      if (cacheKey && rasterCache) {
        void canvasToBlob(canvas).then((blob) => {
          if (blob && !signal.aborted) return rasterCache.store(cacheKey, blob)
          return undefined
        })
      }
      completed = true
      return canvas
    } finally {
      image.src = ''
      if (!completed && output) output.width = output.height = 1
    }
  }

  return schedule ? schedule(rasterize) : rasterize()
}
