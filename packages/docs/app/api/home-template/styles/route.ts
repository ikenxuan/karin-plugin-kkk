import { KTR_TEMPLATE_ROUTES } from '@/lib/home-data'
import { getHomeTemplateCacheControl } from '@/lib/home-ktr-document'

export async function GET(request: Request) {
  // Production CSS is generated alongside the static KTR previews during the build.
  // Do not trace the build-time KTR filesystem compiler into this server function.
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 })

  const route = new URL(request.url).searchParams.get('route') ?? undefined
  if (route && !KTR_TEMPLATE_ROUTES.some((template) => template.route === route)) {
    return Response.json({ error: 'Unknown KTR template route' }, { status: 404 })
  }
  try {
    const { compileHomeTemplateStyles } = await import('@/lib/home-template-preview')
    const css = await compileHomeTemplateStyles(undefined, route)
    return new Response(css, {
      headers: {
        'content-type': 'text/css; charset=utf-8',
        'cache-control': getHomeTemplateCacheControl(process.env.NODE_ENV === 'development'),
        'x-content-type-options': 'nosniff'
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'KTR 样式编译失败'
    return Response.json({ error: message }, { status: 500 })
  }
}
