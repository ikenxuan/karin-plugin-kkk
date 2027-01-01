import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// 只隔离宿主外壳和会取资源的二维码，五个模板与声明 SVG 必须使用生产实现。
vi.mock('../ktr/template/components/DefaultLayout', () => ({
  DefaultLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
vi.mock('../ktr/template/components/QRCodeWithAvatar', () => ({ QRCodeWithAvatar: () => <span data-fixture="offline-qr" /> }))

import { DouyinArticleWork } from '../ktr/template/douyin/article-work/components/ArticleWork'
import type { DouyinArticleWorkData } from '../ktr/template/douyin/article-work/components/types'
import { DouyinFavoriteList } from '../ktr/template/douyin/favorite-list/components/FavoriteList'
import type { DouyinFavoriteListData } from '../ktr/template/douyin/favorite-list/components/types'
import { DouyinImageWork } from '../ktr/template/douyin/image-work/components/ImageWork'
import type { DouyinImageWorkData } from '../ktr/template/douyin/image-work/components/types'
import { DouyinRecommendList } from '../ktr/template/douyin/recommend-list/components/RecommendList'
import type { DouyinRecommendListData } from '../ktr/template/douyin/recommend-list/components/types'
import type { DouyinVideoWorkData } from '../ktr/template/douyin/video-work/components/types'
import { DouyinVideoWork } from '../ktr/template/douyin/video-work/components/VideoWork'

const media = 'data:image/svg+xml,%3Csvg%20xmlns="http://www.w3.org/2000/svg"%20viewBox="0%200%201%201"/%3E'
const common = {
  dianzan: '1',
  pinglun: '2',
  shouchang: '3',
  share: '4',
  avater_url: media,
  username: '离线作者',
  author_ip_location: '北京',
  ip_location: '重庆',
  publish_location: '四川省 · 德阳市',
  create_time_timestamp: 1797941700,
  抖音号: 'offline',
  获赞: '1',
  关注: '2',
  粉丝: '3',
  share_url: 'offline:fixture'
}
const richText = { version: 1 as const, platform: 'douyin' as const, nodes: [{ type: 'text' as const, text: '离线正文' }] }
const time = '2026-12-22 12:15'
const video: DouyinVideoWorkData = { ...common, image_url: media, desc: richText, create_time: 1, create_time_text: time }
const image: DouyinImageWorkData = {
  ...common,
  image_list: { images: [{ url: media, media_type: 'static' }], total_count: 1 },
  desc: richText,
  create_time: 1,
  create_time_text: time
}
const article: DouyinArticleWorkData = {
  ...common,
  title: '离线文章',
  markdown: '离线正文',
  images: [],
  read_time: 1,
  create_time: time
}
const list = {
  ...common,
  image_url: media,
  desc: '离线正文',
  tuijian: '5',
  create_time: time,
  author_username: '离线作者',
  author_avatar: media,
  author_douyin_id: 'offline'
}
const recommend: DouyinRecommendListData = {
  ...list,
  recommender_username: '推荐者',
  recommender_avatar: media,
  recommender_douyin_id: 'offline-recommend'
}
const favorite: DouyinFavoriteListData = { ...list, liker_username: '点赞者', liker_avatar: media, liker_douyin_id: 'offline-favorite' }
type Mode = 'light' | 'dark'
type Declaration = { author_declaration?: string; ai_label?: '作品含 AI 生成内容'; platform_notice?: string; author_ip_location?: string }
const templates = ['video-work', 'image-work', 'article-work', 'recommend-list', 'favorite-list'] as const
type Template = (typeof templates)[number]
const render = (template: Template, mode: Mode, declaration: Declaration): string => {
  const ctx = { scale: 1, theme: { mode } }
  switch (template) {
    case 'video-work':
      return renderToStaticMarkup(<DouyinVideoWork data={{ ...video, ...declaration }} ctx={ctx} />)
    case 'image-work':
      return renderToStaticMarkup(<DouyinImageWork data={{ ...image, ...declaration }} ctx={ctx} />)
    case 'article-work':
      return renderToStaticMarkup(<DouyinArticleWork data={{ ...article, ...declaration }} ctx={ctx} />)
    case 'recommend-list':
      return renderToStaticMarkup(<DouyinRecommendList data={{ ...recommend, ...declaration }} ctx={ctx} />)
    case 'favorite-list':
      return renderToStaticMarkup(<DouyinFavoriteList data={{ ...favorite, ...declaration }} ctx={ctx} />)
  }
}
const icon = (html: string) => html.match(/<svg\b[^>]*data-author-declaration-icon=""[^>]*>[\s\S]*?<\/svg>/g) ?? []
const row = (html: string) => html.match(/<div\b[^>]*data-author-declaration=""[^>]*>[\s\S]*?<\/div>/)?.[0] ?? ''

for (const template of templates) {
  describe(`${template} 作者声明真实 SSR`, () => {
    for (const mode of ['light', 'dark'] as const) {
      it(`${mode} 作者声明左侧恰有一个灰色扩音器小手柄 SVG`, () => {
        const text = '作者声明：内容由 AI 生成'
        const html = render(template, mode, { author_declaration: text })
        expect(html).toContain(text)
        expect(icon(html)).toHaveLength(1)
        expect(icon(html)[0]).toContain('width="1em"')
        expect(icon(html)[0]).toContain('height="1em"')
        expect(icon(html)[0]).toContain('aria-hidden="true"')
        expect(icon(html)[0]).toContain('focusable="false"')
        expect(icon(html)[0]).toContain('fill="currentColor"')
        expect(icon(html)[0]).toContain('shrink-0')
        expect(html.indexOf(icon(html)[0])).toBeLessThan(html.indexOf(text))
      })
      it.each([undefined, '', '  \n\t'])(`${mode} 空声明 %j 无图标`, (text) => {
        const html = render(template, mode, { author_declaration: text })
        expect(icon(html)).toHaveLength(0)
        expect(html).not.toContain('data-author-declaration=""')
      })
      it(`${mode} 非 AI 作者原文不改写、不借声明推断平台 AI`, () => {
        const text = '  作者声明：这是本人实拍，仅供参考。\n保留原文与空格  '
        const html = render(template, mode, { author_declaration: text })
        expect(html).toContain(text)
        expect(icon(html)).toHaveLength(1)
        expect(html).not.toContain('作品含 AI 生成内容')
      })
      it(`${mode} 仅平台 AI 行无声明图标`, () => {
        const html = render(template, mode, { ai_label: '作品含 AI 生成内容' })
        expect(html).toContain('作品含 AI 生成内容')
        expect(icon(html)).toHaveLength(0)
      })
      it(`${mode} 作者声明与平台 AI 行各自独立`, () => {
        const text = '作者声明：演绎内容'
        const html = render(template, mode, { author_declaration: text, ai_label: '作品含 AI 生成内容' })
        expect(icon(html)).toHaveLength(1)
        expect(row(html)).toContain(text)
        expect(row(html)).not.toContain('作品含 AI 生成内容')
        expect(html).toContain('data-work-notices=""')
        expect(html).toContain('data-work-notice-icon=""')
      })
      it(`${mode} 长声明可换行、不截断，图标前置且不压缩`, () => {
        const text = `作者声明：${'原文保留与长单词VeryLongUnbrokenWord'.repeat(25)}\n末尾原文`
        const html = render(template, mode, { author_declaration: text })
        expect(html).toContain(text)
        expect(icon(html)).toHaveLength(1)
        expect(row(html)).toContain('flex')
        expect(row(html)).toContain('items-start')
        expect(row(html)).toContain('min-w-0')
        expect(row(html)).toContain('whitespace-pre-wrap')
        expect(row(html)).toContain('[overflow-wrap:anywhere]')
        expect(row(html)).not.toMatch(/truncate|line-clamp|whitespace-nowrap/)
        expect(html.indexOf(icon(html)[0])).toBeLessThan(html.indexOf(text))
      })
    }
    it('时间和作品发布地只出现一次，不与作者 IP 混用', () => {
      const html = render(template, 'light', {})
      expect(html.match(/data-work-publication=""/g)).toHaveLength(1)
      expect(html.match(/data-author-ip=""/g)).toHaveLength(1)
      expect(html.match(/IP：北京/g)).toHaveLength(1)
      expect(html.match(/德阳市/g)).toHaveLength(1)
      expect(html.split(time)).toHaveLength(2)
      expect(html).not.toMatch(/发布于|重庆|data-work-relative-time|data-relative-time-text|data-author-location/)
    })
    it('作者 IP 缺失时不留占位，也不使用作品 IP', () => {
      const html = render(template, 'dark', { author_ip_location: undefined })
      expect(html).not.toMatch(/data-author-ip|IP：|重庆/)
      expect(html).toContain('德阳市')
    })
  })
}

describe.each([
  ['video-work', '离线正文', 'alt="视频封面"'],
  ['image-work', '离线正文', 'alt="图文封面"'],
  ['article-work', '离线文章', '离线正文']
] as const)('%s 作品海报', (template, title, body) => {
  it('昵称下展示作品时间和地点，声明与平台提示在标题后、封面或文章正文前', () => {
    const html = render(template, 'dark', { author_declaration: '作者声明：演绎内容', platform_notice: '个人观点，仅供参考' })
    const header = html.match(/<header\b.*?<\/header>/s)?.[0] ?? ''
    expect(header).toMatch(
      /离线作者.*data-work-publication.*data-publication-time-icon.*2026-12-22 12:15.*data-publication-location-icon.*德阳市/s
    )
    expect(header).not.toContain('data-author-ip')
    const start = html.indexOf(title)
    const end = html.indexOf(body)
    expect(start).toBeGreaterThan(html.indexOf('德阳市'))
    expect(end).toBeGreaterThan(start)
    const notices = html.slice(start, end)
    expect(notices).toContain('data-work-notices=""')
    expect(notices).toContain('作者声明：演绎内容')
    expect(notices).toContain('个人观点，仅供参考')
    expect(row(notices)).toContain('select-text')
  })
  it('底部抖音号与作者 IP 之间有细竖线，保留统计和二维码', () => {
    const html = render(template, 'light', {})
    const footer = html.match(/<footer\b.*?<\/footer>/s)?.[0] ?? ''
    expect(footer).toContain('data-work-footer=""')
    expect(footer).toMatch(/抖音号[:：]\s*offline.*border-l.*data-author-ip=""[^>]*>IP：北京/s)
    expect(footer).not.toMatch(/data-author-ip=""[^>]*\bbg-/)
    expect(footer).not.toContain('data-work-publication')
    for (const label of ['获赞', '关注', '粉丝', 'data-fixture="offline-qr"', 'data-qr-caption=""']) expect(footer).toContain(label)
  })
})

it.each(['recommend-list', 'favorite-list'] as const)('%s 紧凑作者区区分作者 IP 和作品发布地', (template) => {
  const html = render(template, 'dark', { author_declaration: '作者声明：布局校验' })
  expect(html).toMatch(/离线作者.*抖音号[:：]\s*offline.*data-author-ip.*IP：北京/s)
  expect(html).toMatch(/data-work-publication.*data-publication-time-icon.*2026-12-22 12:15.*data-publication-location-icon.*德阳市/s)
  expect(html).toContain('alt="Cover"')
  expect(html).toContain('data-fixture="offline-qr"')
  expect(html).toContain('作者声明：布局校验')
})
