import { beforeEach, describe, expect, it, vi } from 'vitest'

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
import { renderWorkImage, renderFavoriteImage, renderRecommendImage } from '../src/platform/douyin/push/render'
import { usePublicationFixture } from './douyin-publication-fixture'

usePublicationFixture()

const work = () => ({
  aweme_id: '1000000000000000009',
  aweme_type: 0,
  create_time: 1700000000,
  desc: '作品',
  ip_attribution: ' 广东 ',
  city: '441900',
  region: 'CN',
  author: {
    nickname: '作者',
    unique_id: 'public-name',
    ip_location: '美国',
    avatar_thumb: { url_list: ['https://example.test/avatar.png'] }
  },
  user_info: { user: { nickname: '作者', ip_location: '美国' }, data: { user: { ip_location: '日本' } } },
  statistics: { digg_count: 1, comment_count: 1, collect_count: 1, share_count: 1 },
  video: { play_addr: { url_list: ['https://example.test/never-download.mp4'] }, bit_rate: [] },
  music: undefined
})
const success = (data: unknown) => ({ success: true, message: '获取成功', data, meta: { platform: 'douyin', attempts: 1 } })
beforeEach(() => {
  vi.clearAllMocks()
  runtime.render.mockResolvedValue([])
})

describe('真实作品解析／推送消费插件地区转换', () => {
  it('最终同ID作品详情添加publication，原始字段原样保留，不增加网络调用', async () => {
    const detail = Object.freeze(work())
    const fetch = vi.fn().mockResolvedValue(success({ aweme_detail: detail }))
    const api = { web: { work: fetch }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, detail.aweme_id)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result.data.aweme_detail).toMatchObject({ create_time: 1700000000, ip_attribution: ' 广东 ', city: '441900', region: 'CN' })
    expect(result.data.aweme_detail.publication).toMatchObject({
      ip_location: '广东',
      publish_location: '广东省 · 东莞市',
      time_status: 'valid'
    })
    expect(result.data.aweme_detail.ip_location).toBeUndefined()
    expect(detail).not.toHaveProperty('publication')
  })
  it('移动桌面最终合并后再转换，补充 city 不覆盖主响应的国家和作品 IP', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(success({ aweme_detail: { ...work(), city: undefined } }))
      .mockResolvedValueOnce(success({ aweme_detail: { ...work(), ip_attribution: '泰国', city: '1606588', region: 'TH' } }))
    const api = { web: { work: fetch }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, '1000000000000000009', { preferMobile: true })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(result.data.aweme_detail.publication?.raw).toEqual({
      ip_attribution: ' 广东 ',
      region: 'CN',
      city: '1606588',
      create_time: 1700000000
    })
    expect(result.data.aweme_detail.publication?.publish_location).toBe('广东省')
    expect(result.data.aweme_detail.publication?.location).toMatchObject({
      country_code: 'CN',
      location_level: 'province',
      downgrade_reason: 'unknown-city-code'
    })
  })
  it('普通作品卡片使用独立IP、发布地、有效秒时间，不混user_info', async () => {
    const detail = work() as unknown as Parameters<typeof renderWorkImage>[0]['Detail_Data']
    await renderWorkImage({
      e: {} as Parameters<typeof renderWorkImage>[0]['e'],
      Detail_Data: detail,
      create_time: 1700000000,
      shareLink: 'https://example.test/video/fixture'
    })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/video-work',
      expect.objectContaining({
        ip_location: '广东',
        publish_location: '广东省 · 东莞市',
        create_time: 1700000000,
        create_time_text: expect.stringMatching(/^\d{4}-\d{2}/)
      })
    )
    expect(runtime.userProfile).not.toHaveBeenCalled()
  })
  it.each([
    ['favorite', renderFavoriteImage, 'douyin/favorite-list'],
    ['recommend', renderRecommendImage, 'douyin/recommend-list']
  ] as const)('%s列表消费的是作品地区不是订阅者地区', async (_name, render, template) => {
    const detail = work() as unknown as Parameters<typeof render>[0]['Detail_Data']
    await render({
      e: {} as Parameters<typeof render>[0]['e'],
      Detail_Data: detail,
      create_time: 1700000000,
      shareLink: 'https://example.test/video/fixture',
      remark: '订阅者'
    })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      template,
      expect.objectContaining({
        ip_location: '广东',
        publish_location: '广东省 · 东莞市',
        create_time: expect.stringMatching(/^\d{4}-\d{2}/)
      })
    )
  })
  it('只有作者地区不显示作品IP或发布地，非法秒不交给date-fns抛错', async () => {
    const detail = {
      ...work(),
      create_time: 1700000000000,
      ip_attribution: undefined,
      city: undefined,
      region: undefined
    } as unknown as Parameters<typeof renderWorkImage>[0]['Detail_Data']
    await renderWorkImage({
      e: {} as Parameters<typeof renderWorkImage>[0]['e'],
      Detail_Data: detail,
      create_time: 1700000000000,
      shareLink: 'https://example.test/video/fixture'
    })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.anything(),
      'douyin/video-work',
      expect.objectContaining({ ip_location: undefined, publish_location: undefined, create_time_text: '发布时间未知' })
    )
  })
})
