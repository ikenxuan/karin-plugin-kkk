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
  has_author_profile: true,
  total_favorited: 1200,
  following_count: 120,
  fans: 12000,
  share_url: 'https://example.test/music/1'
}

describe('抖音音乐信息海报 SSR', () => {
  it('封面和头像资源失效时仍保留封面兜底与作者文字', async () => {
    const stream = await renderToReadableStream(
      React.createElement(DouyinMusicInfo, {
        data,
        ctx: { scale: 1, theme: { mode: 'light' } }
      })
    )
    await stream.allReady
    const html = await new Response(stream).text()

    expect(html).toContain('lucide-music-2')
    expect(html).toContain('测试作者')
    expect(html).toContain('抖音号')
    expect(html).toContain('12345678')
    expect(html).toContain('获赞')
    expect(html).toContain('关注')
    expect(html).toContain('粉丝')
    expect(html).toContain('https://example.test/missing-cover.jpg')
    expect(html).toContain('missing-avatar')
  })

  it('PGC 音乐只显示纯文本曲作者和音乐使用数据，不渲染作者账号空项', async () => {
    const pgcData: DouyinMusicInfoData = {
      ...data,
      desc: 'We Never choose',
      username: '阿峰',
      user_count: '16.8万',
      material_use_count: '14.6万',
      duration: 40,
      is_pgc: true,
      cover_color_hsv: { h: 210, s: 23, v: 10 },
      has_author_profile: false,
      avater_url: '',
      user_shortid: '',
      total_favorited: undefined,
      following_count: undefined,
      fans: undefined
    }
    const stream = await renderToReadableStream(
      React.createElement(DouyinMusicInfo, {
        data: pgcData,
        ctx: { scale: 1, theme: { mode: 'dark' } }
      })
    )
    await stream.allReady
    const html = await new Response(stream).text()

    expect(html).toContain('PGC 曲库')
    expect(html).toContain('00:40')
    expect(html).toContain('曲作者')
    expect(html).toContain('阿峰')
    expect(html).toContain('使用人数')
    expect(html).toContain('16.8万')
    expect(html).toContain('使用作品')
    expect(html).toContain('14.6万')
    expect(html).toContain('data:image/webp;base64,')
    expect(html).toContain('background:transparent')
    expect(html).not.toContain('获赞')
    expect(html).not.toContain('关注')
    expect(html).not.toContain('粉丝')
    expect(html).not.toContain('lucide-user-round')
    expect(html).not.toContain('border-l')
    expect(html).not.toContain('border-t')
  })

  it('PGC 缺少作者和使用统计时不输出空信息区块', async () => {
    const stream = await renderToReadableStream(
      React.createElement(DouyinMusicInfo, {
        data: {
          ...data,
          username: '',
          user_count: '',
          material_use_count: '',
          is_pgc: true,
          has_author_profile: false,
          avater_url: '',
          user_shortid: '',
          total_favorited: undefined,
          following_count: undefined,
          fans: undefined
        },
        ctx: { scale: 1, theme: { mode: 'light' } }
      })
    )
    await stream.allReady
    const html = await new Response(stream).text()

    expect(html).not.toContain('曲作者')
    expect(html).not.toContain('使用人数')
    expect(html).not.toContain('使用作品')
    expect(html).not.toContain('lucide-user-round')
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
