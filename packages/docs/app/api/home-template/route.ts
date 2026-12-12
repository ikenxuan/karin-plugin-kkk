import { NextResponse } from 'next/server'

import { KTR_TEMPLATE_ROUTES } from '@/lib/home-data'
import { getHomeTemplateCacheControl } from '@/lib/home-ktr-document'

const allowedRoutes = new Set(KTR_TEMPLATE_ROUTES.map(({ route }) => route))

export async function GET(request: Request) {
  // Production previews are generated into public/home-template-previews at build time.
  // Keep the filesystem-heavy renderer out of the deployed server function bundle.
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 })

  const url = new URL(request.url)
  const route = url.searchParams.get('route') ?? ''
  const requestedTheme = url.searchParams.get('theme')
  const theme = requestedTheme === 'light' ? 'light' : 'dark'

  if (!allowedRoutes.has(route)) {
    return NextResponse.json({ error: 'Unknown KTR template route' }, { status: 404 })
  }

  try {
    const { renderHomeTemplatePreview } = await import('@/lib/home-template-preview')
    const html = await renderHomeTemplatePreview(route, theme)
    return new Response(html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': getHomeTemplateCacheControl(process.env.NODE_ENV === 'development'),
        'x-content-type-options': 'nosniff'
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'KTR 模板渲染失败'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
