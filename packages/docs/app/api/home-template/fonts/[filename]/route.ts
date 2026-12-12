import { getHomeTemplateCacheControl } from '@/lib/home-ktr-document'

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  // Fonts are subset and emitted as static files by the production preview build.
  // This endpoint only serves uncached/generated font files in local development.
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 })

  const { filename } = await params
  const { getHomeTemplateFontData } = await import('@/lib/home-template-preview')
  const font = await getHomeTemplateFontData(filename)
  if (!font) return new Response(null, { status: 404 })
  const contentType = filename.endsWith('.otf') ? 'font/otf' : 'font/woff2'
  return new Response(new Uint8Array(font), {
    headers: {
      'content-type': contentType,
      'cache-control': filename.includes('__')
        ? getHomeTemplateCacheControl(process.env.NODE_ENV === 'development')
        : filename.includes('harmony-') || filename === 'geist-mono.woff2'
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600, stale-while-revalidate=86400',
      'x-content-type-options': 'nosniff'
    }
  })
}
