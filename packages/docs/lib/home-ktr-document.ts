import { getHomeTemplatePreviewFilename, SHOWCASE_ITEMS } from './home-data'
import { createHomeMediaPageSeed, randomizeHomeTemplateMediaMarkup } from './home-generated-media'

const previewCache = new Map<string, Promise<string>>()
const sourceCache = new Map<string, Promise<string>>()
const stylesheetCache = new Map<string, Promise<void>>()
const preloadedFonts = new Set<string>()
const stylesheetPreloadWaiters: (() => void)[] = []
let activeStylesheetPreloads = 0
const MEDIA_PAGE_SEED_KEY = 'home-template-media-seed'
const HOME_TEMPLATE_PRELOAD_INTERVAL_MS = 300
let mediaPageSeed: string | undefined
let homeTemplatePreloadStartedAt: number | undefined

const HOME_TEMPLATE_PRELOAD_ROUTES = [...SHOWCASE_ITEMS.map(({ templateRoute }) => templateRoute), 'other/help']

/** Stagger the featured templates in their reading order so useful network work spans scene preparation. */
export function getHomeTemplatePreloadDelay(route: string) {
  const index = HOME_TEMPLATE_PRELOAD_ROUTES.indexOf(route)
  return index < 0 ? 0 : index * HOME_TEMPLATE_PRELOAD_INTERVAL_MS
}

async function waitForHomeTemplatePreloadWindow(route: string) {
  if (typeof window === 'undefined' || typeof performance === 'undefined') return
  const now = performance.now()
  homeTemplatePreloadStartedAt ??= now
  const remaining = homeTemplatePreloadStartedAt + getHomeTemplatePreloadDelay(route) - now
  if (remaining > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, remaining))
}

const withStylesheetPreloadSlot = async <T>(task: () => Promise<T>) => {
  if (activeStylesheetPreloads >= 2) await new Promise<void>((resolve) => stylesheetPreloadWaiters.push(resolve))
  else activeStylesheetPreloads++
  try {
    return await task()
  } finally {
    const next = stylesheetPreloadWaiters.shift()
    if (next) next()
    else activeStylesheetPreloads--
  }
}

export function getHomeTemplateFontUrls(stylesheet: string) {
  return [...new Set([...stylesheet.matchAll(/url\((['"]?)([^'")]+\.woff2(?:\?[^'")]*)?)\1\)/gi)].map((match) => match[2]!))]
}

function preloadHomeTemplateFonts(stylesheet: string) {
  if (typeof document === 'undefined') return
  for (const source of getHomeTemplateFontUrls(stylesheet)) {
    const font = new URL(source, window.location.href)
    if (font.origin !== window.location.origin || preloadedFonts.has(font.href)) continue
    preloadedFonts.add(font.href)
    const link = document.createElement('link')
    link.rel = 'prefetch'
    link.as = 'font'
    link.href = font.href
    link.crossOrigin = 'anonymous'
    document.head.appendChild(link)
  }
}

function getMediaPageSeed() {
  if (mediaPageSeed) return mediaPageSeed

  let previousSeed: string | null = null
  try {
    previousSeed = globalThis.sessionStorage.getItem(MEDIA_PAGE_SEED_KEY)
  } catch {
    // Storage can be unavailable in private browsing; keep this document's seed in memory.
  }
  mediaPageSeed = createHomeMediaPageSeed(previousSeed)
  try {
    globalThis.sessionStorage.setItem(MEDIA_PAGE_SEED_KEY, mediaPageSeed)
  } catch {
    // Saving the previous seed is optional; it must never prevent a preview from loading.
  }
  return mediaPageSeed
}

/** Browser-cache generated previews briefly in dev and longer between production deployments. */
export function getHomeTemplateCacheControl(isDevelopment: boolean) {
  return isDevelopment ? 'no-store' : 'public, max-age=3600, stale-while-revalidate=86400'
}

export const HOME_TEMPLATE_STYLESHEET =
  process.env.NODE_ENV === 'development' ? '/api/home-template/styles' : '/home-template-previews/style.css'

export function getHomeTemplateStylesheet(route: string) {
  return process.env.NODE_ENV === 'development'
    ? `/api/home-template/styles?${new URLSearchParams({ route })}`
    : `/home-template-previews/${getHomeTemplatePreviewFilename(route, 'dark').replace(/\.html$/, '.css')}`
}

/** Download the exact stylesheet and font subsets a preview will need without mounting/layouting its iframe. */
export function preloadKtrTemplateStylesheet(route: string) {
  const href = getHomeTemplateStylesheet(route)
  const cached = stylesheetCache.get(href)
  if (cached) return cached

  const pending = withStylesheetPreloadSlot(async () => {
    await waitForHomeTemplatePreloadWindow(route)
    const response = await fetch(href, {
      credentials: 'same-origin',
      ...(process.env.NODE_ENV === 'development' ? { cache: 'no-store' as const } : {})
    })
    if (!response.ok) throw new Error(`KTR 样式预加载失败 (${response.status})`)
    preloadHomeTemplateFonts(await response.text())
  })
  stylesheetCache.set(href, pending)
  void pending.catch(() => {
    if (stylesheetCache.get(href) === pending) stylesheetCache.delete(href)
  })
  return pending
}

/** Start sandboxed KTR work several screens ahead so a fast wheel never outruns its preview. */
export function getHomeTemplatePreloadRootMargin(viewportHeight: number) {
  const height = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0
  return `${Math.max(2400, Math.ceil(height * 2))}px`
}

/** Download during the opening drawings without generating artwork or laying out a template. */
export function preloadKtrTemplateMarkup(route: string, theme: 'light' | 'dark') {
  void preloadKtrTemplateStylesheet(route).catch(() => {})
  const key = `${route}:${theme}`
  const cached = sourceCache.get(key)
  if (cached) return cached

  const pending = waitForHomeTemplatePreloadWindow(route).then(async () => {
    // The public files are a build-time snapshot. In dev they can survive across source edits,
    // so always use the current KTR renderer instead of silently showing yesterday's mock.
    if (process.env.NODE_ENV === 'development') {
      const response = await fetch(`/api/home-template?${new URLSearchParams({ route, theme })}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(`KTR 模板加载失败 (${response.status})`)
      return response.text()
    }

    const response = await fetch(`/home-template-previews/${getHomeTemplatePreviewFilename(route, theme)}`)
    if (response.ok) return response.text()
    const fallback = await fetch(`/api/home-template?${new URLSearchParams({ route, theme })}`)
    if (!fallback.ok) throw new Error(`KTR 模板加载失败 (${fallback.status})`)
    return fallback.text()
  })
  sourceCache.set(key, pending)
  void pending.catch(() => sourceCache.delete(key))
  return pending
}

/** The DOM fallback and the WebGL texture consume the same per-document randomized component output. */
export function loadKtrTemplateMarkup(route: string, theme: 'light' | 'dark') {
  const key = `${route}:${theme}`
  const cached = previewCache.get(key)
  if (cached) return cached

  const pending = preloadKtrTemplateMarkup(route, theme).then((markup) => randomizeHomeTemplateMediaMarkup(markup, getMediaPageSeed()))
  previewCache.set(key, pending)
  void pending.catch(() => previewCache.delete(key))
  return pending
}

export function evictKtrTemplateMarkup(route: string, theme: 'light' | 'dark') {
  previewCache.delete(`${route}:${theme}`)
  sourceCache.delete(`${route}:${theme}`)
  stylesheetCache.delete(getHomeTemplateStylesheet(route))
}
