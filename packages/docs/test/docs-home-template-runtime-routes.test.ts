import { afterEach, describe, expect, it, vi } from 'vitest'

import { GET as getTemplateFont } from '../app/api/home-template/fonts/[filename]/route'
import { GET as getTemplatePreview } from '../app/api/home-template/route'
import { GET as getTemplateStyles } from '../app/api/home-template/styles/route'

vi.mock('@/lib/home-template-preview', () => {
  throw new Error('Filesystem-backed KTR preview module must not load in production routes')
})

describe('production KTR preview routes', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('does not load the runtime template renderer when static previews are deployed', async () => {
    vi.stubEnv('NODE_ENV', 'production')

    const response = await getTemplatePreview(new Request('https://docs.example.test/api/home-template?route=douyin/videoInfo'))

    expect(response.status).toBe(404)
  })

  it('does not load the runtime stylesheet compiler when static styles are deployed', async () => {
    vi.stubEnv('NODE_ENV', 'production')

    const response = await getTemplateStyles(new Request('https://docs.example.test/api/home-template/styles'))

    expect(response.status).toBe(404)
  })

  it('does not load the runtime font subsetter when static fonts are deployed', async () => {
    vi.stubEnv('NODE_ENV', 'production')

    const response = await getTemplateFont(new Request('https://docs.example.test/api/home-template/fonts/geist-mono.woff2'), {
      params: Promise.resolve({ filename: 'geist-mono.woff2' })
    })

    expect(response.status).toBe(404)
  })
})
