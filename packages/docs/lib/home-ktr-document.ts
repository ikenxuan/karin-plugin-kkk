import { getHomeTemplatePreviewFilename } from './home-data'
import { createHomeMediaPageSeed, randomizeHomeTemplateMediaMarkup } from './home-generated-media'

const previewCache = new Map<string, Promise<string>>()
const sourceCache = new Map<string, Promise<string>>()
const MEDIA_PAGE_SEED_KEY = 'home-template-media-seed'
let mediaPageSeed: string | undefined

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
  return isDevelopment ? 'public, max-age=60, stale-while-revalidate=300' : 'public, max-age=3600, stale-while-revalidate=86400'
}

export const HOME_TEMPLATE_STYLESHEET =
  process.env.NODE_ENV === 'development' ? '/api/home-template/styles' : '/home-template-previews/style.css'

export function getHomeTemplateStylesheet(route: string) {
  return process.env.NODE_ENV === 'development'
    ? `/api/home-template/styles?${new URLSearchParams({ route })}`
    : `/home-template-previews/${getHomeTemplatePreviewFilename(route, 'dark').replace(/\.html$/, '.css')}`
}

/** Start sandboxed KTR work several screens ahead so a fast wheel never outruns its preview. */
export function getHomeTemplatePreloadRootMargin(viewportHeight: number) {
  const height = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0
  return `${Math.max(2400, Math.ceil(height * 2))}px`
}

/** Download during the opening drawings without generating artwork or laying out a template. */
export function preloadKtrTemplateMarkup(route: string, theme: 'light' | 'dark') {
  const key = `${route}:${theme}`
  const cached = sourceCache.get(key)
  if (cached) return cached

  const pending = fetch(`/home-template-previews/${getHomeTemplatePreviewFilename(route, theme)}`).then(async (response) => {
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
}
