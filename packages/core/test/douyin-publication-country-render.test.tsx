import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

// 只隔离海报外壳和会拉取媒体的二维码；发布地、正文与图片组件使用生产实现。
vi.mock('../ktr/template/components/DefaultLayout', () => ({
  DefaultLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
vi.mock('../ktr/template/components/QRCodeWithAvatar', () => ({ QRCodeWithAvatar: () => <span data-fixture="offline-qr" /> }))

import { DouyinImageWork } from '../ktr/template/douyin/image-work/components/ImageWork'
import type { DouyinImageWorkData } from '../ktr/template/douyin/image-work/components/types'
import { createPublishLocationResolver, formatDouyinPublishLocation } from '../src/platform/douyin/publication'
import { createWorkPublicationResolver } from '../src/platform/douyin/publication/view'

const directory = mkdtempSync(join(tmpdir(), 'kkk-country-render-'))
writeFileSync(
  join(directory, 'geonames-publish-countries.json'),
  JSON.stringify({ CN: { name_en: 'China', iso3: 'CHN', geoname_id: '1814991' } })
)
writeFileSync(
  join(directory, 'cn-publish-locations.json'),
  JSON.stringify({ '441900': { province: '广东省', city: '东莞市' }, '510600': { province: '四川省', city: '德阳市' } })
)
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const resolve = createWorkPublicationResolver(createPublishLocationResolver({ dataDirectory: directory }))

const data = (work: Record<string, unknown>): DouyinImageWorkData => {
  const publication = resolve(work)
  return {
    image_list: { images: [{ url: 'https://example.test/image.jpg', media_type: 'static' }], total_count: 1 },
    desc: { version: 1, platform: 'douyin', nodes: [{ type: 'text', text: '#高压锅炖猪蹄' }] },
    create_time: 1796104342,
    create_time_text: publication.create_time_text ?? undefined,
    ip_location: publication.ip_location ?? undefined,
    publish_location: formatDouyinPublishLocation(publication),
    avater_url: 'https://example.test/avatar.png',
    username: '测试作者',
    dianzan: '297',
    pinglun: '823',
    shouchang: '18',
    share: '7',
    抖音号: 'fixture',
    获赞: '0',
    关注: '0',
    粉丝: '0',
    share_url: 'https://example.test/work/fixture'
  }
}

const render = (work: Record<string, unknown>, mode: 'light' | 'dark') =>
  renderToStaticMarkup(<DouyinImageWork data={data(work)} ctx={{ scale: 1, theme: { mode } }} />)
const publicationText = (html: string) =>
  (html.match(/<div data-work-publication=""[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

describe('图文海报发布地国家级精度', () => {
  it.each(['light', 'dark'] as const)('%s主题如实展示仅国家/地区，不冒充IP属地或省市', (mode) => {
    const html = render({ region: 'CN', create_time: 1796104342, author: { ip_location: '广东' } }, mode)
    expect(publicationText(html)).toMatch(/^2026-12-01 [0-9:]+ 中国（仅国家\/地区）/)
    expect(html).not.toContain('IP属地：')
    expect(html).not.toContain('广东')
    expect(html).toContain('2026-12-01')
    expect(html).toContain('alt="图文封面"')
  })

  it('可靠省市与时间合并展示，不再显示作品IP', () => {
    const html = render({ region: 'CN', ip_attribution: '广东', city: '441900', create_time: 1796104342 }, 'light')
    expect(publicationText(html)).toMatch(/^2026-12-01 [0-9:]+ 广东省 东莞市/)
    expect(html).not.toContain('IP属地：')
    expect(html).not.toContain('仅国家/地区')
  })

  it.each(['light', 'dark'] as const)('%s主题Web-App四川510600实际显示德阳市', (mode) => {
    const html = render({ region: 'CN', ip_attribution: '四川', city: '510600', create_time: 1796104342 }, mode)
    expect(publicationText(html)).toMatch(/^2026-12-01 [0-9:]+ 四川省 德阳市/)
    expect(html).not.toContain('IP属地：')
    expect(html).not.toContain('仅国家/地区')
  })

  it('无作品地区时不显示发布地，时间仍显示', () => {
    const html = render({ create_time: 1796104342, author: { region: 'CN' } }, 'dark')
    expect(publicationText(html)).toMatch(/^2026-12-01 [0-9:]+$/)
    expect(html).not.toContain('data-publication-location-icon')
    expect(html).not.toContain('IP属地：')
    expect(html).toContain('2026-12-01')
  })
})
