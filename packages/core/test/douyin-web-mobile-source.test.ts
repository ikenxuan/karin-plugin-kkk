import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { AmagiFailure } from '@ikenxuan/amagi'
import type { Message } from 'node-karin'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  webWork: vi.fn(),
  guestWork: vi.fn(),
  appWork: vi.fn(),
  appWebCookieWork: vi.fn(),
  guestWebCookieWork: vi.fn(),
  slidesInfo: vi.fn(),
  render: vi.fn(),
  userProfile: vi.fn()
}))
// 仅替换 HTTP/身份初始化边界；fetchDouyinWork 与信封错误守卫保持真实实现。
vi.mock('@ikenxuan/amagi', () => ({
  default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} })
}))
vi.mock('@/platform/douyin/content/image', async () => {
  const { pickChromiumImageUrl } = await import('../ktr/utils/imageUrl')
  const { getWorkCoverUrl } = await import('../src/platform/douyin/content/workType')
  return {
    getDouyinImageStickerOverlays: () => [],
    getDouyinImageStickers: () => [],
    pickChromiumImageUrl,
    processDouyinImageUrl: async (url: string) => url,
    resolveDouyinWorkCoverUrl: async (type: Parameters<typeof getWorkCoverUrl>[0], data: Parameters<typeof getWorkCoverUrl>[1]) =>
      getWorkCoverUrl(type, data)
  }
})
vi.mock('@/module/utils/common/Common', () => ({ Count: (value: number) => String(value) }))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))
vi.mock('@/module/utils/config/Config', () => ({ Config: { amagi: {} } }))
vi.mock('@/module/utils/amagi/douyinShare', () => ({ getDouyinAppSignerBaseUrl: vi.fn(), prepareDouyinShareDataFile: vi.fn() }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }))

import { fetchDouyinWork } from '../src/platform/douyin/content/work'
import { configurePublicationDataDirectory, resolveDouyinWorkPublication } from '../src/platform/douyin/publication'
import { renderWorkImage } from '../src/platform/douyin/push/render'
import { refreshDouyinPushWork } from '../src/platform/douyin/push/work'
import { buildDouyinWorkDetail } from '../src/platform/douyin/types'

const directory = mkdtempSync(join(tmpdir(), 'kkk-web-mobile-publication-'))
beforeAll(() => {
  writeFileSync(
    join(directory, 'geonames-publish-countries.json'),
    JSON.stringify({ JP: { name_en: 'Japan', iso3: 'JPN', geoname_id: '1000001' } })
  )
  writeFileSync(join(directory, 'cn-publish-locations.json'), '{}')
  configurePublicationDataDirectory(directory)
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))

const id = '1000000000000000201'
const detail = {
  aweme_id: id,
  aweme_type: 68,
  create_time: 1767225600,
  region: 'CN',
  city: '510600',
  ip_attribution: '四川',
  author: { nickname: '离线作者' },
  statistics: { digg_count: 1 },
  images: [{ uri: 'offline-photo-1', clip_type: 2, url_list: ['https://fixture.invalid/one.jpg'] }]
}
const envelope = (aweme: unknown) => ({ success: true, data: { aweme_detail: aweme } })
const api = () =>
  ({
    web: {
      work: runtime.webWork,
      slidesInfo: runtime.slidesInfo,
      userProfile: runtime.userProfile,
      guest: { work: runtime.guestWork, webCookieWork: runtime.guestWebCookieWork }
    },
    app: { work: runtime.appWork, webCookieWork: runtime.appWebCookieWork }
  }) as unknown as Parameters<typeof fetchDouyinWork>[0]

beforeEach(() => {
  vi.resetAllMocks()
  runtime.render.mockResolvedValue([{ type: 'image', file: 'base64://b2ZmbGluZQ==' }])
})

describe('webMobileSource：同身份作品详情从起点移动网页请求', () => {
  it('账号只请求一次移动 Web，保留原始地区但不显示未经验证的发布地', async () => {
    runtime.webWork.mockResolvedValue(envelope(detail))
    const options: Parameters<typeof fetchDouyinWork>[2] & { webMobileSource: 'web-cookie' } = { webMobileSource: 'web-cookie' }
    const result = await fetchDouyinWork(api(), id, options)
    expect(runtime.webWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: id, request_mode: 'web-mobile', preserve_identity: true })
    expect(runtime.guestWork).not.toHaveBeenCalled()
    expect(runtime.appWork).not.toHaveBeenCalled()
    expect(runtime.appWebCookieWork).not.toHaveBeenCalled()
    expect(runtime.guestWebCookieWork).not.toHaveBeenCalled()
    expect(runtime.slidesInfo).not.toHaveBeenCalled()
    expect(result.data.aweme_detail).toMatchObject({
      ...detail,
      publication_source: 'web-mobile',
      publication: { raw: { region: 'CN', city: '510600', ip_attribution: '四川', create_time: 1767225600 }, publish_location: null }
    })
    expect(detail).not.toHaveProperty('publication_source')
  })
})

const sources = ['web-cookie', 'web-guest'] as const
const selectedWork = (source: (typeof sources)[number]) => (source === 'web-guest' ? runtime.guestWork : runtime.webWork)
const expectOnlyMobileWork = (source: (typeof sources)[number]) => {
  expect(selectedWork(source)).toHaveBeenCalledExactlyOnceWith({ aweme_id: id, request_mode: 'web-mobile', preserve_identity: true })
  expect(source === 'web-guest' ? runtime.webWork : runtime.guestWork).not.toHaveBeenCalled()
  expect(runtime.appWork).not.toHaveBeenCalled()
  expect(runtime.appWebCookieWork).not.toHaveBeenCalled()
  expect(runtime.guestWebCookieWork).not.toHaveBeenCalled()
  expect(runtime.slidesInfo).not.toHaveBeenCalled()
  expect(runtime.userProfile).not.toHaveBeenCalled()
}

describe('移动 Web 身份和失败边界', () => {
  it.each(sources)('%s成功详情不补同详情或换来源，即使旧回退开关全部打开', async (source) => {
    selectedWork(source).mockResolvedValue(envelope(detail))
    const result = await fetchDouyinWork(api(), id, {
      webMobileSource: source,
      webAppSource: source,
      webMediaSupplement: true,
      preferMobile: true,
      appFallback: true,
      webCookieFallback: true
    })
    expect(result.data.aweme_detail).toMatchObject({ ...detail, publication_source: 'web-mobile' })
    expectOnlyMobileWork(source)
  })

  it.each(sources.flatMap((source) => [200, 403, 429].map((status) => ({ source, status }))))(
    '$source HTTP$status原始失败信封直接抛，不能降级或另建身份',
    async ({ source, status }) => {
      const failure: AmagiFailure = {
        success: false,
        message: '离线失败占位',
        error: {
          kind: status === 200 ? 'parse' : 'risk',
          code: status === 200 ? 'EMPTY_RESPONSE' : 'RISK_CONTROL',
          message: '离线失败占位',
          retryable: false,
          http: { status }
        },
        meta: { requestId: 'offline-mobile', clientId: 'offline', platform: 'douyin', endpoint: 'douyin.work', durationMs: 1, attempts: 1 }
      }
      selectedWork(source).mockResolvedValue(failure)
      await expect(
        fetchDouyinWork(api(), id, { webMobileSource: source, preferMobile: true, appFallback: true, webCookieFallback: true })
      ).rejects.toMatchObject({ amagiCode: failure.error.code, httpStatus: status, envelope: failure })
      expectOnlyMobileWork(source)
    }
  )

  it.each(sources)('%s已抛错误保持同一实例，不尝试其他 API', async (source) => {
    const error = Object.assign(new Error('离线 HTTP 429'), { httpStatus: 429, kind: 'risk' })
    selectedWork(source).mockRejectedValue(error)
    await expect(fetchDouyinWork(api(), id, { webMobileSource: source, appFallback: true })).rejects.toBe(error)
    expectOnlyMobileWork(source)
  })

  it.each(sources.flatMap((source) => [null, {}, { aweme_id: '1000000000000000202' }].map((aweme) => ({ source, aweme }))))(
    '$source无效或不同作品成功信封拒绝，不以补取伪造成功',
    async ({ source, aweme }) => {
      selectedWork(source).mockResolvedValue(envelope(aweme))
      await expect(fetchDouyinWork(api(), id, { webMobileSource: source })).rejects.toThrow()
      expectOnlyMobileWork(source)
    }
  )
})

describe('移动 Web 详情字段和发布视图传递', () => {
  it.each(sources)('%s原图序、未知枚举、AI、作者统计和文章全部保留，缺媒体仍不冗余请求', async (source) => {
    const raw = {
      ...detail,
      aweme_type: 999,
      is_story: 1,
      is_aigc_media: true,
      risk_infos: { content: '作者声明' },
      article_info: { article_title: '离线文章', article_content: '{"markdown":"离线正文"}', fe_data: '{}' },
      images: [
        { uri: 'first', clip_type: 5, url_list: ['https://fixture.invalid/first.jpg'] },
        { uri: 'second', clip_type: 2, url_list: [] }
      ]
    }
    const before = structuredClone(raw)
    selectedWork(source).mockResolvedValue(envelope(raw))
    const result = await fetchDouyinWork(api(), id, { webMobileSource: source, webMediaSupplement: true })
    expect(result.data.aweme_detail).toMatchObject(raw)
    expect(result.data.aweme_detail.images?.map((image) => image.uri)).toEqual(['first', 'second'])
    expect(raw).toEqual(before)
    expectOnlyMobileWork(source)
  })

  it('marker在build与JSON传递后重算仍隐藏发布地，不抹掉原时间、IP及地区', () => {
    const raw = { ...detail, region: 'JP', city: '1850147', ip_attribution: 'IP属地：日本' }
    const legacy = resolveDouyinWorkPublication(raw)
    expect(legacy).toMatchObject({ detail_source: 'unknown', publish_location: '日本' })
    const mobile = buildDouyinWorkDetail({ ...raw, publication_source: 'web-mobile', publication: legacy })
    const transferred: unknown = JSON.parse(JSON.stringify(mobile))
    const result = resolveDouyinWorkPublication({ aweme_detail: transferred })
    expect(result).toMatchObject({
      detail_source: 'web-mobile',
      create_time: 1767225600,
      time_status: 'valid',
      ip_attribution: 'IP属地：日本',
      ip_location: '日本',
      publish_location: null,
      location: { publish_location: null },
      raw: { region: 'JP', city: '1850147', ip_attribution: 'IP属地：日本', create_time: 1767225600 }
    })
    expect(result.create_time_text).toMatch(/^\d{4}-\d{2}-\d{2} /)
    expect(mobile.city).toBe('1850147')
  })

  it('renderWorkImage重算真实view时不把原city显示成发布地，时间/IP保留', async () => {
    const raw = { ...detail, region: 'JP', city: '1850147', ip_attribution: 'IP属地：日本' }
    const legacy = resolveDouyinWorkPublication(raw)
    const work = buildDouyinWorkDetail({ ...raw, publication_source: 'web-mobile', publication: legacy })
    await renderWorkImage({
      e: {} as Message,
      Detail_Data: work,
      create_time: raw.create_time,
      shareLink: `https://www.douyin.com/note/${id}`
    })
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      'douyin/image-work',
      expect.objectContaining({
        publish_location: undefined,
        ip_location: '日本',
        create_time_text: expect.stringMatching(/^\d{4}-\d{2}-\d{2} /)
      })
    )
    expect(work).toMatchObject({ city: '1850147', region: 'JP', publication_source: 'web-mobile' })
  })

  it.each(sources)('%s推送同ID从起点选账号App或游客Web，保留订阅者和原条目', async (source) => {
    const subscriber = { user: { nickname: '订阅者', ip_location: '美国' } }
    const author = { user: { nickname: '作品作者资料' } }
    const item = {
      pushType: 'favorite',
      Detail_Data: { ...detail, city: undefined, user_info: subscriber, author_user_info: author },
      targets: []
    } as unknown as Parameters<typeof refreshDouyinPushWork>[1]
    const selected = source === 'web-cookie' ? runtime.appWebCookieWork : runtime.guestWebCookieWork
    selected.mockResolvedValue(envelope(detail))
    const result = await refreshDouyinPushWork(api(), item, id, source)
    const expectedSource = 'web-app'
    expect(result.Detail_Data).toMatchObject({
      ...detail,
      user_info: subscriber,
      author_user_info: author,
      publication_source: expectedSource,
      publication: { detail_source: expectedSource }
    })
    expect(item.Detail_Data.city).toBeUndefined()
    if (source === 'web-cookie') {
      expect(runtime.appWebCookieWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: id, detail_source: 'app', detail_profile: 'default' })
      expect(runtime.webWork).not.toHaveBeenCalled()
      expect(runtime.guestWork).not.toHaveBeenCalled()
      expect(runtime.appWork).not.toHaveBeenCalled()
      expect(runtime.guestWebCookieWork).not.toHaveBeenCalled()
    } else {
      expect(runtime.guestWebCookieWork).toHaveBeenCalledExactlyOnceWith({
        aweme_id: id,
        detail_source: 'app',
        detail_profile: 'default',
        fallback_to_web: true
      })
      expect(runtime.guestWork).not.toHaveBeenCalled()
      expect(runtime.webWork).not.toHaveBeenCalled()
      expect(runtime.appWebCookieWork).not.toHaveBeenCalled()
      expect(runtime.appWork).not.toHaveBeenCalled()
      expect(runtime.slidesInfo).not.toHaveBeenCalled()
      expect(runtime.userProfile).not.toHaveBeenCalled()
    }
  })
})
