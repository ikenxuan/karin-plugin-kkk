import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { KTR_TEMPLATE_ROUTES } from '../lib/home-data'
import {
  collectKtrTemplateGlyphs,
  compileHomeTemplateStyles,
  getHomeTemplateFontData,
  renderHomeTemplatePreview
} from '../lib/home-template-preview'

describe('homepage KTR component previews', () => {
  it('renders the actual KTR poster component while replacing image bytes with code-generated gradients', async () => {
    const html = await renderHomeTemplatePreview('douyin/video-work', 'dark')

    expect(html).toContain('扫码查看作品详情')
    expect(html).toContain('data-ktr-media-placeholder')
    expect(html).not.toMatch(/<(?:img|video)\b/i)
    expect(html).not.toContain('skeleton.invalid')
    expect(html).toMatch(/class="[^"]*\bw-360\b/)
    expect(html).toContain('width:1440px')
    expect(html).toContain('px-20 pt-18')
    expect(html).toContain('relative -mx-20 mt-12 overflow-visible')
  }, 60_000)

  it.each([
    ['dark', '0.1'],
    ['light', '0.08']
  ] as const)(
    'keeps the %s live-photo poster grain subtle and monochrome',
    async (theme, opacity) => {
      const html = await renderHomeTemplatePreview('other/live-photo-tip', theme)

      expect(html).toContain(`opacity:${opacity}`)
      expect(html).toContain('type="discrete" tableValues="0 1"')
      expect(html).not.toContain('slope="2.2" intercept="-0.6"')
    },
    30_000
  )

  it.each(KTR_TEMPLATE_ROUTES.map(({ route }) => [route]))(
    'renders both themes of %s without image bytes or external media',
    async (route) => {
      for (const theme of ['light', 'dark'] as const) {
        const html = await renderHomeTemplatePreview(route, theme)

        expect(html.length, `${route}:${theme}`).toBeGreaterThan(100)
        expect(html, `${route}:${theme}`).not.toMatch(/<(?:img|video)\b/i)
        expect(html, `${route}:${theme}`).not.toMatch(/data:image\/|skeleton\.invalid|url\(["']?https?:/)
      }
    },
    120_000
  )

  it('offers the real KTR routes to the interactive preview catalog', () => {
    expect(KTR_TEMPLATE_ROUTES.map(({ route }) => route)).toContain('other/help')
    expect(KTR_TEMPLATE_ROUTES.map(({ route }) => route)).toContain('statistics/global')
  })

  it('preserves the auto-sized KTR logo and does not render a detached forwarded image', async () => {
    const html = await renderHomeTemplatePreview('bilibili/dynamic/DYNAMIC_TYPE_FORWARD')
    const logo = readFileSync(new URL('../../core/resources/image/frame-logo.png', import.meta.url))
    const logoWidth = logo.readUInt32BE(16)
    const logoHeight = logo.readUInt32BE(20)
    const placeholders = html.match(/<svg\b[^>]*data-ktr-media-placeholder[^>]*>/g) ?? []

    expect(placeholders.some((tag) => tag.includes(`viewBox="0 0 ${logoWidth} ${logoHeight}"`))).toBe(true)
    expect(html).not.toContain('aria-label="图片1"')
    expect(html).not.toContain('pointer-events-none absolute inset-0')
  }, 30_000)

  it('compiles unscoped KTR styles with every local font asset mapped to its compact subset', async () => {
    const css = await compileHomeTemplateStyles()

    expect(css).toContain('.w-360')
    expect(css).toContain("url('/api/home-template/fonts/harmony-regular.woff2') format('woff2')")
    expect(css).toContain("url('/api/home-template/fonts/geist-mono.woff2') format('woff2')")
    expect(css).not.toContain('.ktr-preview .w-360')
    expect(css).not.toContain("@import 'tailwindcss'")
  })

  it('supports static font URLs for production-generated preview styles', async () => {
    const css = await compileHomeTemplateStyles('/home-template-fonts')

    expect(css).toContain("url('/home-template-fonts/harmony-regular.woff2') format('woff2')")
    expect(css).not.toContain('/api/home-template/fonts/')
  })

  it('compiles only the utilities used by a given preview while preserving original nested theme rules', async () => {
    const full = await compileHomeTemplateStyles()
    const compact = await compileHomeTemplateStyles('/api/home-template/fonts', 'douyin/video-work')

    expect(compact.length).toBeLessThan(full.length / 2)
    expect(compact).toContain('.w-360')
    expect(compact).toContain('.rounded-')
    expect(compact).toContain('--theme-bg')
    expect(compact).toContain('harmony-bold.woff2')
    expect(compact).not.toContain('.md\\:grid-cols-12')
  }, 30_000)

  it('includes static KTR component copy in the homepage font subset source', async () => {
    const glyphs = await collectKtrTemplateGlyphs()

    expect(glyphs).toContain('访问 Karin Web 控制台首页，查看 Karin 版本信息')
    expect(glyphs).toContain('Need Help? / 需要帮助？')
  })

  it('embeds the original font with only the current poster glyphs instead of every homepage glyph', async () => {
    const css = await compileHomeTemplateStyles('/api/home-template/fonts', 'douyin/video-work')
    expect(css).toContain("url('/api/home-template/fonts/douyin--video-work__harmony-regular.woff2')")
    const shared = await getHomeTemplateFontData('harmony-regular.woff2')
    const poster = await getHomeTemplateFontData('douyin--video-work__harmony-regular.woff2')
    expect(poster?.subarray(0, 4).toString()).toBe('wOF2')
    expect(poster!.length).toBeGreaterThan(1000)
    expect(poster!.length).toBeLessThan(shared!.length / 4)
    expect(await getHomeTemplateFontData('unknown--route__harmony-regular.woff2')).toBeUndefined()
    expect(await getHomeTemplateFontData('../harmony-regular.woff2')).toBeUndefined()
  }, 30_000)

  it('rejects unknown template routes rather than bundling arbitrary source paths', async () => {
    await expect(renderHomeTemplatePreview('../package.json', 'dark')).rejects.toThrow('Unknown KTR template route')
  })
})
