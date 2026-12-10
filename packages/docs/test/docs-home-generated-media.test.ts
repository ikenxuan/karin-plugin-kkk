import { describe, expect, it } from 'vitest'

import { createHomeDitherCellsMarkup, createHomeMeshGradientMarkup, isHomeAvatarMedia } from '../lib/home-generated-media'
import { renderHomeTemplatePreview } from '../lib/home-template-preview'

describe('generated KTR homepage media', () => {
  it('uses the avatars package ordered-dither renderer for deterministic avatar vectors', () => {
    const first = createHomeDitherCellsMarkup('douyin-creator-avatar', 72)
    const second = createHomeDitherCellsMarkup('douyin-creator-avatar', 72)

    expect(first).toBe(second)
    expect(Number(/data-dither-cells="(\d+)"/.exec(first)?.[1])).toBeGreaterThan(64)
    expect((first.match(/M-?\d/g) ?? []).length).toBeGreaterThan(64)
    expect(first).not.toMatch(/<(?:image|canvas)\b|data:image\//i)
  })

  it('uses the avatars package mesh-gradient renderer for media placeholders', () => {
    const first = createHomeMeshGradientMarkup('douyin-video-cover')
    const second = createHomeMeshGradientMarkup('douyin-video-cover')

    expect(first).toBe(second)
    expect(first).toContain('<radialGradient')
    expect(first).toContain('gradientUnits="userSpaceOnUse"')
    expect(first).not.toMatch(/<(?:image|canvas)\b|data:image\//i)
  })

  it('distinguishes avatar slots from QR codes and ordinary cover art', () => {
    expect(isHomeAvatarMedia('https://skeleton.invalid/128/128/douyin-creator-avatar', '', 'h-20 w-20 rounded-full')).toBe(true)
    expect(isHomeAvatarMedia('https://skeleton.invalid/1024/1024/qr-code', '分享二维码', 'rounded-full')).toBe(false)
    expect(isHomeAvatarMedia('https://skeleton.invalid/720/1280/douyin-video-cover', '视频封面', 'rounded-2xl')).toBe(false)
  })

  it('applies dither avatars and generated gradients to the real KTR component output', async () => {
    const html = await renderHomeTemplatePreview('douyin/comment', 'dark')

    expect(html).toContain('data-ktr-avatar-dither')
    expect(html).toContain('data-ktr-media-generator="mesh-gradient"')
    expect(html).not.toMatch(/<(?:img|video)\b|data:image\//i)
  }, 30_000)

  it.each(['douyin/video-work', 'bilibili/videoInfo'])(
    'fills every original media viewport in %s without stretching the generated artwork',
    async (route) => {
      const html = await renderHomeTemplatePreview(route, 'dark')
      const media = [...html.matchAll(/<svg\b([^>]*\bdata-ktr-media-placeholder\b[^>]*)>([\s\S]*?)<\/svg>/g)]

      expect(media.length).toBeGreaterThan(0)
      expect(media.some(([, attributes]) => !/viewBox="0 0 (\d+) \1"/.test(attributes!))).toBe(true)
      expect(media.some(([, attributes]) => attributes!.includes('data-ktr-avatar-dither'))).toBe(true)

      for (const [, attributes, markup] of media) {
        const dimensions = /viewBox="0 0 (\d+) (\d+)"/.exec(attributes!)!
        const viewport = /^<svg\b([^>]*)>/.exec(markup!)?.[1]

        // A nested SVG maps the 256px algorithm onto the original media dimensions.
        // Centered slice fills portrait/landscape slots while keeping dither cells square.
        expect(viewport).toBeDefined()
        expect(viewport).toContain(`width="${dimensions[1]}"`)
        expect(viewport).toContain(`height="${dimensions[2]}"`)
        expect(viewport).toContain('viewBox="0 0 256 256"')
        expect(viewport).toContain('preserveAspectRatio="xMidYMid slice"')
      }

      expect(html).not.toMatch(
        /data-ktr-media-placeholder[^>]*viewBox="0 0 (?:[1-9]\d*) (?:[1-9]\d*)"[^>]*>[\s\S]{0,80}<rect x="(?:-)?(?:1\d{2,}|2\d{2,})/
      )
    },
    30_000
  )
})
