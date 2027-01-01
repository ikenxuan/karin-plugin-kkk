import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../ktr/template/components/DefaultLayout', () => ({
  DefaultLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
vi.mock('../ktr/template/components/QRCodeWithAvatar', () => ({ QRCodeWithAvatar: () => <span data-fixture="offline-qr" /> }))

import { WorkNotices } from '../ktr/template/douyin/components/WorkNotices'
import { DouyinImageWork } from '../ktr/template/douyin/image-work/components/ImageWork'
import type { DouyinImageWorkData } from '../ktr/template/douyin/image-work/components/types'

const renderNotices = (props: React.ComponentProps<typeof WorkNotices>) => renderToStaticMarkup(<WorkNotices {...props} />)
const count = (html: string, key: string) => html.split(`${key}=""`).length - 1
const publicationText = (html: string) =>
  (html.match(/<div data-work-publication=""[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const image = 'data:image/svg+xml,%3Csvg%20xmlns="http://www.w3.org/2000/svg"%20viewBox="0%200%201%201"/%3E'
const data: DouyinImageWorkData = {
  image_list: { images: [{ url: image, media_type: 'static' }], total_count: 1 },
  desc: { version: 1, platform: 'douyin', nodes: [{ type: 'text', text: '底部前的真实正文' }] },
  create_time: 1797941700,
  create_time_text: '2026-12-22 12:15',
  avater_url: image,
  username: '离线作者',
  dianzan: '10',
  pinglun: '2',
  shouchang: '3',
  share: '4',
  抖音号: 'offline',
  获赞: '10',
  关注: '20',
  粉丝: '30',
  share_url: 'offline:fixture'
}

for (const mode of ['light', 'dark'] as const) {
  describe(`${mode}真实模板作者与作品位置独立`, () => {
    const render = (props: Partial<DouyinImageWorkData>) =>
      renderToStaticMarkup(<DouyinImageWork data={{ ...data, ...props }} ctx={{ scale: 1, theme: { mode } }} />)
    it('作者 IP 与作品发布地独立，IP 前缀只出现一次', () => {
      const html = render({ author_ip_location: 'IP属地：重庆', ip_location: '广东', publish_location: '广西壮族自治区 · 南宁市' })
      expect(html).toMatch(/data-author-ip=""[^>]*>IP：重庆<\/span>/)
      expect(publicationText(html)).toBe('2026-12-22 12:15 广西壮族自治区 南宁市')
      expect(html).not.toContain('广东')
    })
    it('空白作者 IP 不借作品 IP 补，也不留分隔线', () => {
      const html = render({ author_ip_location: '  ', ip_location: '广东', publish_location: '广西壮族自治区 · 南宁市' })
      expect(html).not.toMatch(/data-author-ip|IP：|广东/)
      expect(html).not.toMatch(/抖音号[:：]\s*offline<\/span>\s*<span[^>]*border-l/)
      expect(publicationText(html)).toBe('2026-12-22 12:15 广西壮族自治区 南宁市')
    })
    it('仅作者属地不编造作品IP或发布地', () => {
      const html = render({ author_ip_location: '重庆' })
      expect(html).toContain('IP：重庆')
      expect(publicationText(html)).toBe('2026-12-22 12:15')
      expect(html).not.toContain('data-publication-location-icon')
    })
    it('个人观点与声明在图文封面前，只保留原文和各自图标', () => {
      const html = render({ author_declaration: '作者声明：虚构演绎', platform_notice: '个人观点，仅供参考' })
      expect(count(html, 'data-author-declaration-icon')).toBe(1)
      expect(count(html, 'data-work-notice-icon')).toBe(1)
      expect(html).not.toContain('作品含 AI 生成内容')
      const position = html.indexOf('data-work-notices=""')
      expect(position).toBeGreaterThan(html.indexOf('底部前的真实正文'))
      expect(position).toBeLessThan(html.indexOf('alt="图文封面"'))
      expect(position).toBeLessThan(html.indexOf('data-fixture="offline-qr"'))
    })
  })
}

describe('共享作品提示的精确去重与原文', () => {
  it('同平台文案与兼容AI标签只一条', () => {
    const html = renderNotices({ platform_notice: '作品含 AI 生成内容', ai_label: '作品含 AI 生成内容' })
    expect(count(html, 'data-work-notice-icon')).toBe(1)
    expect(html.split('作品含 AI 生成内容')).toHaveLength(2)
  })
  it('个人观点与独立AI事实不同，保留两条而不改文案', () => {
    const html = renderNotices({ platform_notice: '个人观点，仅供参考', ai_label: '作品含 AI 生成内容' })
    expect(count(html, 'data-work-notice-icon')).toBe(2)
    expect(html).toContain('个人观点，仅供参考')
    expect(html).toContain('作品含 AI 生成内容')
    expect(count(html, 'data-author-declaration-icon')).toBe(0)
  })
  it('声明原文含AI不生成平台AI标签', () => {
    const html = renderNotices({ author_declaration: '作者声明：内容由 AI 生成' })
    expect(count(html, 'data-author-declaration-icon')).toBe(1)
    expect(count(html, 'data-work-notice-icon')).toBe(0)
  })
  it.each([{}, { author_declaration: '  ' }, { platform_notice: '\n\t' }, { ai_label: '' }])('空提示%j不留区或图标', (props) => {
    expect(renderNotices(props)).toBe('')
  })
  it('长平台提示保留空白换行、可换行、不截断', () => {
    const text = `  个人观点，仅供参考\n${'VeryLongUnbrokenWord'.repeat(40)}  `
    const html = renderNotices({ platform_notice: text })
    expect(html).toContain(text)
    expect(html).toContain('whitespace-pre-wrap')
    expect(html).toContain('[overflow-wrap:anywhere]')
    expect(html).toContain('shrink-0')
    expect(html).not.toMatch(/truncate|line-clamp|whitespace-nowrap/)
    expect(html.indexOf('data-work-notice-icon')).toBeLessThan(html.indexOf(text))
  })
})

describe('提示边界与原文精确保留', () => {
  it('平台AI文案首尾空白不造成重复，原文仍显示', () => {
    const content = '  作品含 AI 生成内容\n '
    const html = renderNotices({ platform_notice: content, ai_label: '作品含 AI 生成内容' })
    expect(count(html, 'data-work-notice-icon')).toBe(1)
    expect(html).toContain(content)
  })
  it('不同提示不因含AI字样或相同图标被合并', () => {
    const html = renderNotices({ platform_notice: '内容真实性存疑，请注意甄别', ai_label: '作品含 AI 生成内容' })
    expect(count(html, 'data-work-notice-icon')).toBe(2)
    expect(html).toContain('内容真实性存疑，请注意甄别')
    expect(html).toContain('作品含 AI 生成内容')
  })
})

describe('最终简洁版海报排版', () => {
  it('声明和提示独立并排，宽度不足才换行', () => {
    const html = renderNotices({ author_declaration: '作者声明：内容由 AI 生成', platform_notice: '作品含 AI 生成内容' })
    const outer = html.match(/<div data-work-notices=""[^>]*>/)?.[0] ?? ''
    expect(outer).toContain('flex-wrap')
    expect(outer).not.toContain('flex-col')
    expect(count(html, 'data-author-declaration-icon')).toBe(1)
    expect(count(html, 'data-work-notice-icon')).toBe(1)
  })
  it('缺少准确时间文本时，图文海报按秒级时间戳显示到分钟', () => {
    const html = renderToStaticMarkup(
      <DouyinImageWork
        data={{ ...data, create_time_text: undefined, create_time: new Date(2026, 0, 2, 3, 4, 59).getTime() / 1000 }}
        ctx={{ scale: 1, theme: { mode: 'dark' } }}
      />
    )
    expect(publicationText(html)).toBe('2026-01-02 03:04')
  })
})
