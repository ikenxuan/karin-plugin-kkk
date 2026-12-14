import path from 'node:path'

import { HtmlWrapper } from '@karinjs/template-react'
import React from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { DouyinMusicInfo } from '../ktr/template/douyin/musicinfo/components/MusicInfo'
import type { DouyinMusicInfoData } from '../ktr/template/douyin/musicinfo/components/types'

const data: DouyinMusicInfoData = {
  image_url: 'https://example.test/missing-cover.jpg',
  desc: '夜航',
  music_id: '7460000000000000000',
  create_time: '2026-12-14',
  user_count: '12000',
  avater_url: 'missing-avatar',
  username: '测试作者',
  user_shortid: '12345678',
  total_favorited: 1200,
  following_count: 120,
  fans: 12000,
  share_url: 'https://example.test/music/1'
}

describe('抖音音乐信息海报 SSR', () => {
  it('图片资源失效时仍输出封面渐变与头像占位层', async () => {
    const stream = await renderToReadableStream(
      React.createElement(DouyinMusicInfo, {
        data,
        ctx: { scale: 1, theme: { mode: 'light' } }
      })
    )
    await stream.allReady
    const html = await new Response(stream).text()

    expect(html).toContain('lucide-music-2')
    expect(html).toContain('lucide-user-round')
    expect(html).toContain('https://example.test/missing-cover.jpg')
    expect(html).toContain('missing-avatar')
  })

  it('本地封面与头像经过 KTR 改写后可从生产截图文件加载', async () => {
    const ctx = { scale: 1, theme: { mode: 'light' as const } }
    const stream = await renderToReadableStream(
      React.createElement(DouyinMusicInfo, {
        data: { ...data, image_url: '/image/bilibili/res-local1.png', avater_url: '/image/frame-logo.png' },
        ctx
      })
    )
    await stream.allReady
    const wrapper = new HtmlWrapper({ assetsDir: path.join(import.meta.dirname, '../resources'), assetsInlineLimit: 0 })
    const html = wrapper.wrapContent(await new Response(stream).text(), ctx)

    expect(html).toMatch(/file:\/\/\/[^"\s]+\/image\/bilibili\/res-local1\.png/)
    expect(html).toMatch(/file:\/\/\/[^"\s]+\/image\/frame-logo\.png/)
    expect(html).not.toMatch(/(?:src|href)="\/image\/|url\((?:&quot;|["'])?\/image\//)
  })
})
