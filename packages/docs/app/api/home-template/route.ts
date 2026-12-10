import { NextResponse } from 'next/server'

import { KTR_TEMPLATE_ROUTES } from '@/lib/home-data'
import { renderHomeTemplatePreview } from '@/lib/home-template-preview'

const allowedRoutes = new Set(KTR_TEMPLATE_ROUTES.map(({ route }) => route))

export async function GET(request: Request) {
  const url = new URL(request.url)
  const route = url.searchParams.get('route') ?? ''
  const requestedTheme = url.searchParams.get('theme')
  const theme = requestedTheme === 'light' ? 'light' : 'dark'

  if (!allowedRoutes.has(route)) {
    return NextResponse.json({ error: 'Unknown KTR template route' }, { status: 404 })
  }

  try {
    const html = await renderHomeTemplatePreview(route, theme)
    return new Response(html, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=3600, stale-while-revalidate=86400',
        'x-content-type-options': 'nosniff'
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'KTR 模板渲染失败'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
