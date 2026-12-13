import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { GET as getTemplatePreview } from '../app/api/home-template/route'
import { findTemplateRoute, KTR_TEMPLATE_ROUTES, SHOWCASE_ITEMS } from '../lib/home-data'
import { generateHomeTemplateMock } from '../scripts/home-template-mocks'

const RETIRED_ROUTE = 'douyin/dynamic'
const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../core/ktr/template')

describe('retired Douyin dynamic template', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is absent from the homepage gallery and preview catalog', () => {
    expect(SHOWCASE_ITEMS.map(({ templateRoute }) => templateRoute)).not.toContain(RETIRED_ROUTE)
    expect(SHOWCASE_ITEMS.flatMap(({ panels }) => panels.map(({ templateRoute }) => templateRoute))).not.toContain(RETIRED_ROUTE)
    expect(KTR_TEMPLATE_ROUTES.map(({ route }) => route)).not.toContain(RETIRED_ROUTE)
    expect(findTemplateRoute(RETIRED_ROUTE)).toBeUndefined()
    expect(existsSync(path.join(TEMPLATE_ROOT, RETIRED_ROUTE))).toBe(false)
  })

  it('is absent from the generated Core template registry', () => {
    const registry = readFileSync(new URL('../../core/.ktr/registry-types.d.ts', import.meta.url), 'utf8')
    const routes = [...registry.matchAll(/^\s+'([^']+)': typeof import\(/gm)].map((match) => match[1])

    expect(routes).toContain('douyin/video-work')
    expect(routes).not.toContain(RETIRED_ROUTE)
  })

  it.each(['light', 'dark'])(
    'returns 404 for the retired %s preview in development',
    async (theme) => {
      vi.stubEnv('NODE_ENV', 'development')

      const response = await getTemplatePreview(
        new Request(`https://docs.example.test/api/home-template?route=${RETIRED_ROUTE}&theme=${theme}`)
      )

      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'Unknown KTR template route' })
    },
    30_000
  )

  it('rejects mock generation for the retired preview route', async () => {
    await expect(generateHomeTemplateMock(RETIRED_ROUTE)).rejects.toThrow('未知首页模板路由')
  }, 30_000)
})
