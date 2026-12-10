import { getHomeTemplatePreviewFilename } from './home-data'

const previewCache = new Map<string, Promise<string>>()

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

/** The DOM fallback and the WebGL texture consume exactly the same KTR component output. */
export function loadKtrTemplateMarkup(route: string, theme: 'light' | 'dark') {
  const key = `${route}:${theme}`
  const cached = previewCache.get(key)
  if (cached) return cached

  const pending = fetch(`/home-template-previews/${getHomeTemplatePreviewFilename(route, theme)}`).then(async (response) => {
    if (response.ok) return response.text()
    const fallback = await fetch(`/api/home-template?${new URLSearchParams({ route, theme })}`)
    if (!fallback.ok) throw new Error(`KTR 模板加载失败 (${fallback.status})`)
    return fallback.text()
  })
  previewCache.set(key, pending)
  void pending.catch(() => previewCache.delete(key))
  return pending
}

export function evictKtrTemplateMarkup(route: string, theme: 'light' | 'dark') {
  previewCache.delete(`${route}:${theme}`)
}
