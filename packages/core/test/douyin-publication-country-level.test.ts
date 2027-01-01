import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ render: vi.fn(), userProfile: vi.fn() }))
vi.mock('@/module/utils/amagi/client', () => ({ douyinWebApi: { userProfile: runtime.userProfile } }))
vi.mock('@/module/utils/common/Common', () => ({ Count: (value: unknown) => String(value ?? 0) }))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))
vi.mock('@/platform/douyin/content/image', () => ({
  pickChromiumImageUrl: (...urls: unknown[]) => urls.flat().find((url) => typeof url === 'string') ?? '',
  processDouyinImageUrl: async (url: string) => url,
  resolveDouyinWorkCoverUrl: async () => 'https://example.test/cover.png'
}))
vi.mock('@/platform/douyin/content/videoQuality', () => ({ formatDouyinQualityLabel: () => '1080P' }))

import { fetchDouyinWork } from '../src/platform/douyin/content/work'
import { configurePublicationDataDirectory, resolveDouyinWorkPublication } from '../src/platform/douyin/publication'
import { renderFavoriteImage, renderRecommendImage, renderWorkImage } from '../src/platform/douyin/push/render'

const directory = mkdtempSync(join(tmpdir(), 'kkk-country-level-'))
beforeAll(() => {
  writeFileSync(
    join(directory, 'geonames-publish-countries.json'),
    JSON.stringify({ CN: { name_en: 'China', iso3: 'CHN', geoname_id: '1814991' } })
  )
  writeFileSync(
    join(directory, 'cn-publish-locations.json'),
    JSON.stringify({ '441900': { province: '广东省', city: '东莞市' }, '510600': { province: '四川省', city: '德阳市' } })
  )
  configurePublicationDataDirectory(directory)
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))
beforeEach(() => {
  vi.clearAllMocks()
  runtime.render.mockResolvedValue([])
})

// 地区与时间来自该作品成功 API 的安全投影；媒体地址和外部用户资料是离线边界 fixture。
const work = () => ({
  aweme_id: '1000000000000000101',
  aweme_type: 0,
  create_time: 1796104342,
  region: 'CN',
  desc: '#高压锅炖猪蹄',
  images: [{ url_list: ['https://example.test/image.jpg'] }],
  video: { play_addr: { url_list: ['https://example.test/never-download.mp4'] } },
  author: { nickname: '测试作者', unique_id: 'fixture', ip_location: '美国' },
  user_info: { user: { nickname: '测试作者', ip_location: '日本' } },
  comments: [{ ip_label: '广东' }],
  poi_info: { address: '广东省东莞市' },
  statistics: { digg_count: 297, comment_count: 823, collect_count: 18, share_count: 7 }
})

const render = async (detail: Record<string, unknown>) => {
  await renderWorkImage({
    e: {} as Parameters<typeof renderWorkImage>[0]['e'],
    Detail_Data: detail as unknown as Parameters<typeof renderWorkImage>[0]['Detail_Data'],
    create_time: 1796104342,
    shareLink: 'https://example.test/work/fixture'
  })
}

describe('作品只有 region 的发布地展示粒度', () => {
  it('Web-App 视频已有媒体但缺少发布地时，不请求普通 Web 补城市', async () => {
    const primary = { ...work(), images: null, region: '', city: '0', ip_attribution: '' }
    const webCookieWork = vi.fn().mockResolvedValue({ success: true, data: { aweme_detail: primary } })
    const webWork = vi.fn()
    const api = { web: { work: webWork }, app: { webCookieWork } } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, primary.aweme_id, { webAppSource: 'web-cookie' })
    expect(webCookieWork).toHaveBeenCalledOnce()
    expect(webWork).not.toHaveBeenCalled()
    expect(result.data.aweme_detail.publication?.publish_location).toBeFalsy()
    await render(result.data.aweme_detail)
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/video-work',
      expect.objectContaining({ publish_location: undefined })
    )
  })

  it('移动 Web 空地区字段不覆盖同作品普通 Web 的发布地，普通视频海报显示城市', async () => {
    const primary = {
      ...work(),
      desc: '实况拍摄的普通视频',
      images: null,
      region: '',
      city: '0',
      ip_attribution: '',
      video: { duration: 2000, play_addr: { url_list: ['https://example.test/app.mp4'] } }
    }
    const extra = {
      ...work(),
      images: null,
      region: 'CN',
      city: '441900',
      ip_attribution: 'IP属地：广东',
      video: { duration: 2000, bit_rate: [{ play_addr: { url_list: ['https://example.test/web.mp4'] } }] }
    }
    const webWork = vi
      .fn()
      .mockResolvedValueOnce({ success: true, data: { aweme_detail: primary } })
      .mockResolvedValueOnce({ success: true, data: { aweme_detail: extra } })
    const api = { web: { work: webWork } } as unknown as Parameters<typeof fetchDouyinWork>[0]

    const result = await fetchDouyinWork(api, primary.aweme_id, { preferMobile: true })
    expect(webWork).toHaveBeenNthCalledWith(1, { aweme_id: primary.aweme_id, request_mode: 'web-mobile' })
    expect(webWork).toHaveBeenNthCalledWith(2, { aweme_id: primary.aweme_id })
    expect(result.data.aweme_detail).toMatchObject({ region: 'CN', city: '441900', ip_attribution: 'IP属地：广东' })
    expect(result.data.aweme_detail.publication).toMatchObject({
      publish_location: '广东省 · 东莞市',
      ip_location: '广东',
      location: { location_level: 'city' }
    })
    await render(result.data.aweme_detail)
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/video-work',
      expect.objectContaining({
        title: expect.objectContaining({ nodes: [{ type: 'text', text: '实况拍摄的普通视频' }] }),
        ip_location: '广东',
        publish_location: '广东省 · 东莞市'
      })
    )
    expect(primary.region).toBe('')
    expect(extra.city).toBe('441900')
  })

  it('真实作品国家字段和秒数保持原样，不伪造省市或作品 IP', async () => {
    const detail = Object.freeze(work())
    const fetch = vi.fn().mockResolvedValue({ success: true, data: { aweme_detail: detail } })
    const api = { web: { work: fetch }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, detail.aweme_id)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result.data.aweme_detail).toMatchObject({ region: 'CN', create_time: 1796104342 })
    expect(result.data.aweme_detail.publication).toMatchObject({
      publish_location: '中国',
      ip_location: null,
      location: { location_level: 'country', country_source: 'work-region', downgrade_reason: 'city-missing' }
    })
    expect(detail).not.toHaveProperty('publication')
  })

  it('图文海报注明仅国家/地区，不把作者、评论或 POI 填成作品省市', async () => {
    await render(work())
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/image-work',
      expect.objectContaining({
        publish_location: '中国（仅国家/地区）',
        ip_location: undefined,
        create_time_text: expect.stringMatching(/^2026-12-01 /)
      })
    )
    expect(runtime.userProfile).not.toHaveBeenCalled()
  })

  it.each(['video', 'article'] as const)('%s海报也明示国家级精度', async (kind) => {
    const detail = {
      ...work(),
      images: undefined,
      ...(kind === 'article'
        ? {
            article_info: {
              article_title: '标题',
              article_content: JSON.stringify({ markdown: '正文' }),
              fe_data: JSON.stringify({ image_list: [], read_time: 0 })
            }
          }
        : { video: { play_addr: { url_list: ['https://example.test/never-download.mp4'] } } })
    }
    await render(detail)
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      `douyin/${kind}-work`,
      expect.objectContaining({ publish_location: '中国（仅国家/地区）', ip_location: undefined })
    )
  })

  it.each([
    ['favorite', renderFavoriteImage],
    ['recommend', renderRecommendImage]
  ] as const)('%s列表不拿订阅者或作者地区回填省市', async (kind, renderList) => {
    await renderList({
      e: {} as Parameters<typeof renderList>[0]['e'],
      Detail_Data: work() as unknown as Parameters<typeof renderList>[0]['Detail_Data'],
      create_time: 1796104342,
      shareLink: 'https://example.test/work/fixture',
      remark: '测试订阅者'
    })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      `douyin/${kind}-list`,
      expect.objectContaining({ publish_location: '中国（仅国家/地区）', ip_location: undefined })
    )
  })

  it('有可靠省市时保留原显示，不添加国家级说明', async () => {
    await render({ ...work(), ip_attribution: '广东', city: '441900' })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/image-work',
      expect.objectContaining({ publish_location: '广东省 · 东莞市', ip_location: '广东' })
    )
    expect(resolveDouyinWorkPublication({ region: 'CN', ip_attribution: '广东' }).publish_location).toBe('广东省')
  })

  it('Web-App成功接口的四川510600显示德阳市，不再只有CN国家级', async () => {
    await render({ ...work(), aweme_type: 68, region: 'CN', ip_attribution: '四川', city: '510600' })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/image-work',
      expect.objectContaining({
        publish_location: '四川省 · 德阳市',
        ip_location: '四川',
        create_time_text: expect.stringMatching(/^2026-12-01 /)
      })
    )
  })

  it('无作品地区时不显示发布地，发布时间仍独立有效', async () => {
    await render({ ...work(), region: undefined })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/image-work',
      expect.objectContaining({ publish_location: undefined, ip_location: undefined, create_time_text: expect.stringMatching(/^2026/) })
    )
  })
})
