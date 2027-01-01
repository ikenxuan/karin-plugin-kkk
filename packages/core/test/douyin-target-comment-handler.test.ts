import type { AmagiFailure, AmagiSuccess } from '@ikenxuan/amagi'
import type { Message } from 'node-karin'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DouyinIdData } from '@/types'

// 只替换外部边界；真实 DouYin、commentApi、work 与 AmagiError 均由新树加载。
const runtime = vi.hoisted(() => {
  const methods = () => ({ work: vi.fn(), comments: vi.fn(), commentReplies: vi.fn(), webCookieWork: vi.fn() })
  const guest = methods()
  const web = { ...methods(), guest, userProfile: vi.fn(), emojis: vi.fn(), danmaku: vi.fn(), slidesInfo: vi.fn() }
  const app = { ...methods(), shareCarrierParse: vi.fn(), shareSettings: vi.fn() }
  return {
    api: { web, app },
    sharePatterns: vi.fn(),
    getDouyinID: vi.fn(),
    recordParse: vi.fn(),
    config: {
      app: { parseTip: false, removeCache: true, fakeForward: false, videoTool: false },
      amagi: { cookies: { douyin: '' }, timeout: 1000, 'User-Agent': 'offline-fixture', proxy: { switch: false } },
      laboratory: { douyinApp: { dailyWork: false, appComments: false, imageStickerOverlay: false, signUrl: '', commandParse: true } },
      bilibili: { switch: false },
      kuaishou: { switch: false },
      xiaohongshu: { switch: false },
      douyin: {
        switch: true,
        numcomment: 3,
        sendContent: ['info', 'comment'] as string[],
        videoInfoMode: 'image',
        displayContent: ['cover'],
        burnDanmaku: false,
        videoCodec: 'h265',
        commentImageCollection: false
      }
    },
    parseComments: vi.fn(),
    render: vi.fn(),
    renderWorkImage: vi.fn(),
    processImageUrl: vi.fn(),
    downloadFile: vi.fn(),
    downloadVideo: vi.fn(),
    uploadFile: vi.fn(),
    sendCommentImages: vi.fn(),
    network: vi.fn(),
    burnDanmaku: vi.fn(),
    removeFile: vi.fn(),
    logger: {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      mark: vi.fn(),
      yellow: (value: unknown) => String(value),
      green: (value: unknown) => String(value)
    }
  }
})

const boundaries = vi.hoisted(() => ({
  Base: class {
    e: Message
    headers = {}
    constructor(e: Message) {
      this.e = e
    }
    get amagi() {
      return { douyin: runtime.api }
    }
  },
  Networks: class {
    getData = runtime.network
    getLongLink = runtime.network
  },
  Common: {
    tempDri: {
      video: '/var/minis/workspace/kkk-target-comment-verification-20261231/media/',
      images: '/var/minis/workspace/kkk-target-comment-verification-20261231/media/'
    },
    removeFile: runtime.removeFile
  }
}))

vi.mock('@/module/utils/common/Base', () => ({
  Base: boundaries.Base,
  downloadFile: runtime.downloadFile,
  downloadVideo: runtime.downloadVideo,
  uploadFile: runtime.uploadFile,
  fileInfo: vi.fn()
}))
vi.mock('@/module/utils/common/Common', () => ({ Common: boundaries.Common, Count: (value: number) => String(value) }))
vi.mock('@/module/utils/config/Config', () => ({ Config: runtime.config }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: runtime.logger }))
vi.mock('node-karin', () => ({
  default: { ctx: async () => undefined, command: (_rule: RegExp, handler: unknown) => handler },
  hooks: { message: (handler: unknown) => handler },
  common: { sleep: async () => undefined, makeForward: (elements: unknown[]) => elements },
  segment: {
    image: (file: string) => ({ type: 'image', file }),
    text: (text: string) => ({ type: 'text', text }),
    record: (file: string) => ({ type: 'record', file })
  },
  mkdirSync: () => {
    throw new Error('离线测试禁止创建媒体缓存')
  }
}))
// 阻止真实 SDK 构造/会话初始化；插件客户端模块仍真实执行，保留真实 AmagiError。
// guest.comments 是返回原始 AmagiResult 的边界，不能在这里预筛选目标或预先抛错。
vi.mock('@ikenxuan/amagi', async () => {
  const { extractDouyinWorkId } = await import('amagi/platforms/douyin/share-input')
  return { extractDouyinWorkId, default: () => ({ douyin: runtime.api, bilibili: {}, kuaishou: {}, xiaohongshu: {} }) }
})
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => {
    throw new Error('离线测试禁止签名服务')
  },
  prepareDouyinShareDataFile: () => {
    throw new Error('离线测试禁止会话文件')
  }
}))
vi.mock('@/module/utils/common/EmojiReaction', () => ({ createEmojiReactionFlow: vi.fn(), settleEmojiReaction: vi.fn() }))
vi.mock('@/module/utils/media/FFmpeg', () => ({ loopVideoWithTransition: vi.fn() }))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processImageUrl: runtime.processImageUrl, processLocalImageFile: vi.fn() }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))
vi.mock('@/module/utils/Network', () => ({ baseHeaders: {}, Networks: boundaries.Networks }))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))
vi.mock('@/platform/douyin/content/comments', () => ({
  douyinComments: runtime.parseComments,
  sendDouyinCommentImages: runtime.sendCommentImages
}))
vi.mock('@/platform/douyin/content/danmaku', () => ({ burnDouyinDanmaku: runtime.burnDanmaku }))
vi.mock('@/platform/douyin/push/render', () => ({ renderWorkImage: runtime.renderWorkImage }))
vi.mock('@/platform/douyin/share/shortUrl', () => ({ toDouyinShortUrl: async (url: string) => url }))

// tools 的模块 barrel 与非抖音平台仅是导入边界，不替换待测业务函数。
vi.mock('@/module', () => ({ Common: boundaries.Common, downloadVideo: runtime.downloadVideo }))
vi.mock('@/module/db', () => ({ getStatisticsDB: async () => ({ recordParse: runtime.recordParse }) }))
vi.mock('@/module/utils/ErrorHandler', () => ({ wrapWithErrorHandler: (handler: unknown) => handler }))
vi.mock('@/platform/bilibili', () => ({ Bilibili: class {}, getBilibiliID: vi.fn() }))
vi.mock('@/platform/kuaishou', () => ({ fetchKuaishouData: vi.fn(), getKuaishouID: vi.fn(), Kuaishou: class {} }))
vi.mock('@/platform/xiaohongshu', () => ({ getXiaohongshuID: vi.fn(), Xiaohongshu: class {} }))
vi.mock('@/platform/douyin', async () => ({
  DouYin: (await import('@/platform/douyin/douyin')).DouYin,
  getDouyinID: runtime.getDouyinID
}))
vi.mock('@/platform/douyin/share/shareCommand', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/platform/douyin/share/shareCommand')>()),
  getDouyinShareCommandPatterns: runtime.sharePatterns
}))

import { douyinAPP, douyinMessageHook } from '@/apps/tools'
import { AmagiError } from '@/module/utils/amagi/client'
import { DouYin } from '@/platform/douyin/douyin'
import { extractDouyinShareCommand } from '@/platform/douyin/share/shareCommand'

const WORK_ID = '1000000000000000201'
const TARGET_CID = '1000000000000000203'
const OTHER_WORK_ID = '1000000000000000202'
const OTHER_CID = '1000000000000000204'
const SHARE_COMMAND = '➝MockCodeB02^'
const SHARE_RULE = '[➝ǚ※^︽Š]([0-9A-Za-z]{11,16})[➝ǚ※^︽Š]'
const SHARE_SCHEMA = `aweme://aweme/detail/${WORK_ID}?cid=${TARGET_CID}`
const GENERATED_URL = `https://www.douyin.com/video/${WORK_ID}`
const MISS_HINT = '已定位评论 ID，未取到目标评论'
const PHOTO_URL = 'https://fixture.invalid/sampleb-one-photo.jpg'
const WORK_IMAGE = [{ type: 'image', file: 'base64://d29yay1maXh0dXJl' }]
const COMMENT_IMAGE = [{ type: 'image', file: 'base64://Y29tbWVudC1maXh0dXJl' }]
const meta = (endpoint: string) => ({
  requestId: 'target-handler-offline',
  clientId: 'offline-fixture',
  platform: 'douyin' as const,
  endpoint,
  durationMs: 1,
  attempts: 1
})
const success = <T>(endpoint: string, data: T): AmagiSuccess<T> => ({
  success: true,
  message: '获取成功',
  data,
  meta: meta(endpoint)
})
const emptyResponse = (): AmagiFailure => ({
  success: false,
  message: '平台返回了空响应体',
  error: { kind: 'parse', code: 'EMPTY_RESPONSE', message: '平台返回了空响应体', retryable: false, http: { status: 200 } },
  meta: meta('douyin.comments')
})

// 用合成的单图作品测试目标评论，媒体和头像都指向离线地址。
const workFixture = (aweme_id = WORK_ID, extra: Record<string, unknown> = {}) => ({
  aweme_id,
  aweme_type: 68,
  is_slides: false,
  desc: '乙号一图（离线占位文案）',
  preview_title: '乙号一图',
  share_url: `https://www.douyin.com/note/${aweme_id}`,
  create_time: 1767225600,
  region: 'CN',
  music: null,
  author: { sec_uid: 'offline-sampleb', nickname: '乙号', avatar_thumb: { url_list: ['https://fixture.invalid/avatar.jpg'] } },
  statistics: { digg_count: 1, comment_count: 3, share_count: 0, collect_count: 0, recommend_count: 0 },
  images: [{ uri: 'offline-photo-1', clip_type: 2, width: 1080, height: 1920, url_list: [PHOTO_URL] }],
  ...extra
})
type RawComment = { cid: string | number; aweme_id: string | number; text: string; reply_comment_total: number }
const commentFixture = (extra: Partial<RawComment> = {}): RawComment => ({
  cid: TARGET_CID,
  aweme_id: WORK_ID,
  text: '目标评论（离线占位文案）',
  reply_comment_total: 2,
  ...extra
})
const target = commentFixture()
const nonTarget = commentFixture({ cid: OTHER_CID, text: '非目标评论' })
const foreignTarget = commentFixture({ aweme_id: OTHER_WORK_ID, text: '另作品的同 CID' })
const targetCard = { cid: TARGET_CID, aweme_id: WORK_ID, text: '目标评论（离线占位文案）', replies: [] }
const page = (comments: RawComment[]) => ({ comments, total: comments.length, cursor: 0, has_more: 0 })
const idData = (aweme_id = WORK_ID): DouyinIdData => ({ type: 'one_work', aweme_id })
const createEvent = () => {
  const reply = vi.fn(async (_message: unknown) => ({ messageId: 'offline-message' }))
  const event = {
    reply,
    messageId: 'offline-input',
    selfId: 'offline-bot',
    contact: { scene: 'group', peer: 'offline-group' },
    bot: { adapter: { protocol: 'onebot' }, account: { selfId: 'offline-bot', name: '离线测试' }, sendForwardMsg: vi.fn() }
  } as unknown as Message
  return { event, reply }
}
const createHandler = (event: Message, data = idData(), targetCommentId = TARGET_CID) => {
  // 变量类型在父代理扩展 constructor 前后均可编译，不使用会在 green 失效的 @ts-expect-error。
  const options: { targetCommentId?: string; forceBurnDanmaku?: boolean } = { targetCommentId }
  return new DouYin(event, data, options)
}

const expectWorkShown = (reply: ReturnType<typeof createEvent>['reply'], aweme_id = WORK_ID) => {
  expect(runtime.renderWorkImage).toHaveBeenCalledWith(
    expect.objectContaining({
      Detail_Data: expect.objectContaining({
        aweme_id,
        aweme_type: 68,
        author: expect.objectContaining({ nickname: '乙号' }),
        images: [expect.objectContaining({ clip_type: 2, url_list: [PHOTO_URL] })]
      }),
      dynamicTypeLabel: '图文作品'
    })
  )
  expect(reply).toHaveBeenCalledWith(WORK_IMAGE)
  expect(reply).toHaveBeenCalledWith([{ type: 'image', file: PHOTO_URL }])
}
const expectGuestRequest = (aweme_id = WORK_ID) => {
  expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
    aweme_id,
    detail_source: 'app',
    detail_profile: 'default',
    fallback_to_web: true
  })
  expect(runtime.api.web.guest.comments).toHaveBeenCalledExactlyOnceWith({
    aweme_id,
    number: 3,
    request_mode: 'web-app',
    fallback_to_web: true
  })
  expect(runtime.api.web.comments).not.toHaveBeenCalled()
  expect(runtime.api.app.comments).not.toHaveBeenCalled()
  expect(runtime.api.app.webCookieWork).not.toHaveBeenCalled()
  expect(runtime.api.app.work).not.toHaveBeenCalled()
  expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
  expect(runtime.api.web.work).not.toHaveBeenCalled()
}
const expectNoReplies = () => {
  expect(runtime.api.web.guest.commentReplies).not.toHaveBeenCalled()
  expect(runtime.api.web.commentReplies).not.toHaveBeenCalled()
  expect(runtime.api.app.commentReplies).not.toHaveBeenCalled()
}
const expectMiss = (reply: ReturnType<typeof createEvent>['reply'], aweme_id = WORK_ID) => {
  expectWorkShown(reply, aweme_id)
  expect(reply).toHaveBeenCalledWith(MISS_HINT)
  expect(reply.mock.calls.filter(([message]) => message === MISS_HINT)).toHaveLength(1)
  expect(reply).not.toHaveBeenCalledWith('这个作品没有评论 ~')
  expect(runtime.parseComments).not.toHaveBeenCalled()
  expect(runtime.render).not.toHaveBeenCalled()
  expectNoReplies()
}

beforeEach(() => {
  vi.clearAllMocks()
  runtime.config.amagi.cookies.douyin = ''
  runtime.config.douyin.sendContent = ['info', 'comment']
  runtime.config.douyin.videoInfoMode = 'image'
  runtime.config.douyin.commentImageCollection = false
  runtime.config.laboratory.douyinApp.dailyWork = false
  runtime.config.laboratory.douyinApp.appComments = false
  runtime.config.laboratory.douyinApp.signUrl = ''
  runtime.config.laboratory.douyinApp.commandParse = true
  runtime.sharePatterns.mockResolvedValue([SHARE_RULE])
  runtime.api.app.shareCarrierParse.mockResolvedValue(
    success('douyin.shareCarrierParse', {
      status_code: 0,
      data: { share_scene: 'multi_appid_comment_share', schema: SHARE_SCHEMA }
    })
  )
  runtime.api.app.shareSettings.mockRejectedValue(new Error('分享规则由离线边界提供，禁止实际取数'))
  runtime.getDouyinID.mockImplementation(async (_event: Message, url: string) => {
    const match = new URL(url).pathname.match(/^\/(?:video|note)\/(\d+)$/)
    if (!match) throw new Error('离线 fixture 只接受直接作品 URL')
    return idData(match[1])
  })
  const resolveWork = async ({ aweme_id }: { aweme_id: string }) => success('douyin.work', { aweme_detail: workFixture(aweme_id) })
  runtime.api.web.guest.webCookieWork.mockImplementation(resolveWork)
  runtime.api.web.work.mockImplementation(resolveWork)
  runtime.api.app.webCookieWork.mockImplementation(resolveWork)
  runtime.api.web.guest.work.mockRejectedValue(new Error('普通入口不允许再调用游客移动Web详情'))
  runtime.api.app.work.mockRejectedValue(new Error('不允许改用原生 App 作品接口'))
  runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', page([target])))
  runtime.api.web.comments.mockResolvedValue(success('douyin.comments', page([target])))
  runtime.api.app.comments.mockRejectedValue(new Error('不允许改用原生 App 评论接口'))
  for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) {
    api.commentReplies.mockRejectedValue(new AmagiError(emptyResponse()))
  }
  runtime.api.web.userProfile.mockResolvedValue(success('douyin.userProfile', { user: { sec_uid: 'offline-sampleb', nickname: '乙号' } }))
  runtime.api.web.emojis.mockResolvedValue(success('douyin.emojiList', { emoji_list: [] }))
  runtime.renderWorkImage.mockResolvedValue(WORK_IMAGE)
  runtime.render.mockResolvedValue(COMMENT_IMAGE)
  runtime.parseComments.mockResolvedValue({ CommentsData: [targetCard], image_url: [], image_media: [] })
  runtime.processImageUrl.mockImplementation(async (url: string) => url)
  for (const boundary of [runtime.downloadFile, runtime.downloadVideo, runtime.uploadFile, runtime.network]) {
    boundary.mockRejectedValue(new Error('离线回归禁止下载、上传和外部 HTTP'))
  }
})

describe('乙号目标 CID：真实 DouYinHandler 离线回归', () => {
  it('目标不在第一行：排除非目标及另作品同 CID，只用目标行和 skipReplies 渲染原评论卡片', async () => {
    const comments = [nonTarget, foreignTarget, target]
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', page(comments)))
    // appComments 开关不能把本次已选 Web-App 来源改成原生 App。
    runtime.config.laboratory.douyinApp.appComments = true
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectWorkShown(reply)
    expectGuestRequest()
    expect(runtime.parseComments).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ comments: [target] }),
      [],
      expect.objectContaining({ app: false, requestMode: 'web-app', webAppSource: 'web-guest', skipReplies: true })
    )
    expect(runtime.api.web.emojis).toHaveBeenCalledTimes(1)
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/comment',
      expect.objectContaining({
        CommentsData: [targetCard],
        CommentLength: 1,
        ImageLength: 1,
        Type: '图集',
        Author: '乙号'
      })
    )
    expect(reply).toHaveBeenCalledWith(COMMENT_IMAGE)
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
    expect(comments).toEqual([nonTarget, foreignTarget, target])
    expectNoReplies()
  })

  it('只有非目标评论：提示精确文案，作品仍展示，不解析或渲染其他评论', async () => {
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', page([nonTarget])))
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectMiss(reply)
    expectGuestRequest()
  })

  it('同 CID 但 aweme_id 属于另作品：不能当作当前作品目标', async () => {
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', page([foreignTarget])))
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectMiss(reply)
    expectGuestRequest()
  })

  it('成功空列表：目标未取到，不退回普通无评论文案或伪造卡片', async () => {
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', page([])))
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectMiss(reply)
    expectGuestRequest()
  })

  it('guest.comments 返回真实 EMPTY_RESPONSE 失败信封：保留已成功作品，提示且不换身份重试', async () => {
    const failure = emptyResponse()
    expect(failure).not.toHaveProperty('data')
    runtime.api.web.guest.comments.mockResolvedValue(failure)
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectMiss(reply)
    expectGuestRequest()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
  })

  it('未开 comment：即使带目标 CID 也零评论、emoji、reply 请求且作品成功', async () => {
    runtime.config.douyin.sendContent = ['info']
    runtime.api.web.guest.comments.mockResolvedValue(emptyResponse())
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectWorkShown(reply)
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expectNoReplies()
    expect(runtime.parseComments).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })

  it.each(['is_story', 'is_25_story'])('限时日常 %s：保留作品，零评论、emoji、reply 请求', async (field) => {
    runtime.api.web.guest.webCookieWork.mockResolvedValue(
      success('douyin.work', {
        aweme_detail: workFixture(WORK_ID, { [field]: 1 })
      })
    )
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectWorkShown(reply)
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expectNoReplies()
    expect(runtime.parseComments).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })

  it('普通无 target：保持现有 Web-App 完整列表与 options，不强加 skipReplies', async () => {
    const comments = [nonTarget, target]
    const originalPage = page(comments)
    const cards = [{ cid: OTHER_CID, text: '普通评论卡片' }, targetCard]
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', originalPage))
    runtime.parseComments.mockResolvedValue({ CommentsData: cards, image_url: [], image_media: [] })
    const { event, reply } = createEvent()
    expect(await new DouYin(event, idData()).DouyinHandler(idData())).toBe(true)
    expectWorkShown(reply)
    expectGuestRequest()
    expect(runtime.parseComments).toHaveBeenCalledExactlyOnceWith(originalPage, [], {
      app: false,
      requestMode: 'web-app',
      webAppSource: 'web-guest'
    })
    expect(runtime.parseComments.mock.calls[0][0]).toBe(originalPage)
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/comment',
      expect.objectContaining({
        CommentsData: cards,
        CommentLength: 2,
        ImageLength: 1
      })
    )
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })

  it('同实例 handler 换作品：constructor 的目标 CID 不污染另一作品的普通列表', async () => {
    const other = commentFixture({ aweme_id: OTHER_WORK_ID, cid: OTHER_CID })
    const otherSameCid = commentFixture({ aweme_id: OTHER_WORK_ID })
    const originalPage = page([other, otherSameCid])
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', originalPage))
    const { event, reply } = createEvent()
    const handler = createHandler(event, idData(WORK_ID))
    expect(await handler.DouyinHandler(idData(OTHER_WORK_ID))).toBe(true)
    expectWorkShown(reply, OTHER_WORK_ID)
    expectGuestRequest(OTHER_WORK_ID)
    expect(runtime.parseComments).toHaveBeenCalledExactlyOnceWith(originalPage, [], {
      app: false,
      requestMode: 'web-app',
      webAppSource: 'web-guest'
    })
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })

  it('已选网页账号来源：用原 web.comments，不切 guest 或原生 App，仍精确筛选目标', async () => {
    // 仅虚构非空配置标记，不读取任何真实 Cookie。
    runtime.config.amagi.cookies.douyin = 'offline-account-presence-marker'
    runtime.api.web.comments.mockResolvedValue(success('douyin.comments', page([nonTarget, target])))
    const { event, reply } = createEvent()
    expect(await createHandler(event).DouyinHandler(idData())).toBe(true)
    expectWorkShown(reply)
    expect(runtime.api.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: WORK_ID,
      detail_source: 'app',
      detail_profile: 'default'
    })
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.app.work).not.toHaveBeenCalled()
    expect(runtime.api.web.comments).toHaveBeenCalledExactlyOnceWith({ aweme_id: WORK_ID, number: 3, request_mode: 'web-app' })
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.comments).not.toHaveBeenCalled()
    expect(runtime.api.app.comments).not.toHaveBeenCalled()
    expect(runtime.parseComments).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ comments: [target] }),
      [],
      expect.objectContaining({ app: false, requestMode: 'web-app', webAppSource: 'web-cookie', skipReplies: true })
    )
    expectNoReplies()
  })

  it.each(['cid', 'aweme_id'] as const)('平台 %s 是不安全 number：不得 String(number) 冒充 19 位目标', async (field) => {
    const exact = field === 'cid' ? TARGET_CID : WORK_ID
    const unsafe = Number(exact)
    expect(Number.isSafeInteger(unsafe)).toBe(false)
    const lossy = String(unsafe)
    expect(lossy).toMatch(/^\d{19}$/)
    expect(lossy).not.toBe(exact)
    const currentWork = field === 'aweme_id' ? lossy : WORK_ID
    const requestedCid = field === 'cid' ? lossy : TARGET_CID
    runtime.api.web.guest.comments.mockResolvedValue(
      success('douyin.comments', page([commentFixture({ aweme_id: currentWork, cid: requestedCid, [field]: unsafe })]))
    )
    const { event, reply } = createEvent()
    expect(await createHandler(event, idData(currentWork), requestedCid).DouyinHandler(idData(currentWork))).toBe(true)
    expectMiss(reply, currentWork)
    expectGuestRequest(currentWork)
  })
})

// Karin 注册本身是边界：直接调用导出的真实 hook/command 回调，不另写业务分发或处理器。
const runHook = async (event: Message) => {
  const next = vi.fn()
  await (douyinMessageHook as unknown as (event: Message, next: () => void) => Promise<void>)(event, next)
  expect(next).toHaveBeenCalledExactlyOnceWith()
}
const runOriginalCommand = async (event: Message) => {
  const next = vi.fn()
  await (douyinAPP as unknown as (event: Message, next: () => void) => Promise<void>)(event, next)
  expect(next).not.toHaveBeenCalled()
}
const expectSingleCarrier = () => {
  expect(runtime.api.app.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: SHARE_COMMAND })
  expect(runtime.sharePatterns).toHaveBeenCalledExactlyOnceWith('')
  expect(runtime.api.app.shareSettings).not.toHaveBeenCalled()
}

// 透传 spy 仅观察实参，默认调用原型上的真实实现，既不替换 class，也不模拟返回值。
afterEach(() => {
  vi.restoreAllMocks()
})

describe('单层乙号口令：真实 shareCommand → tools hook → 原 douyinAPP → DouYinHandler', () => {
  it('一次结构化兑换，两 ID 原样沿 one_work 传递，非首行目标精确进入原评论卡片', async () => {
    const { event, reply } = createEvent()
    event.msg = SHARE_COMMAND
    const handler = vi.spyOn(DouYin.prototype, 'DouyinHandler')
    const comments = [nonTarget, foreignTarget, target]
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', page(comments)))
    expect(extractDouyinShareCommand(SHARE_COMMAND, [SHARE_RULE], true)).toBe(SHARE_COMMAND)
    await runHook(event)
    expect(event.msg).toBe(`${SHARE_COMMAND}\n${GENERATED_URL}`)
    expect(reply).not.toHaveBeenCalled()
    await runOriginalCommand(event)
    expectSingleCarrier()
    expect(runtime.getDouyinID).not.toHaveBeenCalled()
    expect(handler).toHaveBeenCalledExactlyOnceWith({ type: 'one_work', aweme_id: WORK_ID })
    await expect(handler.mock.results[0].value).resolves.toBe(true)
    expectWorkShown(reply)
    expectGuestRequest()
    expect(runtime.parseComments).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ comments: [target] }),
      [],
      expect.objectContaining({ app: false, requestMode: 'web-app', webAppSource: 'web-guest', skipReplies: true })
    )
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/comment',
      expect.objectContaining({
        CommentsData: [targetCard],
        CommentLength: 1,
        ImageLength: 1,
        Type: '图集',
        Author: '乙号'
      })
    )
    expect(reply).toHaveBeenCalledWith(COMMENT_IMAGE)
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
    expectNoReplies()
  })

  it('comment 关闭：仍一次兑换并展示作品，评论/emoji/reply 零请求', async () => {
    runtime.config.douyin.sendContent = ['info']
    const { event, reply } = createEvent()
    event.msg = SHARE_COMMAND
    const handler = vi.spyOn(DouYin.prototype, 'DouyinHandler')
    await runHook(event)
    expect(event.msg).toBe(`${SHARE_COMMAND}\n${GENERATED_URL}`)
    await runOriginalCommand(event)
    expectSingleCarrier()
    expect(runtime.getDouyinID).not.toHaveBeenCalled()
    expect(handler).toHaveBeenCalledExactlyOnceWith({ type: 'one_work', aweme_id: WORK_ID })
    await expect(handler.mock.results[0].value).resolves.toBe(true)
    expectWorkShown(reply)
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: WORK_ID,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expectNoReplies()
    expect(runtime.parseComments).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })

  it('hook 后在消息前插入另一作品 URL：仍一次兑换，但原命令不套乙号 CID', async () => {
    const { event, reply } = createEvent()
    event.msg = SHARE_COMMAND
    const handler = vi.spyOn(DouYin.prototype, 'DouyinHandler')
    const otherUrl = `https://www.douyin.com/video/${OTHER_WORK_ID}`
    const otherTarget = commentFixture({ aweme_id: OTHER_WORK_ID })
    const otherComment = commentFixture({ aweme_id: OTHER_WORK_ID, cid: OTHER_CID })
    const originalPage = page([otherComment, otherTarget])
    const cards = [
      { cid: OTHER_CID, text: '另一作品首行' },
      { cid: TARGET_CID, text: '另一作品同 CID' }
    ]
    runtime.api.web.guest.comments.mockResolvedValue(success('douyin.comments', originalPage))
    runtime.parseComments.mockResolvedValue({ CommentsData: cards, image_url: [], image_media: [] })
    await runHook(event)
    expect(event.msg).toBe(`${SHARE_COMMAND}\n${GENERATED_URL}`)
    event.msg = `${otherUrl}\n${event.msg}`
    await runOriginalCommand(event)
    expectSingleCarrier()
    expect(runtime.getDouyinID).toHaveBeenCalledExactlyOnceWith(event, otherUrl)
    expect(handler).toHaveBeenCalledExactlyOnceWith({ type: 'one_work', aweme_id: OTHER_WORK_ID })
    await expect(handler.mock.results[0].value).resolves.toBe(true)
    expectWorkShown(reply, OTHER_WORK_ID)
    expectGuestRequest(OTHER_WORK_ID)
    expect(runtime.parseComments).toHaveBeenCalledExactlyOnceWith(originalPage, [], {
      app: false,
      requestMode: 'web-app',
      webAppSource: 'web-guest'
    })
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/comment',
      expect.objectContaining({
        CommentsData: cards,
        CommentLength: 2
      })
    )
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })
})

describe('既有文章口令：有效article_info优先于视频枚举', () => {
  it('aweme_type零的有效文章保留移动Web正文，不能错误选视频源', async () => {
    runtime.config.douyin.sendContent = ['info']
    const awemeId = '1000000000000000207'
    const articleInfo = {
      article_title: '测试长文标题样例（离线占位）',
      article_content: JSON.stringify({ markdown: '正文回归占位，不是本轮实网结果', has_more: false }),
      fe_data: JSON.stringify({ image_list: [], read_time: 1 })
    }
    runtime.api.web.guest.webCookieWork.mockResolvedValue(
      success('douyin.work', {
        aweme_detail: workFixture(awemeId, { aweme_type: 0, images: null, video: null, article_info: articleInfo })
      })
    )
    const { event, reply } = createEvent()
    expect(await new DouYin(event, idData(awemeId)).DouyinHandler(idData(awemeId))).toBe(true)
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.renderWorkImage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({ aweme_id: awemeId, aweme_type: 0, article_info: articleInfo }),
        dynamicTypeLabel: '文章作品',
        shareLink: `https://www.douyin.com/article/${awemeId}`
      })
    )
    expect(reply).toHaveBeenCalledWith(WORK_IMAGE)
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.comments).not.toHaveBeenCalled()
    expectNoReplies()
  })
})

describe('样例丁图文限时日常：与长文章入口分离', () => {
  it.each([
    { field: 'is_story', articleInfo: undefined, type: 68 },
    { field: 'is_25_story', articleInfo: {}, type: 68 },
    { field: 'is_story', articleInfo: { article_title: ' ', article_content: '{}', fe_data: '{}' }, type: 68 },
    { field: 'is_25_story', articleInfo: undefined, type: 0 }
  ])('两图$field、aweme_type=$type：保留图序/note链接，不进入文章、视频或评论', async ({ field, articleInfo, type }) => {
    // 用两张不同的合成图片检查日常作品的图序。
    const awemeId = '1000000000000000209'
    const photos = [
      { uri: 'offline-daily-1', clip_type: 2, width: 1080, height: 1920, url_list: ['https://fixture.invalid/daily-1.jpg'] },
      { uri: 'offline-daily-2', clip_type: 2, width: 1080, height: 1920, url_list: ['https://fixture.invalid/daily-2.jpg'] }
    ]
    const detail = workFixture(awemeId, { [field]: 1, aweme_type: type, images: photos, video: null, article_info: articleInfo })
    const before = structuredClone(detail)
    runtime.api.web.guest.webCookieWork.mockResolvedValue(success('douyin.work', { aweme_detail: detail }))
    const { event, reply } = createEvent()
    const handler = createHandler(event, idData(awemeId))
    expect(await handler.DouyinHandler(idData(awemeId))).toBe(true)
    expect(handler.workType).toBe('gallery')
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.renderWorkImage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          aweme_id: awemeId,
          aweme_type: type,
          images: photos,
          article_info: articleInfo,
          [field]: 1
        }),
        dynamicTypeLabel: '图文作品',
        shareLink: `https://www.douyin.com/note/${awemeId}`
      })
    )
    expect(event.bot.sendForwardMsg).toHaveBeenCalledExactlyOnceWith(
      event.contact,
      photos.map((image) => [{ type: 'image', file: image.url_list[0] }]),
      expect.objectContaining({ source: '图片合集', summary: '查看2张图片消息', prompt: '抖音图集解析结果' })
    )
    expect(detail).toEqual(before)
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expectNoReplies()
    expect(runtime.parseComments).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalledWith(MISS_HINT)
  })

  it('移动Web作品空体失败不进入任何类型或普通Web补取', async () => {
    const awemeId = '1000000000000000209'
    const failure: AmagiFailure = {
      ...emptyResponse(),
      error: { kind: 'auth', code: 'EMPTY_RESPONSE', message: '平台返回了空响应体', retryable: false, http: { status: 200 } },
      meta: meta('douyin.work')
    }
    runtime.api.web.guest.webCookieWork.mockResolvedValue(failure)
    const { event, reply } = createEvent()
    await expect(createHandler(event, idData(awemeId)).DouyinHandler(idData(awemeId))).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE',
      httpStatus: 200
    })
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.renderWorkImage).not.toHaveBeenCalled()
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expectNoReplies()
    expect(reply).not.toHaveBeenCalled()
  })
})

describe('兼容边界：未知枚举不能被默认视频模板带进选源', () => {
  it('aweme_type=999且无媒体：保留成功主详情，不执行视频下载或虚构类型', async () => {
    runtime.config.douyin.sendContent = ['info']
    const awemeId = '1000000000000000209'
    runtime.api.web.guest.webCookieWork.mockResolvedValue(
      success('douyin.work', {
        aweme_detail: workFixture(awemeId, { aweme_type: 999, images: null, video: null, article_info: {} })
      })
    )
    const { event, reply } = createEvent()
    const handler = new DouYin(event, idData(awemeId))
    expect(await handler.DouyinHandler(idData(awemeId))).toBe(true)
    expect(handler.workType).toBeUndefined()
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
    expect(runtime.renderWorkImage).not.toHaveBeenCalled()
    expect(reply).toHaveBeenCalledExactlyOnceWith('已取得作品详情，暂不支持该作品类型')
  })
})

describe('图文日常媒体不完整：保留可用图片并明确提示', () => {
  it('两图之一缺地址：移动Web不补详情仍发送另一图，不能假称完整', async () => {
    const awemeId = '1000000000000000209'
    runtime.api.web.guest.webCookieWork.mockResolvedValue(
      success('douyin.work', {
        aweme_detail: workFixture(awemeId, {
          is_story: 1,
          images: [
            { uri: 'daily-missing', clip_type: 2, url_list: [] },
            { uri: 'daily-available', clip_type: 2, url_list: [PHOTO_URL] }
          ]
        })
      })
    )
    const { event, reply } = createEvent()
    expect(await createHandler(event, idData(awemeId)).DouyinHandler(idData(awemeId))).toBe(true)
    expect(reply).toHaveBeenCalledWith([{ type: 'image', file: PHOTO_URL }])
    expect(reply).toHaveBeenCalledWith('部分图文媒体未取得，已保留可用内容')
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.comments).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
  })

  it('clip5缺动态地址：移动Web不补详情仍保留静态封面，提示而不是静默丢图', async () => {
    const awemeId = '1000000000000000209'
    runtime.api.web.guest.webCookieWork.mockResolvedValue(
      success('douyin.work', {
        aweme_detail: workFixture(awemeId, { is_25_story: 1, images: [{ uri: 'daily-live', clip_type: 5, url_list: [PHOTO_URL] }] })
      })
    )
    const { event, reply } = createEvent()
    expect(await createHandler(event, idData(awemeId)).DouyinHandler(idData(awemeId))).toBe(true)
    expect(event.bot.sendForwardMsg).toHaveBeenCalledExactlyOnceWith(
      event.contact,
      [[{ type: 'image', file: PHOTO_URL }]],
      expect.objectContaining({ source: '图集内容' })
    )
    expect(reply).toHaveBeenCalledWith('部分图文媒体未取得，已保留可用内容')
    expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.comments).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
  })
})

import { STORY_HISTORY_DETAIL } from './fixtures/douyin-story-history'

describe('样例戊历史日常入口：请求级显式选择，不抢普通移动网页', () => {
  const storyOptions: { forceBurnDanmaku: boolean; workDetailProfile: 'story38' } = {
    forceBurnDanmaku: false,
    workDetailProfile: 'story38'
  }

  it('本次显式选择且已有WebCK：从起点使用历史App合同，保留真实日常与视频结构', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = false
    runtime.config.amagi.cookies.douyin = 'offline-account-presence-marker'
    runtime.config.douyin.sendContent = ['info', 'comment']
    const detail = structuredClone(STORY_HISTORY_DETAIL)
    const before = structuredClone(detail)
    const awemeId = '1000000000000000208'
    runtime.api.app.webCookieWork.mockResolvedValue(success('douyin.appWebCookieWork', { aweme_detail: detail }))
    const { event, reply } = createEvent()
    const handler = new DouYin(event, idData(awemeId), storyOptions)
    expect(await handler.DouyinHandler(idData(awemeId))).toBe(true)
    expect(runtime.api.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'story38'
    })
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.api.app.work).not.toHaveBeenCalled()
    expect(handler.workType).toBe('video')
    expect(runtime.renderWorkImage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          aweme_id: awemeId,
          author: expect.objectContaining({ nickname: '样例戊Fixture' }),
          aweme_type: 0,
          is_story: 1,
          is_25_story: 1,
          video: expect.objectContaining({ duration: 10145 })
        }),
        dynamicTypeLabel: '视频作品'
      })
    )
    expect(reply).toHaveBeenCalledWith(WORK_IMAGE)
    expect(detail).toEqual(before)
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expectNoReplies()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
  })

  it('本次显式选择但未提供WebCK：明确提示并停止，不冒充游客成功', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = false
    runtime.config.amagi.cookies.douyin = ''
    const { event, reply } = createEvent()
    expect(await new DouYin(event, idData('1000000000000000208'), storyOptions).DouyinHandler(idData('1000000000000000208'))).toBe(false)
    expect(reply).toHaveBeenCalledExactlyOnceWith('限时日常直调需要配置有效的网页 Cookie；本次未发起请求')
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) {
      expect(api.work).not.toHaveBeenCalled()
      expect(api.webCookieWork).not.toHaveBeenCalled()
      expect(api.comments).not.toHaveBeenCalled()
    }
    expect(runtime.renderWorkImage).not.toHaveBeenCalled()
  })

  it('本次显式直调空体：原错误透传，不退回移动网页、游客或重放版本', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = false
    runtime.config.amagi.cookies.douyin = 'offline-account-presence-marker'
    const failure: AmagiFailure = {
      ...emptyResponse(),
      error: {
        kind: 'auth',
        code: 'EMPTY_RESPONSE',
        message: '平台返回了空响应体',
        retryable: false,
        http: { status: 200 }
      },
      meta: meta('douyin.appWebCookieWork')
    }
    runtime.api.app.webCookieWork.mockResolvedValue(failure)
    const { event, reply } = createEvent()
    await expect(
      new DouYin(event, idData('1000000000000000208'), storyOptions).DouyinHandler(idData('1000000000000000208'))
    ).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE',
      httpStatus: 200,
      envelope: failure
    })
    expect(runtime.api.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: '1000000000000000208',
      detail_source: 'app',
      detail_profile: 'story38'
    })
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.renderWorkImage).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalled()
  })
})

describe('普通入口与显式历史日常请求分离', () => {
  it.each(['', 'offline-account-presence-marker'])('dailyWork=true且Cookie=%s，普通作品从起点选账号App或游客网页', async (cookie) => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.amagi.cookies.douyin = cookie
    runtime.config.douyin.sendContent = ['info']
    const { event } = createEvent()
    expect(await new DouYin(event, idData()).DouyinHandler(idData())).toBe(true)
    if (cookie) {
      expect(runtime.api.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
        aweme_id: WORK_ID,
        detail_source: 'app',
        detail_profile: 'default'
      })
      expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    } else {
      expect(runtime.api.web.guest.webCookieWork).toHaveBeenCalledExactlyOnceWith({
        aweme_id: WORK_ID,
        detail_source: 'app',
        detail_profile: 'default',
        fallback_to_web: true
      })
      expect(runtime.api.app.webCookieWork).not.toHaveBeenCalled()
    }
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.app.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
  })

  it('请求级story38只绑定构造时同一作品，另一作品保持账号默认40.7合同', async () => {
    runtime.config.amagi.cookies.douyin = 'offline-account-presence-marker'
    runtime.config.douyin.sendContent = ['info']
    const { event } = createEvent()
    const options: { workDetailProfile: 'story38' } = { workDetailProfile: 'story38' }
    const handler = new DouYin(event, idData(), options)
    expect(await handler.DouyinHandler(idData(OTHER_WORK_ID))).toBe(true)
    expect(runtime.api.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: OTHER_WORK_ID,
      detail_source: 'app',
      detail_profile: 'default'
    })
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.api.app.work).not.toHaveBeenCalled()
  })
})

describe('样例戊显式日常：tools → 原DouYinHandler → 实际SDK → 离线HTTP适配器', () => {
  it('使用历史JSON结构与实际SDK生成38.7请求，仅一次且无评论/媒体网络', async () => {
    const { createClient } = await import('amagi/client/createClient')
    const requests: import('axios').InternalAxiosRequestConfig[] = []
    const cookie = 'sessionid=offline-account-marker'
    const awemeId = '1000000000000000208'
    runtime.config.amagi.cookies.douyin = cookie
    runtime.config.douyin.sendContent = ['info', 'comment']
    const detail = structuredClone(STORY_HISTORY_DETAIL)
    const client = createClient({
      douyin: { web: { cookie } },
      request: {
        adapter: async (config) => {
          requests.push(config)
          return { status: 200, statusText: 'OK', config, headers: {}, data: { status_code: 0, aweme_detail: detail } }
        }
      }
    })
    runtime.api.app.webCookieWork.mockImplementation(client.douyin.app.webCookieWork)
    const { event, reply } = createEvent()
    event.msg = '#日常解析 https://www.douyin.com/video/' + awemeId
    const handler = vi.spyOn(DouYin.prototype, 'DouyinHandler')
    await runOriginalCommand(event)
    expect(handler).toHaveBeenCalledExactlyOnceWith(idData(awemeId))
    expect(requests).toHaveLength(1)
    const request = requests[0]
    const url = new URL(request.url!)
    expect(url.origin + url.pathname).toBe('https://aweme.snssdk.com/aweme/v1/aweme/detail/')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      aweme_id: awemeId,
      aid: '1128',
      app_name: 'aweme',
      version_code: '380700',
      version_name: '38.7.0',
      device_platform: 'android',
      os: 'android',
      os_version: '13',
      channel: 'googleplay',
      device_type: 'SM-G998B',
      device_brand: 'samsung',
      language: 'zh',
      region: 'CN'
    })
    expect(request.headers.get('User-Agent')).toBe(
      'com.ss.android.ugc.aweme/380700 (Linux; U; Android 13; zh_CN; SM-G998B; Build/TP1A.220624.014)'
    )
    expect(request.headers.get('Cookie')).toBe(cookie)
    expect(request.headers.get('Referer')).toBeUndefined()
    expect(request.headers.get('Origin')).toBeUndefined()
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          aweme_id: awemeId,
          author: expect.objectContaining({ nickname: '样例戊Fixture' }),
          is_story: 1,
          is_25_story: 1,
          video: expect.objectContaining({ duration: 10145 })
        }),
        dynamicTypeLabel: '视频作品'
      })
    )
    expect(reply).toHaveBeenCalledWith(WORK_IMAGE)
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.api.web.emojis).not.toHaveBeenCalled()
    expect(runtime.network).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
    expectNoReplies()
  })

  it('实际SDK收到HTTP200原文0B：沿完整入口保留EMPTY_RESPONSE/HTTP200且不重放', async () => {
    const { createClient } = await import('amagi/client/createClient')
    const awemeId = '1000000000000000208'
    const cookie = 'sessionid=offline-account-marker'
    runtime.config.amagi.cookies.douyin = cookie
    let requests = 0
    const client = createClient({
      douyin: { web: { cookie } },
      request: {
        adapter: async (config) => {
          requests++
          return { status: 200, statusText: 'OK', config, headers: { 'content-length': '0' }, data: '' }
        }
      }
    })
    runtime.api.app.webCookieWork.mockImplementation(client.douyin.app.webCookieWork)
    const { event, reply } = createEvent()
    event.msg = '#日常解析 https://www.douyin.com/video/' + awemeId
    await expect(runOriginalCommand(event)).rejects.toMatchObject({ amagiCode: 'EMPTY_RESPONSE', httpStatus: 200 })
    expect(requests).toBe(1)
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    expect(runtime.renderWorkImage).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalled()
  })
})

describe('账号普通入口App主源的成功与停止边界', () => {
  it('普通账号详情空体不降网页或新游客，也不发评论或媒体', async () => {
    runtime.config.amagi.cookies.douyin = 'offline-account-presence-marker'
    const failure: AmagiFailure = { ...emptyResponse(), meta: meta('douyin.appWebCookieWork') }
    runtime.api.app.webCookieWork.mockResolvedValue(failure)
    const { event, reply } = createEvent()
    await expect(new DouYin(event, idData()).DouyinHandler(idData())).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE',
      httpStatus: 200
    })
    expect(runtime.api.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: WORK_ID,
      detail_source: 'app',
      detail_profile: 'default'
    })
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.work).not.toHaveBeenCalled()
    for (const api of [runtime.api.web, runtime.api.web.guest, runtime.api.app]) expect(api.comments).not.toHaveBeenCalled()
    expect(runtime.renderWorkImage).not.toHaveBeenCalled()
    expect(runtime.downloadFile).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalled()
  })
  it('账号默认文章沿实际SDK只请求一次App详情，正文和发布地传到海报', async () => {
    const { createClient } = await import('amagi/client/createClient')
    const awemeId = '1000000000000000212'
    const cookie = 'sessionid=offline-article-account'
    runtime.config.amagi.cookies.douyin = cookie
    runtime.config.douyin.sendContent = ['info']
    const markdown = '# 离线文章正文\n\n用ABC的示例说明，如何展示XY图文。'
    const detail = workFixture(awemeId, {
      aweme_type: 163,
      images: [],
      city: '460200',
      region: 'CN',
      ip_attribution: '海南',
      article_info: {
        article_title: '用abc的示例说明了，如何展示xy图文',
        article_content: JSON.stringify({ markdown, long_article_abstract: '摘要' }),
        fe_data: '{}'
      }
    })
    const requests: import('axios').InternalAxiosRequestConfig[] = []
    const client = createClient({
      douyin: { web: { cookie } },
      request: {
        adapter: async (config) => {
          requests.push(config)
          return { status: 200, statusText: 'OK', config, headers: {}, data: { status_code: 0, aweme_detail: detail } }
        }
      }
    })
    runtime.api.app.webCookieWork.mockImplementation(client.douyin.app.webCookieWork)
    const { event } = createEvent()
    const handler = new DouYin(event, idData(awemeId))
    expect(await handler.DouyinHandler(idData(awemeId))).toBe(true)
    expect(requests).toHaveLength(1)
    const url = new URL(requests[0].url!)
    expect(url.origin + url.pathname).toBe('https://aweme.snssdk.com/aweme/v1/aweme/detail/')
    expect(url.searchParams.get('aweme_id')).toBe(awemeId)
    expect(url.searchParams.get('version_code')).toBe('400700')
    expect(requests[0].headers.get('Cookie')).toBe(cookie)
    expect(handler.workType).toBe('article')
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          aweme_id: awemeId,
          aweme_type: 163,
          article_info: detail.article_info,
          publication_source: 'web-app',
          publication: expect.objectContaining({
            detail_source: 'web-app',
            raw: expect.objectContaining({ city: '460200', ip_attribution: '海南' })
          })
        })
      })
    )
    expect(runtime.api.web.work).not.toHaveBeenCalled()
    expect(runtime.api.web.guest.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.api.app.work).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
  })
})
