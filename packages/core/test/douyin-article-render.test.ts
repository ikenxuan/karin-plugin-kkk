import React from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// 文章正文、真实海报和图标不替换；二维码生成与头像取图独立于本次回归。
vi.mock('../ktr/template/components/QRCodeWithAvatar', () => ({
  QRCodeWithAvatar: () => React.createElement('span', { 'data-fixture': 'offline-article-qr' })
}))

import { DouyinArticleWork } from '../ktr/template/douyin/article-work/components/ArticleWork'
import type { DouyinArticleWorkData } from '../ktr/template/douyin/article-work/components/types'

const renderArticle = async (markdown: string, mode: 'light' | 'dark' = 'light', coverUrl?: string): Promise<string> => {
  const data: DouyinArticleWorkData = {
    title: '文章换行测试',
    markdown,
    cover_url: coverUrl,
    images: [],
    read_time: 1,
    dianzan: '1',
    pinglun: '0',
    shouchang: '0',
    share: '0',
    create_time: '2026-11-24 12:00',
    avater_url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
    username: '测试作者',
    抖音号: 'article-test',
    获赞: '1',
    关注: '0',
    粉丝: '0',
    share_url: 'https://www.douyin.com/'
  }
  const stream = await renderToReadableStream(
    React.createElement(DouyinArticleWork, {
      data,
      ctx: {
        scale: 1,
        theme: { mode },
        version: {
          plugin: 'kkk',
          pluginName: 'kkk',
          pluginVersion: '1.0.0',
          releaseType: 'Stable',
          poweredBy: 'Karin',
          frameworkVersion: '1.0.0'
        }
      }
    })
  )
  await stream.allReady
  return new Response(stream).text()
}

describe('抖音文章 Markdown 与封面', () => {
  it('封面 URL 缺失时仍正常渲染正文', async () => {
    const html = await renderArticle('Web 正文')

    expect(html).toContain('文章换行测试</h1>')
    expect(html).toContain('Web 正文')
    expect(html).not.toContain('alt="文章封面"')
  })

  it.each([
    ['light', '#c48854'],
    ['dark', '#3b526a']
  ] as const)('%s 主题下文章正文使用纯色面板，封面不再铺设弥散与杂色', async (mode) => {
    const coverUrl = 'https://example.com/article-cover.jpg'
    const html = await renderArticle('保持阅读对比', mode, coverUrl)
    const rootStyle = html.match(/<div class="[^"]*w-360[^"]*" style="([^"]*)">/)?.[1] ?? ''
    const main = html.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? ''
    const coverIndex = html.indexOf('alt="文章封面"')
    const titleIndex = html.indexOf('文章换行测试</h1>')

    expect(html).toContain('douyin-article-body')
    expect(html).toContain('bg-background')
    expect(rootStyle).not.toContain('background-color:')
    expect(html).toContain(coverUrl)
    expect(coverIndex).toBeGreaterThan(0)
    expect(coverIndex).toBeLessThan(titleIndex)
    expect(main).not.toContain('backdrop-filter:blur(')
    expect(main).not.toContain('filter:blur(')
    expect(main).not.toContain('feTurbulence')
    expect(main).not.toContain('douyinArticleWorkBackgroundNoise')
    expect(main).not.toContain('douyinArticleWorkCoverNoise')
    expect(html).toContain('保持阅读对比')
  })

  it.each(['<br>', '<br/>', '<br />', '<BR />'])('将段落内的 %s 渲染成换行', async (tag) => {
    const html = await renderArticle(`第一行${tag}第二行`)

    expect(html).toContain('第一行<br/>第二行')
  })

  it('保留相邻换行和换行标签后的正文', async () => {
    const html = await renderArticle('<br/>\n第二行<br/><br/>第三行')

    expect(html.match(/<br\s*\/?>/g) ?? []).toHaveLength(3)
    expect(html).toContain('第二行')
    expect(html).toContain('第三行')
    expect(html).not.toContain('&lt;br')
  })

  it.each(['`<br/>`', '```html\n<br/>\n```', '    <br/>', '&lt;br/&gt;', '\\<br/>'])('保留代码或转义文本 %s', async (markdown) => {
    const html = await renderArticle(markdown)

    expect(html).toContain('&lt;br/&gt;')
    expect(html).not.toMatch(/<br\s*\/?>/)
  })

  it('保持带属性的 HTML 标签和脚本内容为文本', async () => {
    const html = await renderArticle('<br onclick="alert(1)">\n\n<span title="<br/>">正文</span>\n\n<script>alert(1)</script>')

    expect(html).toContain('&lt;br onclick=')
    expect(html).toContain('&lt;span title=')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toMatch(/<br\s+onclick=/)
    expect(html).not.toContain('<script>')
  })

  it.each(['<!-- <br/> -->', '<script>const tag = "<br/>"</script>', '<style>/* <br/> */</style>'])(
    '保留 HTML 注释和原始文本元素 %s',
    async (markdown) => {
      const html = await renderArticle(markdown)

      expect(html).toContain('&lt;br/&gt;')
      expect(html).not.toMatch(/<br\s*\/?>/)
    }
  )

  it('保留 Markdown 图片尺寸清理', async () => {
    const html = await renderArticle('![图片描述](https://example.com/image.png width=600 height=400)')

    expect(html).toContain('src="https://example.com/image.png"')
    expect(html).not.toContain('width=600 height=400')
  })

  it('正文配图只渲染单张原图，不复制模糊底图或渐隐边缘', async () => {
    const html = await renderArticle('![文章配图](https://example.com/body-image.png)')
    const figure = html.match(/<figure\b[\s\S]*?<\/figure>/)?.[0] ?? ''

    expect(figure.match(/<img\b/g)).toHaveLength(1)
    expect(figure).not.toContain('mask-image:')
    expect(figure).not.toContain('blur-')
    expect(figure).not.toContain('drop-shadow-')
    expect(figure).toContain('文章配图</figcaption>')
  })

  it('长正文按内容自然延展，保留末尾段落且不生成整页纹理', async () => {
    const paragraph = '长文章正文始终使用稳定的纯色底，段落按内容自然向下延伸。'
    const markdown = Array.from({ length: 40 }, (_, index) => `${index + 1}、${paragraph}`).join('\n\n')
    const html = await renderArticle(markdown)
    const main = html.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? ''

    expect(main.match(/<p class="mb-10/g)).toHaveLength(40)
    expect(html).toContain(`40、${paragraph}</p>`)
    expect(main).not.toContain('feTurbulence')
    expect(main).not.toContain('filter:blur(')
  })
})
