import React from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { KuaishouImageWork } from '../ktr/template/kuaishou/image-work/components/ImageWork'
import type { KuaishouImageWorkData } from '../ktr/template/kuaishou/image-work/components/types'
import { generateQRCode } from '../ktr/utils/QRcode'

const images = Array.from({ length: 8 }, (_, index) => `https://example.test/frame-${index + 1}.jpg`)

const render = async (data: KuaishouImageWorkData, mode: 'light' | 'dark' = 'light') => {
  const stream = await renderToReadableStream(<KuaishouImageWork data={data} ctx={{ scale: 1, theme: { mode } }} />)
  await stream.allReady
  return new Response(stream).text()
}

describe('快手图文海报 SSR', () => {
  it('单图不留缩略图带，缺失的作者、互动和二维码不占位', async () => {
    const html = await render({ images: images.slice(0, 1) })
    expect(html).toContain('width:1440px')
    expect(html).toContain('快手')
    expect(html.match(/<img [^>]*object-contain[^>]*>/)?.[0]).toContain(`src="${images[0]}"`)
    expect(html).not.toMatch(/<ol|<footer|头像|快手号|二维码|扫码|浏览|点赞|评论|分享|undefined|null/)
  })

  it.each([2, 5, 8])('%i 张图按原顺序展示首图和最多四张缩略图，只标记未展示数量', async (total) => {
    const html = await render({ images: images.slice(0, total) })
    const strip = html.match(/<ol\b.*?<\/ol>/s)?.[0] ?? ''
    expect(Array.from(strip.matchAll(/src="([^"]+)"/g), (match) => match[1])).toEqual(images.slice(1, Math.min(total, 5)))
    if (total === 8) {
      expect(strip.split('<li').at(-1)).toContain('+3')
      expect(html).not.toContain(images[5])
    } else {
      expect(strip).not.toMatch(/\+\d+/)
    }
  })

  it('保留真实零值，缺项不补零', async () => {
    const html = await render({ images, viewCount: 123, likeCount: 0, shareCount: 8 })
    expect(html.replace(/<[^>]+>/g, '')).toContain('浏览123点赞0分享8')
    expect(html).not.toContain('评论')
  })

  it('昵称下展示时间，保留头像和多行长文案，转义正文中的标记', async () => {
    const userName = '测试昵称'.repeat(20)
    const caption = '一段很长的测试文案'.repeat(32)
    const html = await render({
      images,
      userName,
      createTime: '12:34',
      headUrl: 'https://example.test/avatar.png',
      caption: `${caption}\n<测试>`
    })
    expect(html).toContain('src="https://example.test/avatar.png"')
    expect(html.replace(/<[^>]+>/g, '')).toContain(`${userName}12:34`)
    expect(html).toContain(`${caption}\n&lt;测试&gt;`)
  })

  it.each(['light', 'dark'] as const)('%s 模式按作品链接生成二维码，长快手号和评论数独立展示', async (mode) => {
    const shareUrl = 'https://example.test/post'
    const kwaiId = 'demo'.repeat(50)
    const html = await render({ images, shareUrl, kwaiId, commentCount: 0 }, mode)
    expect(html).toContain(kwaiId)
    expect(html).toContain('快手号')
    expect(html.replace(/<[^>]+>/g, '')).toContain('评论0')
    expect(html).toContain(`src="${generateQRCode(shareUrl, mode === 'dark')}"`)
    expect(html).toContain('alt="作品二维码"')
  })
})
