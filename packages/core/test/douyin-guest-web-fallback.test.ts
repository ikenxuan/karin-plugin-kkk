import { beforeEach, describe, expect, it, vi } from 'vitest'

// 只隔离 SDK 构造和宿主；work/commentApi/comments/publication/push 与 AmagiError 均执行生产源码。
const runtime = vi.hoisted(() => ({
  guestWork: vi.fn(),
  guestWeb: vi.fn(),
  accountWork: vi.fn(),
  accountWeb: vi.fn(),
  native: vi.fn(),
  slides: vi.fn(),
  guestComments: vi.fn(),
  guestReplies: vi.fn(),
  accountComments: vi.fn(),
  accountReplies: vi.fn()
}))
vi.mock('@ikenxuan/amagi', () => ({
  default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} })
}))
vi.mock('@/module/utils/config/Config', () => ({
  Config: { amagi: { cookies: {}, timeout: 1000 }, laboratory: { douyinApp: {} }, douyin: { subCommentLimit: 2 } }
}))
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => {
    throw new Error('OFFLINE_SIGNER_FORBIDDEN')
  },
  prepareDouyinShareDataFile: () => {
    throw new Error('OFFLINE_SESSION_FORBIDDEN')
  }
}))
vi.mock('@/module/utils/amagi/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/module/utils/amagi/client')>()),
  douyinWebApi: { commentReplies: runtime.accountReplies, guest: { commentReplies: runtime.guestReplies } },
  douyinAppApi: { commentReplies: runtime.native }
}))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@/module/utils/common/Common', () => ({ Common: {} }))
vi.mock('@/module/utils/common/Base', () => ({ downloadFile: vi.fn() }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processImageUrl: vi.fn() }))
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getHeaders = async () => ({ 'content-type': 'image/jpeg' })
  }
}))

import { AmagiError } from '@/module/utils/amagi/client'
import { fetchDouyinComments, fetchDouyinCommentReplies } from '@/platform/douyin/content/commentApi'
import { douyinComments } from '@/platform/douyin/content/comments'
import { getDouyinGuestResponseSource } from '@/platform/douyin/content/webApp'
import { fetchDouyinWork } from '@/platform/douyin/content/work'
import { refreshDouyinPushWork } from '@/platform/douyin/push/work'

const ID = '1000000000000000401'
const CID = '2000000000000000401'
const guestMeta = (source: 'web' | 'web-app', fallback = source === 'web') => ({
  source,
  requestedSource: 'web-app',
  ...(fallback ? { fallback: { from: 'web-app', to: 'web', reason: 'EMPTY_RESPONSE' } } : {})
})
const envelope = (data: unknown, source: 'web' | 'web-app' = 'web-app') => ({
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
    douyinGuest: guestMeta(source)
  }
})
const detail = (extra: Record<string, unknown> = {}) => ({
  aweme_id: ID,
  aweme_type: 68,
  desc: '离线九图',
  create_time: 1700000000,
  region: 'CN',
  city: '510600',
  ip_attribution: '四川',
  author: { nickname: '作品作者', ip_location: '美国' },
  statistics: { digg_count: 1 },
  images: [{ uri: 'photo', url_list: ['https://fixture.invalid/photo.jpg'] }],
  ...extra
})
const api = () =>
  ({
    web: {
      work: runtime.accountWeb,
      slidesInfo: runtime.slides,
      comments: runtime.accountComments,
      commentReplies: runtime.accountReplies,
      guest: {
        webCookieWork: runtime.guestWork,
        work: runtime.guestWeb,
        comments: runtime.guestComments,
        commentReplies: runtime.guestReplies
      }
    },
    app: { webCookieWork: runtime.accountWork, work: runtime.native, comments: runtime.native, commentReplies: runtime.native }
  }) as unknown as Parameters<typeof fetchDouyinWork>[0]
const options = { webAppSource: 'web-guest' as const, webAppDetailProfile: 'default' as const, guestWebFallback: true }
const noOtherWork = () => {
  for (const fn of [runtime.guestWeb, runtime.accountWork, runtime.accountWeb, runtime.native, runtime.slides])
    expect(fn).not.toHaveBeenCalled()
}
beforeEach(() => vi.resetAllMocks())

describe('游客普通作品显式同身份Web一次回退的插件消费合同', () => {
  it('起点App/default+flag，实际Web来源不冒充发布地成功且不再媒体补充', async () => {
    const raw = detail({ video: {}, images: [{ uri: 'missing', url_list: [] }], is_aigc_media: true })
    const returned = envelope({ aweme_detail: raw }, 'web')
    runtime.guestWork.mockResolvedValue(returned)
    const result = await fetchDouyinWork(api(), ID, { ...options, webMediaSupplement: true })
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(result.meta).toEqual(returned.meta)
    expect(result.data.aweme_detail).toMatchObject({
      publication_source: 'web',
      region: 'CN',
      city: '510600',
      ip_attribution: '四川',
      create_time: 1700000000,
      is_aigc_media: true,
      publication: {
        detail_source: 'web',
        publish_location: null,
        ip_location: '四川',
        raw: { city: '510600', ip_attribution: '四川', create_time: 1700000000 }
      }
    })
    noOtherWork()
    expect(returned.data.aweme_detail).not.toHaveProperty('publication_source')
  })
  it('无flag的旧游客合同不擅自启用回退', async () => {
    runtime.guestWork.mockResolvedValue(envelope({ aweme_detail: detail() }))
    await fetchDouyinWork(api(), ID, { webAppSource: 'web-guest', webAppDetailProfile: 'default' })
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, detail_source: 'app', detail_profile: 'default' })
    noOtherWork()
  })
  it('账号default/story38及同ID游客请求隔离，账号永远不携游客flag', async () => {
    runtime.accountWork.mockResolvedValue(envelope({ aweme_detail: detail() }))
    runtime.guestWork.mockResolvedValue(envelope({ aweme_detail: detail() }, 'web'))
    const account = await fetchDouyinWork(api(), ID, { webAppSource: 'web-cookie', webAppDetailProfile: 'default', guestWebFallback: true })
    const story = await fetchDouyinWork(api(), ID, { webAppSource: 'web-cookie', webAppDetailProfile: 'story38', guestWebFallback: true })
    const guest = await fetchDouyinWork(api(), ID, options)
    expect(runtime.accountWork.mock.calls).toEqual([
      [{ aweme_id: ID, detail_source: 'app', detail_profile: 'default' }],
      [{ aweme_id: ID, detail_source: 'app', detail_profile: 'story38' }]
    ])
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(account.data.aweme_detail.publication_source).toBe('web-app')
    expect(story.data.aweme_detail.publication_source).toBe('web-app')
    expect(guest.data.aweme_detail.publication_source).toBe('web')
    expect(runtime.guestWeb).not.toHaveBeenCalled()
    expect(runtime.accountWeb).not.toHaveBeenCalled()
  })
  it('游客不能使用story38，即使带回退flag也在请求前拒绝', async () => {
    await expect(fetchDouyinWork(api(), ID, { ...options, webAppDetailProfile: 'story38' })).rejects.toThrow('只允许已选登录 WebCK 来源')
    expect(runtime.guestWork).not.toHaveBeenCalled()
    noOtherWork()
  })
  it('回退后仍校验原作品ID，不能取另作品或再补媒体', async () => {
    runtime.guestWork.mockResolvedValue(envelope({ aweme_detail: detail({ aweme_id: '1' }) }, 'web'))
    await expect(fetchDouyinWork(api(), ID, { ...options, webMediaSupplement: true })).rejects.toThrow()
    expect(runtime.guestWork).toHaveBeenCalledOnce()
    noOtherWork()
  })
})

describe('游客推送直接复用普通作品来源且不污染订阅资料', () => {
  it.each(['web', 'web-app'] as const)('实际%s来源保真，起点App+flag且只调用该游客一次', async (source) => {
    runtime.guestWork.mockResolvedValue(envelope({ aweme_detail: detail({ is_aigc_media: true }) }, source))
    const subscriber = { user: { nickname: '订阅者' } }
    const item = {
      pushType: 'favorite',
      Detail_Data: { ...detail({ city: '0' }), user_info: subscriber },
      targets: []
    } as unknown as Parameters<typeof refreshDouyinPushWork>[1]
    const result = await refreshDouyinPushWork(api(), item, ID, 'web-guest')
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(result.Detail_Data).toMatchObject({
      publication_source: source,
      city: '510600',
      is_aigc_media: true,
      publication: { detail_source: source }
    })
    if (source === 'web') expect(result.Detail_Data.publication?.publish_location).toBeNull()
    expect(result.Detail_Data.user_info).toBe(subscriber)
    expect(item.Detail_Data.city).toBe('0')
    noOtherWork()
  })
})

const row = (cid: string, extra: Record<string, unknown> = {}) => ({
  cid,
  aweme_id: ID,
  text: '离线评论',
  text_extra: [],
  user: { nickname: '公开用户' },
  create_time: 1700000000,
  digg_count: 1,
  ip_label: '浙江',
  label_type: -1,
  image_list: null,
  reply_to_reply_id: '0',
  ...extra
})
const imageList = Array.from({ length: 9 }, (_, index) => ({
  origin_url: { url_list: [`https://fixture.invalid/comment-${index}.jpg`] },
  is_ai_image: index === 8,
  ai_source_type: index,
  ai_url: { uri: `ai-${index}`, url_list: [`https://fixture.invalid/ai-${index}.jpg`] }
}))
describe('游客评论主回退后回复保持Web，真实转换器九图AI不丢', () => {
  it('主评论App+flag实际Web，回复跟随Web不重新升App；raw九图顺序/逐图AI对象均保留', async () => {
    const root = row(CID, { is_ai_image: true, image_list: imageList })
    const child = row('2000000000000000402', { is_ai_image: false, image_list: imageList.slice(7) })
    const returned = envelope({ comments: [root] }, 'web')
    runtime.guestComments.mockResolvedValue(returned)
    runtime.guestReplies.mockResolvedValue(envelope({ comments: [child] }, 'web'))
    const page = await fetchDouyinComments(api(), { aweme_id: ID, number: 50 }, false, true, 'web-guest')
    expect(page.options).toEqual({ app: false, requestMode: 'web', webAppSource: 'web-guest' })
    expect(page.result).toBe(returned)
    expect(page.result.data.comments[0].image_list).toEqual(imageList)
    const parsed = await douyinComments(page.result.data, [], page.options)
    const expectedUrls = imageList.map((image) => image.origin_url.url_list[0])
    expect(runtime.guestComments).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      number: 50,
      request_mode: 'web-app',
      fallback_to_web: true
    })
    expect(runtime.guestReplies).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, comment_id: CID, number: 2, request_mode: 'web' })
    expect(parsed.CommentsData[0]).toMatchObject({
      commentimages: expectedUrls,
      commentIsAiImage: true,
      commentImageAiFlags: imageList.map((image) => image.is_ai_image),
      commentImageAiSourceTypes: imageList.map((image) => image.ai_source_type),
      commentImageAiUrls: imageList.map((image) => image.ai_url),
      replyComment: [
        {
          isAiImage: false,
          image_list: expectedUrls.slice(7),
          imageAiFlags: [false, true],
          imageAiUrls: imageList.slice(7).map((image) => image.ai_url)
        }
      ]
    })
    expect(parsed.image_url).toEqual([...expectedUrls, ...expectedUrls.slice(7)])
    expect(parsed.image_media).toHaveLength(11)
    for (const fn of [runtime.accountComments, runtime.accountReplies, runtime.native]) expect(fn).not.toHaveBeenCalled()
    expect(root.image_list).toEqual(imageList)
  })
  it('独立游客回复从Web-App+flag起点，同身份实际Web信封原样传出', async () => {
    const returned = envelope({ comments: [] }, 'web')
    runtime.guestReplies.mockResolvedValue(returned)
    const result = await fetchDouyinCommentReplies(
      api(),
      { aweme_id: ID, comment_id: CID, number: 3 },
      { webAppSource: 'web-guest', requestMode: 'web-app' }
    )
    expect(result).toBe(returned)
    expect(runtime.guestReplies).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      comment_id: CID,
      number: 3,
      request_mode: 'web-app',
      fallback_to_web: true
    })
    expect(runtime.accountReplies).not.toHaveBeenCalled()
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it('成功空数组不为凑数据再请求或换身份', async () => {
    runtime.guestComments.mockResolvedValue(envelope({ comments: [] }))
    const page = await fetchDouyinComments(api(), { aweme_id: ID, number: 3 }, true, true, 'web-guest')
    expect(page.options.requestMode).toBe('web-app')
    expect(await douyinComments(page.result.data, [], page.options)).toEqual({ CommentsData: [], image_url: [], image_media: [] })
    expect(runtime.guestComments).toHaveBeenCalledOnce()
    for (const fn of [runtime.guestReplies, runtime.accountComments, runtime.accountReplies, runtime.native])
      expect(fn).not.toHaveBeenCalled()
  })
})

describe('仅SDK明确实际来源为准，不用请求来源/回退说明推断', () => {
  it.each([
    undefined,
    null,
    {},
    { meta: { douyinGuest: { source: 'unknown', requestedSource: 'web' } } },
    { meta: { douyinGuest: { requestedSource: 'web', fallback: { to: 'web' } } } }
  ])('非法或缺失来源不猜Web：%j', (input) => {
    expect(getDouyinGuestResponseSource(input)).toBeUndefined()
  })
  it.each(['web', 'web-mobile', 'web-app'] as const)('识别SDK实际%s', (source) => {
    expect(getDouyinGuestResponseSource({ meta: { douyinGuest: { source, requestedSource: 'web-app' } } })).toBe(source)
  })
})
const failures = [
  ['CAPTCHA_REQUIRED', 'risk', 200],
  ['HTTP_403', 'risk', 403],
  ['HTTP_429', 'risk', 429],
  ['LOGIN_REQUIRED', 'auth', 200],
  ['EMPTY_RESPONSE', 'auth', 200],
  ['PRIVATE', 'forbidden', 200],
  ['CONTENT_FILTERED', 'forbidden', 200],
  ['SOURCE_RESTRICTED', 'forbidden', 200],
  ['EMPTY_RESPONSE', 'parse', 200]
] as const
const failureEnvelope = (code: string, kind: string, status: number) => ({
  success: false as const,
  message: '离线失败',
  error: { code, kind, message: '离线失败', retryable: false, http: { status } },
  meta: { requestId: 'offline', clientId: 'offline', platform: 'douyin', endpoint: 'offline', durationMs: 1, attempts: 1 }
})
describe('SDK最终失败不引发插件二次回退、身份切换或native注册', () => {
  it('移动 Web 作品鉴权失败后不再请求其他来源', async () => {
    const error = new AmagiError(failureEnvelope('EMPTY_RESPONSE', 'auth', 200) as never)
    runtime.accountWeb.mockRejectedValue(error)
    runtime.accountWork.mockResolvedValue(envelope({ aweme_detail: detail() }))
    await expect(fetchDouyinWork(api(), ID, { preferMobile: true, webCookieFallback: true, appFallback: true })).rejects.toBe(error)
    expect(runtime.accountWeb).toHaveBeenCalledOnce()
    expect(runtime.accountWork).not.toHaveBeenCalled()
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it('普通 Web 鉴权失败时保留移动 Web 已返回的完整作品', async () => {
    const error = new AmagiError(failureEnvelope('EMPTY_RESPONSE', 'auth', 200) as never)
    runtime.accountWeb.mockResolvedValueOnce(envelope({ aweme_detail: detail() }, 'web')).mockRejectedValueOnce(error)
    const result = await fetchDouyinWork(api(), ID, { preferMobile: true, appFallback: true })
    expect(result.data.aweme_detail.aweme_id).toBe(ID)
    expect(runtime.accountWeb).toHaveBeenCalledTimes(2)
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it('移动 Web 已返回图集时，普通 Web 鉴权失败后不再请求实况补充', async () => {
    const images = [{ clip_type: 4, url_list: ['https://fixture.invalid/photo.jpg'] }]
    const error = new AmagiError(failureEnvelope('EMPTY_RESPONSE', 'auth', 200) as never)
    runtime.accountWeb.mockResolvedValueOnce(envelope({ aweme_detail: detail({ images }) }, 'web')).mockRejectedValueOnce(error)
    runtime.slides.mockResolvedValue({ data: { aweme_details: [] } })
    runtime.native.mockResolvedValue(envelope({ aweme_detail: detail() }))
    await expect(fetchDouyinWork(api(), ID, { preferMobile: true, appFallback: true })).rejects.toBe(error)
    expect(runtime.slides).not.toHaveBeenCalled()
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it.each(['EMPTY_RESPONSE', 'LOGIN_REQUIRED', 'COOKIE_EXPIRED'])('移动 Web 评论和回复遇到鉴权失败 %s 时保留原错误', async (code) => {
    const failure = failureEnvelope(code, 'auth', 200)
    runtime.accountComments.mockResolvedValue(failure)
    runtime.accountReplies.mockResolvedValue(failure)
    runtime.native.mockResolvedValue(envelope({ comments: [] }))
    const params = { aweme_id: ID, number: 3 }
    await expect(fetchDouyinComments(api(), params, true, true)).rejects.toMatchObject({ envelope: failure })
    await expect(
      fetchDouyinCommentReplies(api(), { ...params, comment_id: CID }, { requestMode: 'web-mobile', appFallback: true })
    ).rejects.toMatchObject({ envelope: failure })
    expect(runtime.accountComments).toHaveBeenCalledOnce()
    expect(runtime.accountReplies).toHaveBeenCalledOnce()
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it.each(failures)('作品%s失败保留原码与HTTP；带flag也不重新请求', async (code, kind, status) => {
    const failure = failureEnvelope(code, kind, status)
    runtime.guestWork.mockResolvedValue(failure)
    await expect(fetchDouyinWork(api(), ID, { ...options, webMediaSupplement: true, appFallback: true })).rejects.toMatchObject({
      amagiCode: code,
      httpStatus: status,
      envelope: failure
    })
    expect(runtime.guestWork).toHaveBeenCalledOnce()
    noOtherWork()
  })
  it.each(failures)('评论%s失败不切账号，主回退后reply失败也不重升App', async (code, kind, status) => {
    const failure = failureEnvelope(code, kind, status)
    runtime.guestComments.mockResolvedValue(failure)
    runtime.guestReplies.mockResolvedValue(failure)
    await expect(fetchDouyinComments(api(), { aweme_id: ID, number: 3 }, true, true, 'web-guest')).rejects.toMatchObject({
      amagiCode: code,
      envelope: failure
    })
    await expect(
      fetchDouyinCommentReplies(
        api(),
        { aweme_id: ID, comment_id: CID, number: 2 },
        { requestMode: 'web', webAppSource: 'web-guest', appFallback: true }
      )
    ).rejects.toMatchObject({ amagiCode: code, envelope: failure })
    expect(runtime.guestComments).toHaveBeenCalledOnce()
    expect(runtime.guestReplies).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, comment_id: CID, number: 2, request_mode: 'web' })
    for (const fn of [runtime.accountComments, runtime.accountReplies, runtime.native]) expect(fn).not.toHaveBeenCalled()
  })
  it('已抛异常保持原对象，不触发作品/评论额外请求', async () => {
    const error = new AmagiError(failureEnvelope('PRIVATE', 'forbidden', 200) as never)
    runtime.guestWork.mockRejectedValue(error)
    await expect(fetchDouyinWork(api(), ID, options)).rejects.toBe(error)
    noOtherWork()
  })
})
