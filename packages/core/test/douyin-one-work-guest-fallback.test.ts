import type { Message } from 'node-karin'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// 真实 DouYinHandler -> fetchDouyinWork -> buildDouyinWorkDetail/publication，
// 只替换宿主、发消息、媒体上传和SDK业务结果；不替换入口或content逻辑。
const runtime = vi.hoisted(() => ({
  guestWork: vi.fn(),
  guestWeb: vi.fn(),
  accountWork: vi.fn(),
  accountWeb: vi.fn(),
  native: vi.fn(),
  profile: vi.fn(),
  render: vi.fn(),
  processImage: vi.fn(),
  config: {
    app: { parseTip: false, removeCache: true },
    amagi: { cookies: { douyin: '' } },
    laboratory: { douyinApp: { dailyWork: false, appComments: false, imageStickerOverlay: false, signUrl: '' } },
    douyin: { sendContent: ['info'], videoInfoMode: 'image', displayContent: ['cover'], subCommentLimit: 2 }
  }
}))
const host = vi.hoisted(() => ({
  Base: class {
    e: Message
    headers = {}
    constructor(e: Message) {
      this.e = e
    }
    get amagi() {
      return {
        douyin: {
          web: {
            work: runtime.accountWeb,
            userProfile: runtime.profile,
            guest: { webCookieWork: runtime.guestWork, work: runtime.guestWeb }
          },
          app: { webCookieWork: runtime.accountWork, work: runtime.native }
        }
      }
    }
  }
}))
vi.mock('@ikenxuan/amagi', () => ({
  default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} })
}))
vi.mock('@/module/utils/config/Config', () => ({ Config: runtime.config }))
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => {
    throw new Error('OFFLINE_SIGNER_FORBIDDEN')
  },
  prepareDouyinShareDataFile: () => {
    throw new Error('OFFLINE_SESSION_FORBIDDEN')
  }
}))
vi.mock('@/module/utils/common/Base', () => ({
  Base: host.Base,
  downloadFile: vi.fn(),
  downloadVideo: vi.fn(),
  uploadFile: vi.fn()
}))
vi.mock('@/module/utils/common/Common', () => ({ Common: {}, Count: (value: number) => String(value) }))
vi.mock('@/module/utils/common/EmojiReaction', () => ({ createEmojiReactionFlow: vi.fn(), settleEmojiReaction: vi.fn() }))
vi.mock('@/module/utils/common/EpisodeSelection', () => ({}))
vi.mock('@/module/utils/media/FFmpeg', () => ({ loopVideoWithTransition: vi.fn() }))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processImageUrl: runtime.processImage, processLocalImageFile: vi.fn() }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))
vi.mock('@/module/utils/Network', () => ({
  baseHeaders: {},
  Networks: class {
    getHeaders = async () => ({ 'content-type': 'image/jpeg' })
  }
}))
vi.mock('@/module/utils/Render', () => ({ Render: vi.fn() }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), mark: vi.fn() } }))
vi.mock('@/platform/douyin/push/render', () => ({ renderWorkImage: runtime.render }))
vi.mock('@/platform/douyin/content/danmaku', () => ({ burnDouyinDanmaku: vi.fn() }))
vi.mock('@/platform/douyin/share/shortUrl', () => ({ toDouyinShortUrl: async (url: string) => url }))
// Karin只提供普通消息宿主能力，不让其初始化真实账号；content均未mock。
vi.mock('node-karin', () => ({
  default: {},
  common: { makeForward: (items: unknown[]) => items },
  mkdirSync: vi.fn(),
  segment: { image: (file: string) => ({ type: 'image', file }), text: (text: string) => ({ type: 'text', text }) }
}))
import { DouYin } from '@/platform/douyin/douyin'

const ID = '1000000000000000403'
const data = { type: 'one_work' as const, aweme_id: ID }
const raw = {
  aweme_id: ID,
  aweme_type: 68,
  create_time: 1700000000,
  region: 'CN',
  city: '510600',
  ip_attribution: '四川',
  images: [{ url_list: ['https://fixture.invalid/photo.jpg'] }],
  music: null,
  is_slides: false,
  author: { sec_uid: 'public-author', nickname: '作品作者' },
  statistics: {},
  desc: '离线图文'
}
const response = (source: 'web' | 'web-app') => ({
  success: true,
  data: { aweme_detail: raw },
  meta: {
    douyinGuest: {
      source,
      requestedSource: 'web-app',
      ...(source === 'web' ? { fallback: { from: 'web-app', to: 'web', reason: 'EMPTY_RESPONSE' } } : {})
    }
  }
})
const event = () =>
  ({
    reply: vi.fn(async () => ({ messageId: 'offline' })),
    contact: { scene: 'group', peer: 'offline' },
    bot: { adapter: { name: '@karinjs/console' }, account: { selfId: 'offline', name: 'offline' } }
  }) as unknown as Message
beforeEach(() => {
  vi.resetAllMocks()
  runtime.config.amagi.cookies.douyin = ''
  runtime.config.laboratory.douyinApp.dailyWork = false
  runtime.config.laboratory.douyinApp.imageStickerOverlay = false
  runtime.config.laboratory.douyinApp.signUrl = ''
  runtime.guestWork.mockResolvedValue(response('web-app'))
  runtime.accountWork.mockResolvedValue(response('web-app'))
  runtime.profile.mockResolvedValue({ success: true, data: { user: { nickname: '公开资料' } } })
  runtime.render.mockResolvedValue([{ type: 'image', file: 'base64://offline' }])
  runtime.processImage.mockImplementation(async (url: string) => url)
})
const noExtra = () => {
  for (const fn of [runtime.accountWeb, runtime.guestWeb, runtime.native]) expect(fn).not.toHaveBeenCalled()
}

describe('真实普通one_work游客起点App与显式回退', () => {
  it.each(['account', 'guest'] as const)('真实%s入口 dailyWork+imageStickerOverlay 明确启用缺贴字降级', async (identity) => {
    runtime.config.amagi.cookies.douyin = identity === 'account' ? 'offline-test-fixture' : ''
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    const web = identity === 'account' ? runtime.accountWeb : runtime.guestWeb
    web.mockResolvedValue({
      ...response('web'),
      data: { aweme_detail: { ...raw, desc: '普通Web主数据', city: undefined, ip_attribution: undefined } }
    })
    expect(await new DouYin(event(), data).DouyinHandler(data)).toBe(true)
    expect(web).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, preserve_identity: true })
    expect(identity === 'account' ? runtime.guestWeb : runtime.accountWeb).not.toHaveBeenCalled()
    expect(runtime.render).toHaveBeenCalledWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          publication_source: 'web',
          desc: '普通Web主数据',
          city: undefined,
          ip_attribution: undefined
        })
      })
    )
    expect(runtime.native).not.toHaveBeenCalled()
  })
  it.each([
    [false, true],
    [true, false],
    [false, false]
  ])('真实入口 dailyWork=%s overlay=%s 不开启新分支', async (dailyWork, overlay) => {
    runtime.config.laboratory.douyinApp.dailyWork = dailyWork
    runtime.config.laboratory.douyinApp.imageStickerOverlay = overlay
    expect(await new DouYin(event(), data).DouyinHandler(data)).toBe(true)
    expect(runtime.render).toHaveBeenCalledWith(
      expect.objectContaining({ Detail_Data: expect.objectContaining({ publication_source: 'web-app' }) })
    )
    noExtra()
  })
  it('真实已登录story38即使全局贴字开关全开也不普通Web', async () => {
    runtime.config.amagi.cookies.douyin = 'offline-test-fixture'
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    expect(await new DouYin(event(), data, { workDetailProfile: 'story38' }).DouyinHandler(data)).toBe(true)
    expect(runtime.accountWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, detail_source: 'app', detail_profile: 'story38' })
    noExtra()
  })
  it('真实入口六图仅第一二张有效贴字，另外四张不触发Web', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    const sticker = { type: 19, tag_interaction: { title: '原贴字' }, track_info: JSON.stringify([{ x: 0.2, y: 0.3, w: 0.4, h: 0.1 }]) }
    const images = Array.from({ length: 6 }, (_, index) => ({
      url_list: [`https://fixture.invalid/${index}.jpg`],
      ...(index < 2 ? { interaction_stickers: [sticker] } : {})
    }))
    runtime.guestWork.mockResolvedValue({ ...response('web-app'), data: { aweme_detail: { ...raw, images } } })
    expect(await new DouYin(event(), data).DouyinHandler(data)).toBe(true)
    expect(runtime.render).toHaveBeenCalledWith(
      expect.objectContaining({ Detail_Data: expect.objectContaining({ publication_source: 'web-app', images }) })
    )
    noExtra()
  })
  it('开启贴字但游客App缺数据仍可降为普通图文，不伪造贴字', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    runtime.guestWork.mockResolvedValue(response('web'))
    expect(await new DouYin(event(), data).DouyinHandler(data)).toBe(true)
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.objectContaining({ Detail_Data: expect.objectContaining({ publication_source: 'web' }) })
    )
    noExtra()
  })
  it.each([false, true])('dailyWork=%s仍起点App/default+flag；回退结果准确传给海报', async (dailyWork) => {
    runtime.config.laboratory.douyinApp.dailyWork = dailyWork
    runtime.guestWork.mockResolvedValue(response('web'))
    const e = event()
    expect(await new DouYin(e, data).DouyinHandler(data)).toBe(true)
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.render).toHaveBeenCalledWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          city: '510600',
          ip_attribution: '四川',
          publication_source: 'web',
          publication: expect.objectContaining({
            detail_source: 'web',
            publish_location: null,
            raw: expect.objectContaining({ city: '510600' })
          })
        })
      })
    )
    expect(runtime.accountWork).not.toHaveBeenCalled()
    noExtra()
  })
  it('无CK的story38在请求前停止，但同ID独立普通请求仍启用游客App+flag', async () => {
    const e = event()
    expect(await new DouYin(e, data, { workDetailProfile: 'story38' }).DouyinHandler(data)).toBe(false)
    expect(e.reply).toHaveBeenCalledWith('限时日常直调需要配置有效的网页 Cookie；本次未发起请求')
    expect(runtime.guestWork).not.toHaveBeenCalled()
    expect(await new DouYin(event(), data).DouyinHandler(data)).toBe(true)
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.accountWork).not.toHaveBeenCalled()
    noExtra()
  })
  it('隔离的假账号配置：同ID story38与普通default独立，无游客flag且不借native', async () => {
    // 仅固定离线测试fixture，不读取CK/env。
    runtime.config.amagi.cookies.douyin = 'offline-test-fixture'
    expect(await new DouYin(event(), data, { workDetailProfile: 'story38' }).DouyinHandler(data)).toBe(true)
    expect(await new DouYin(event(), data).DouyinHandler(data)).toBe(true)
    expect(runtime.accountWork.mock.calls).toEqual([
      [{ aweme_id: ID, detail_source: 'app', detail_profile: 'story38' }],
      [{ aweme_id: ID, detail_source: 'app', detail_profile: 'default' }]
    ])
    expect(runtime.guestWork).not.toHaveBeenCalled()
    noExtra()
  })
  it.each(['EMPTY_RESPONSE', 'PRIVATE', 'CAPTCHA_REQUIRED'])('账号%s失败不改为游客或普通Web', async (amagiCode) => {
    runtime.config.amagi.cookies.douyin = 'offline-test-fixture'
    const failure = Object.assign(new Error('离线账号拒绝'), { amagiCode, httpStatus: 200 })
    runtime.accountWork.mockRejectedValue(failure)
    await expect(new DouYin(event(), data).DouyinHandler(data)).rejects.toBe(failure)
    expect(runtime.accountWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, detail_source: 'app', detail_profile: 'default' })
    expect(runtime.guestWork).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
    noExtra()
  })
  it.each([403, 429])('游客HTTP%s失败直接传播，签名配置也不引发身份切换', async (httpStatus) => {
    runtime.config.laboratory.douyinApp.signUrl = 'http://offline.invalid'
    const failure = Object.assign(new Error('离线游客拒绝'), { httpStatus, kind: 'risk' })
    runtime.guestWork.mockRejectedValue(failure)
    await expect(new DouYin(event(), data).DouyinHandler(data)).rejects.toBe(failure)
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.accountWork).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
    noExtra()
  })
})
