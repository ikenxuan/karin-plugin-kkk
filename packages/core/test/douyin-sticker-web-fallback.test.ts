import type { AmagiFailure } from '@ikenxuan/amagi'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// work/buildDouyinWorkDetail/publication/image 运行生产代码；仅隔离 SDK 与宿主，无 HTTP、媒体或凭据读取。
const runtime = vi.hoisted(() => ({
  accountApp: vi.fn(),
  guestApp: vi.fn(),
  accountWeb: vi.fn(),
  guestWeb: vi.fn(),
  native: vi.fn(),
  slides: vi.fn()
}))
vi.mock('@ikenxuan/amagi', () => ({ default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} }) }))
vi.mock('@/module/utils/config/Config', () => ({ Config: { amagi: { cookies: {}, timeout: 1000 }, laboratory: { douyinApp: {} } } }))
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => {
    throw new Error('OFFLINE_SIGNER_FORBIDDEN')
  },
  prepareDouyinShareDataFile: () => {
    throw new Error('OFFLINE_SESSION_FORBIDDEN')
  }
}))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@/module/utils/common/Common', () => ({ Common: {} }))
vi.mock('@/module/utils/Network', () => ({ Networks: class {} }))

import { AmagiError } from '@/module/utils/amagi/client'
import { getDouyinImageStickerOverlays } from '@/platform/douyin/content/image'
import { fetchDouyinWork } from '@/platform/douyin/content/work'

const ID = '1000000000000000403'
const sticker = (text = '真实贴字') => ({
  type: 19,
  tag_interaction: { title: text },
  track_info: JSON.stringify([{ x: 0.2, y: 0.3, w: 0.4, h: 0.1 }])
})
const detail = (extra: Record<string, unknown> = {}) => ({
  aweme_id: ID,
  aweme_type: 68,
  desc: 'App 主源',
  create_time: 1700000000,
  region: 'CN',
  city: '510600',
  ip_attribution: '四川',
  author: { nickname: 'App作者' },
  statistics: { digg_count: 9 },
  images: [{ uri: 'app', url_list: ['https://fixture.invalid/app.jpg'] }],
  ...extra
})
const envelope = (data: unknown, source?: 'web' | 'web-app') => ({
  success: true as const,
  message: 'offline',
  data,
  meta: {
    requestId: 'offline',
    clientId: 'offline',
    platform: 'douyin',
    endpoint: 'offline',
    durationMs: 1,
    attempts: 1,
    ...(source ? { douyinGuest: { source, requestedSource: 'web-app' } } : {})
  }
})
const failure = (
  code: AmagiFailure['error']['code'],
  kind: AmagiFailure['error']['kind'] = 'parse',
  status: number | null = 200,
  challenge?: AmagiFailure['error']['challenge']
): AmagiFailure => ({
  success: false,
  message: 'offline failure',
  error: {
    code,
    kind,
    message: 'offline failure',
    retryable: false,
    ...(status === null ? {} : { http: { status } }),
    ...(challenge === undefined ? {} : { challenge })
  },
  meta: { requestId: 'offline', clientId: 'offline', platform: 'douyin', endpoint: 'offline', durationMs: 1, attempts: 1 }
})
const api = () =>
  ({
    web: { work: runtime.accountWeb, slidesInfo: runtime.slides, guest: { webCookieWork: runtime.guestApp, work: runtime.guestWeb } },
    app: { webCookieWork: runtime.accountApp, work: runtime.native }
  }) as unknown as Parameters<typeof fetchDouyinWork>[0]
const options = (source: 'web-cookie' | 'web-guest') => ({
  webAppSource: source,
  webAppDetailProfile: 'default' as const,
  guestWebFallback: true,
  webMediaSupplement: true,
  stickerWebFallback: true
})
const noWeb = () => {
  for (const fn of [runtime.accountWeb, runtime.guestWeb, runtime.native, runtime.slides]) expect(fn).not.toHaveBeenCalled()
}
beforeEach(() => {
  vi.resetAllMocks()
  runtime.accountApp.mockResolvedValue(envelope({ aweme_detail: detail() }))
  runtime.guestApp.mockResolvedValue(envelope({ aweme_detail: detail() }, 'web-app'))
})

describe('App 有图片但全无可绘贴字，显式同身份普通 Web 一次为主数据', () => {
  it.each(['web-cookie', 'web-guest'] as const)('%s 无贴字成功降级，不合并地区或媒体，不再 supplement', async (source) => {
    const web = source === 'web-cookie' ? runtime.accountWeb : runtime.guestWeb
    const otherWeb = source === 'web-cookie' ? runtime.guestWeb : runtime.accountWeb
    const desktop = detail({
      desc: '普通 Web',
      region: 'US',
      city: undefined,
      ip_attribution: undefined,
      is_aigc_media: true,
      author: { nickname: 'Web作者' },
      images: [{ uri: 'web', url_list: ['https://fixture.invalid/web.jpg'] }]
    })
    const returned = envelope({ aweme_detail: desktop }, source === 'web-guest' ? 'web' : undefined)
    web.mockResolvedValue(returned)
    const result = await fetchDouyinWork(api(), ID, options(source))
    expect(web).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, preserve_identity: true })
    expect(otherWeb).not.toHaveBeenCalled()
    expect(result.meta).toEqual(returned.meta)
    expect(result.data.aweme_detail).toMatchObject({
      aweme_id: ID,
      desc: '普通 Web',
      region: 'US',
      city: undefined,
      ip_attribution: undefined,
      author: { nickname: 'Web作者' },
      is_aigc_media: true,
      publication_source: 'web',
      images: desktop.images,
      publication: { detail_source: 'web', publish_location: null }
    })
    expect(result.data.aweme_detail.interaction_stickers).toBeUndefined()
    expect(desktop).not.toHaveProperty('publication_source')
    expect(runtime.native).not.toHaveBeenCalled()
    expect(runtime.slides).not.toHaveBeenCalled()
    const app = source === 'web-cookie' ? runtime.accountApp : runtime.guestApp
    expect(app).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      ...(source === 'web-guest' ? { fallback_to_web: true } : {})
    })
  })
  it.each(['web-cookie', 'web-guest'] as const)('%s 六图仅第一二图有贴字，不因四张空贴字降级', async (source) => {
    const images = Array.from({ length: 6 }, (_, index) => ({
      uri: String(index),
      url_list: [`https://fixture.invalid/${index}.jpg`],
      ...(index === 1 ? { interaction_stickers: [sticker('第二图')] } : {})
    }))
    const top = [{ ...sticker('第一图'), image_index: 0 }]
    expect(images.map((image, index) => getDouyinImageStickerOverlays(top, image.interaction_stickers, index).length)).toEqual([
      1, 1, 0, 0, 0, 0
    ])
    const app = source === 'web-cookie' ? runtime.accountApp : runtime.guestApp
    app.mockResolvedValue(
      envelope({ aweme_detail: detail({ images, interaction_stickers: top }) }, source === 'web-guest' ? 'web-app' : undefined)
    )
    const result = await fetchDouyinWork(api(), ID, options(source))
    expect(result.data.aweme_detail).toMatchObject({ publication_source: 'web-app', images, interaction_stickers: top })
    noWeb()
  })
  it('有非法贴字但无文本/有效坐标，也算缺可绘贴字', async () => {
    runtime.accountApp.mockResolvedValue(
      envelope({
        aweme_detail: detail({
          interaction_stickers: [
            { ...sticker(''), image_index: 0 },
            { ...sticker(), image_index: 0, track_info: '{}' }
          ]
        })
      })
    )
    runtime.accountWeb.mockResolvedValue(envelope({ aweme_detail: detail({ desc: '普通图文' }) }))
    expect((await fetchDouyinWork(api(), ID, options('web-cookie'))).data.aweme_detail.publication_source).toBe('web')
    expect(runtime.accountWeb).toHaveBeenCalledOnce()
  })
  it.each(['web-cookie', 'web-guest'] as const)('%s 未 flag 时 App 有图无贴字保持旧源', async (source) => {
    expect((await fetchDouyinWork(api(), ID, { ...options(source), stickerWebFallback: false })).data.aweme_detail.publication_source).toBe(
      'web-app'
    )
    noWeb()
  })
  it('视频无图片不按缺贴字触发普通 Web', async () => {
    runtime.accountApp.mockResolvedValue(
      envelope({
        aweme_detail: detail({ aweme_type: 0, images: null, video: { play_addr: { url_list: ['https://fixture.invalid/v.mp4'] } } })
      })
    )
    expect((await fetchDouyinWork(api(), ID, options('web-cookie'))).data.aweme_detail.publication_source).toBe('web-app')
    noWeb()
  })
})

describe('限时日常和 SDK 已 Web 的优先级', () => {
  it.each(['is_story', 'is_25_story'] as const)('%s=1 且两个补充 flag 全开，缺贴字缺媒体仍不 Web', async (flag) => {
    runtime.accountApp.mockResolvedValue(envelope({ aweme_detail: detail({ [flag]: 1, images: [{ url_list: [] }] }) }))
    expect((await fetchDouyinWork(api(), ID, options('web-cookie'))).data.aweme_detail.publication_source).toBe('web-app')
    noWeb()
  })
  it('story38 即使两个 flag 全开也不 Web', async () => {
    runtime.accountApp.mockResolvedValue(envelope({ aweme_detail: detail({ images: [{ url_list: [] }] }) }))
    expect(
      (await fetchDouyinWork(api(), ID, { ...options('web-cookie'), webAppDetailProfile: 'story38' })).data.aweme_detail.publication_source
    ).toBe('web-app')
    noWeb()
  })
  it('SDK 已返回 source:web，两个 flag 全开也不再请求', async () => {
    const returned = envelope({ aweme_detail: detail({ images: [{ url_list: [] }] }) }, 'web')
    runtime.guestApp.mockResolvedValue(returned)
    const result = await fetchDouyinWork(api(), ID, options('web-guest'))
    expect(result.data.aweme_detail.publication_source).toBe('web')
    expect(result.meta).toEqual(returned.meta)
    noWeb()
  })
})

describe('一次普通 Web 失败必须传播，不能错 ID 合并或 ghost success', () => {
  it.each(['web-cookie', 'web-guest'] as const)('%s App 主源错 ID 不开始降级', async (source) => {
    const app = source === 'web-cookie' ? runtime.accountApp : runtime.guestApp
    app.mockResolvedValue(envelope({ aweme_detail: detail({ aweme_id: '1' }) }))
    await expect(fetchDouyinWork(api(), ID, options(source))).rejects.toThrow()
    noWeb()
  })
  it.each(['web-cookie', 'web-guest'] as const)('%s 普通 Web 错 ID 不合并 App 或再补', async (source) => {
    const web = source === 'web-cookie' ? runtime.accountWeb : runtime.guestWeb
    web.mockResolvedValue(envelope({ aweme_detail: detail({ aweme_id: '1' }) }))
    await expect(fetchDouyinWork(api(), ID, options(source))).rejects.toThrow()
    expect(web).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, preserve_identity: true })
    expect(source === 'web-cookie' ? runtime.guestWeb : runtime.accountWeb).not.toHaveBeenCalled()
    expect(runtime.native).not.toHaveBeenCalled()
    expect(runtime.slides).not.toHaveBeenCalled()
  })
  it.each(['web-cookie', 'web-guest'] as const)('%s 普通 Web CAPTCHA 原错误信封传播、不重试', async (source) => {
    const web = source === 'web-cookie' ? runtime.accountWeb : runtime.guestWeb
    const returned = failure('CAPTCHA_REQUIRED', 'risk')
    web.mockResolvedValue(returned)
    await expect(fetchDouyinWork(api(), ID, options(source))).rejects.toMatchObject({ amagiCode: 'CAPTCHA_REQUIRED', envelope: returned })
    expect(web).toHaveBeenCalledOnce()
    expect(source === 'web-cookie' ? runtime.guestWeb : runtime.accountWeb).not.toHaveBeenCalled()
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it('普通 Web 已抛异常保留同一个对象，不吞成 App 成功', async () => {
    const error = new AmagiError(failure('PRIVATE', 'forbidden'))
    runtime.accountWeb.mockRejectedValue(error)
    await expect(fetchDouyinWork(api(), ID, options('web-cookie'))).rejects.toBe(error)
    expect(runtime.accountWeb).toHaveBeenCalledOnce()
    expect(runtime.guestWeb).not.toHaveBeenCalled()
  })
})

const denied = [
  ['CAPTCHA_REQUIRED', 'risk', 200],
  ['RISK_CONTROL', 'risk', 403],
  ['RATE_LIMITED', 'risk', 429],
  ['LOGIN_REQUIRED', 'auth', 200],
  ['EMPTY_RESPONSE', 'auth', 200],
  ['PRIVATE', 'forbidden', 200],
  ['NOT_FOUND', 'not_found', 200],
  ['CONTENT_FILTERED', 'forbidden', 200],
  ['SOURCE_RESTRICTED', 'forbidden', 200]
] as const

describe('账号 EMPTY_RESPONSE HTTP200 无 challenge 才 opt-in，游客最终失败不复活', () => {
  it('仅解析类 EMPTY_RESPONSE 在显式开启时允许一次普通 Web 请求', async () => {
    const returned = failure('EMPTY_RESPONSE', 'parse')
    runtime.accountApp.mockResolvedValue(returned)
    runtime.accountWeb.mockResolvedValue(envelope({ aweme_detail: detail({ city: undefined, desc: '账号普通Web' }) }))
    const result = await fetchDouyinWork(api(), ID, options('web-cookie'))
    expect(result.data.aweme_detail).toMatchObject({ desc: '账号普通Web', publication_source: 'web', city: undefined })
    expect(runtime.accountWeb).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, preserve_identity: true })
    expect(runtime.guestApp).not.toHaveBeenCalled()
    expect(runtime.guestWeb).not.toHaveBeenCalled()
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it('账号 EMPTY_RESPONSE 未 flag 保持旧失败', async () => {
    const returned = failure('EMPTY_RESPONSE')
    runtime.accountApp.mockResolvedValue(returned)
    await expect(fetchDouyinWork(api(), ID, { ...options('web-cookie'), stickerWebFallback: false })).rejects.toMatchObject({
      envelope: returned
    })
    noWeb()
  })
  it('账号 EMPTY_RESPONSE story38 不回退', async () => {
    runtime.accountApp.mockResolvedValue(failure('EMPTY_RESPONSE'))
    await expect(fetchDouyinWork(api(), ID, { ...options('web-cookie'), webAppDetailProfile: 'story38' })).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE'
    })
    noWeb()
  })
  it.each([
    failure('EMPTY_RESPONSE', 'risk'),
    failure('EMPTY_RESPONSE', 'parse', 403),
    failure('EMPTY_RESPONSE', 'parse', 429),
    failure('EMPTY_RESPONSE', 'parse', 201),
    failure('EMPTY_RESPONSE', 'parse', null),
    failure('EMPTY_RESPONSE', 'parse', 200, { url: 'https://fixture.invalid/challenge', type: 'captcha' })
  ])('账号 EMPTY_RESPONSE 风控/非200/未知状态/挑战 %j 不回退', async (returned) => {
    runtime.accountApp.mockResolvedValue(returned)
    await expect(fetchDouyinWork(api(), ID, options('web-cookie'))).rejects.toMatchObject({ envelope: returned })
    noWeb()
  })
  it.each(denied)('账号 %s/%s/%s 不回退', async (code, kind, status) => {
    const returned = failure(code, kind, status)
    runtime.accountApp.mockResolvedValue(returned)
    runtime.accountWeb.mockResolvedValue(envelope({ aweme_detail: detail() }))
    await expect(fetchDouyinWork(api(), ID, options('web-cookie'))).rejects.toMatchObject({ envelope: returned })
    noWeb()
  })
  it.each([...denied, ['EMPTY_RESPONSE', 'parse', 200] as const])('游客最终 %s/%s/%s 不做 plugin 二次回退', async (code, kind, status) => {
    const returned = failure(code, kind, status)
    runtime.guestApp.mockResolvedValue(returned)
    await expect(fetchDouyinWork(api(), ID, options('web-guest'))).rejects.toMatchObject({ envelope: returned })
    expect(runtime.guestApp).toHaveBeenCalledOnce()
    expect(runtime.accountApp).not.toHaveBeenCalled()
    noWeb()
  })
  it('普通未知 EMPTY 异常不借字段猜成允许的 SDK 信封', async () => {
    const error = Object.assign(new Error('offline'), { amagiCode: 'EMPTY_RESPONSE', kind: 'parse', httpStatus: 200 })
    runtime.accountApp.mockRejectedValue(error)
    await expect(fetchDouyinWork(api(), ID, options('web-cookie'))).rejects.toBe(error)
    noWeb()
  })
})
