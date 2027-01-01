import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { AmagiSuccess } from '@ikenxuan/amagi'
import type { Message } from 'node-karin'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { configurePublicationDataDirectory } from '@/platform/douyin/publication'
import type { DouyinIdData } from '@/types'
import type { douyinPushItem } from '@/types/config/pushlist'

const runtime = vi.hoisted(() => {
  const web = {
    work: vi.fn(),
    comments: vi.fn(),
    userProfile: vi.fn(),
    emojis: vi.fn(),
    danmaku: vi.fn(),
    userWorks: vi.fn(),
    userLikes: vi.fn(),
    userRecommendations: vi.fn(),
    mixWorks: vi.fn(),
    music: vi.fn(),
    liveRoom: vi.fn(),
    search: vi.fn()
  }
  const app = {
    work: vi.fn(),
    webCookieWork: vi.fn(),
    comments: vi.fn(),
    appFetchCommentReplies: vi.fn()
  }
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    mark: vi.fn(),
    blue: (value: unknown) => String(value),
    cyan: (value: unknown) => String(value),
    yellow: (value: unknown) => String(value),
    green: (value: unknown) => String(value),
    magenta: (value: unknown) => String(value)
  }
  return {
    web,
    app,
    logger,
    client: { douyin: { web: { ...web, guest: { ...web, webCookieWork: web.work } }, app } },
    config: {
      app: { parseTip: false, removeCache: true },
      amagi: { cookies: { douyin: '' } },
      laboratory: { douyinApp: { dailyWork: false, appComments: false, commandParse: false, imageStickerOverlay: false, signUrl: '' } },
      douyin: {
        numcomment: 3,
        sendContent: [] as string[],
        burnDanmaku: false,
        videoCodec: 'h265' as 'h264' | 'h265' | 'av1',
        videoInfoMode: 'image',
        displayContent: ['cover'],
        push: { parsedynamic: false, shareType: 'web' },
        commentImageCollection: false
      },
      pushlist: { douyin: [] as douyinPushItem[] }
    },
    render: vi.fn(),
    processImageUrl: vi.fn(),
    renderWorkImage: vi.fn(),
    parseComments: vi.fn(),
    downloadFile: vi.fn(),
    downloadVideo: vi.fn(),
    uploadFile: vi.fn(),
    burnDanmaku: vi.fn(),
    getDouyinID: vi.fn(),
    getLongLink: vi.fn(),
    sendMsg: vi.fn(),
    getBot: vi.fn(),
    contactGroup: vi.fn(),
    modify: vi.fn(),
    processors: { post: vi.fn(), favorite: vi.fn(), recommend: vi.fn() },
    db: { syncConfigSubscriptions: vi.fn(), getGroupSubscriptions: vi.fn(), shouldFilter: vi.fn(), addAwemeCache: vi.fn() },
    cleanOldDynamicCache: vi.fn(),
    sendCommentImages: vi.fn(),
    segment: { record: vi.fn((file: string, cache: boolean) => ({ type: 'record', file, cache })) },
    selectionTimeout: vi.fn()
  }
})

const utils = vi.hoisted(() => ({
  Base: class {
    e: Message
    headers = {}
    constructor(e: Message) {
      this.e = e
    }
    get amagi() {
      return runtime.client
    }
  },
  baseHeaders: {},
  Common: {
    tempDri: { video: 'D:/test/video/', images: 'D:/test/images/' },
    removeFile: vi.fn(async () => true)
  },
  Count: (value: number) => String(value),
  Render: runtime.render,
  processImageUrl: runtime.processImageUrl,
  downloadFile: runtime.downloadFile,
  downloadVideo: runtime.downloadVideo,
  uploadFile: runtime.uploadFile,
  Networks: class {
    url: string
    constructor(options: { url: string }) {
      this.url = options.url
    }
    getLongLink = () => runtime.getLongLink(this.url)
  },
  cleanOldDynamicCache: runtime.cleanOldDynamicCache,
  douyinDB: runtime.db
}))

vi.mock('@/module', () => utils)
vi.mock('@/module/utils', () => utils)
vi.mock('@/module/utils/config/Config', () => ({ Config: { ...runtime.config, Modify: runtime.modify } }))
vi.mock('@/module/utils/runtime/logger', () => ({
  logger: runtime.logger
}))
vi.mock('node-karin', () => ({
  default: {
    ctx: async () => undefined,
    getAllBotID: () => ['bot-1'],
    getBot: runtime.getBot,
    contactGroup: runtime.contactGroup,
    sendMsg: runtime.sendMsg
  },
  common: { sleep: async () => undefined, makeForward: (elements: unknown[]) => elements },
  segment: { ...runtime.segment, image: (file: string) => ({ type: 'image', file }), text: (text: string) => ({ type: 'text', text }) },
  mkdirSync: vi.fn()
}))
vi.mock('@/module/utils/common/EmojiReaction', () => ({ createEmojiReactionFlow: vi.fn(), settleEmojiReaction: vi.fn() }))
vi.mock('@/module/utils/common/EpisodeSelection', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/module/utils/common/EpisodeSelection')>()),
  EPISODE_SELECTION_PAGE_SIZE: 8,
  EPISODE_SELECTION_TTL_SECONDS: 110,
  notifyEpisodeSelectionTimeout: runtime.selectionTimeout
}))
vi.mock('@/platform/douyin/content/comments', () => ({
  douyinComments: runtime.parseComments,
  sendDouyinCommentImages: runtime.sendCommentImages
}))
vi.mock('@/platform/douyin', async () => {
  const { buildDouyinPlayUrl, selectDouyinVideoSource } = await import('@/platform/douyin/content/videoQuality')
  return {
    douyinComments: runtime.parseComments,
    sendDouyinCommentImages: runtime.sendCommentImages,
    getDouyinID: runtime.getDouyinID,
    buildDouyinPlayUrl,
    selectDouyinVideoSource
  }
})
vi.mock('@/platform/douyin/content/videoQuality', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/platform/douyin/content/videoQuality')>()),
  buildDouyinPlayUrl: (address: { url_list: string[] }) => address.url_list[0]
}))
vi.mock('@/platform/douyin/share/shortUrl', () => ({ toDouyinShortUrl: async (target: string) => target }))
vi.mock('@/platform/douyin/getID', () => ({ getDouyinID: runtime.getDouyinID }))
vi.mock('@/platform/douyin/content/danmaku', () => ({ burnDouyinDanmaku: runtime.burnDanmaku }))
vi.mock('@/platform/douyin/push/post', () => ({ processPostList: runtime.processors.post }))
vi.mock('@/platform/douyin/push/favorite', () => ({ processFavoriteList: runtime.processors.favorite }))
vi.mock('@/platform/douyin/push/recommend', () => ({ processRecommendList: runtime.processors.recommend }))
vi.mock('@/platform/douyin/push/live', () => ({ processLiveStream: vi.fn() }))
vi.mock('@/platform/douyin/push/render', () => ({
  renderWorkImage: runtime.renderWorkImage,
  renderFavoriteImage: vi.fn(),
  renderRecommendImage: vi.fn(),
  renderLiveImage: vi.fn()
}))

vi.mock('@/module/db', () => ({ douyinDB: runtime.db, cleanOldDynamicCache: runtime.cleanOldDynamicCache }))
vi.mock('@/module/utils/common/Base', () => ({
  Base: utils.Base,
  downloadFile: utils.downloadFile,
  downloadVideo: utils.downloadVideo,
  uploadFile: utils.uploadFile,
  fileInfo: vi.fn()
}))
vi.mock('@/module/utils/common/Common', () => ({ Common: utils.Common, Count: utils.Count }))
vi.mock('@/module/utils/media/FFmpeg', () => ({ loopVideoWithTransition: vi.fn(), fixM4sFile: vi.fn(), mergeVideoAudio: vi.fn() }))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processLocalImageFile: vi.fn(), processImageUrl: utils.processImageUrl }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))
vi.mock('@/module/utils/Network', () => ({
  Networks: utils.Networks,
  baseHeaders: utils.baseHeaders,
  extractTotalBytesFromHeaders: vi.fn()
}))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))

import { DouYin } from '@/platform/douyin/douyin'
import { DouYinpush } from '@/platform/douyin/push'

const success = <T>(endpoint: string, data: T): AmagiSuccess<T> => ({
  success: true,
  message: '获取成功',
  data,
  meta: { requestId: 'consumer-test', clientId: 'test', platform: 'douyin', endpoint, durationMs: 1, attempts: 1 }
})

const image = { type: 'image', file: 'base64://aW1hZ2U=' }
const testWebCookie = 'fixture-web-cookie'
const profile = {
  user: {
    sec_uid: 'author-1',
    nickname: '作者',
    unique_id: 'author',
    short_id: '001',
    avatar_larger: { url_list: ['https://example.test/avatar.png'] },
    cover_and_head_image_info: { profile_cover_list: [] },
    signature: '简介',
    follower_count: 12,
    following_count: 4,
    total_favorited: 25,
    live_status: 0
  }
}
const videoWork = {
  aweme_id: 'aweme-1',
  aweme_type: 0,
  is_slides: false,
  desc: '视频简介',
  preview_title: '视频标题',
  share_url: 'https://www.douyin.com/video/aweme-1',
  create_time: 1700000000,
  region: 'CN',
  music: null,
  images: null,
  author: { sec_uid: 'author-1', nickname: '作者', avatar_thumb: { url_list: ['https://example.test/avatar.png'] } },
  statistics: { digg_count: 3, comment_count: 4, share_count: 5, collect_count: 6, recommend_count: 0 },
  video: {
    duration: 2000,
    bit_rate: [{ FPS: 30, play_addr: { width: 1920, height: 1080, data_size: 1024, url_list: ['https://example.test/video.mp4'] } }]
  }
}

const createEvent = () => {
  const reply = vi.fn(async (_message: unknown) => ({ messageId: 'message-1' }))
  const sendForwardMsg = vi.fn(async (..._args: unknown[]) => undefined)
  const event = {
    reply,
    selfId: 'bot-1',
    groupId: 'group-1',
    contact: { scene: 'group', peer: 'group-1' },
    bot: {
      adapter: { protocol: 'onebot' },
      account: { selfId: 'bot-1', name: '测试机器人' },
      getGroupInfo: async () => ({ groupId: 'group-1', groupName: '测试群', avatar: 'https://example.test/group.png' }),
      sendForwardMsg
    }
  } as unknown as Message
  return { event, reply, sendForwardMsg }
}

const subscription = (pushTypes: Array<'post' | 'favorite' | 'recommend'> = ['post']): douyinPushItem => ({
  sec_uid: 'author-1',
  short_id: 'author',
  remark: '作者',
  group_id: ['group-1:bot-1'],
  switch: true,
  pushTypes
})

const publicationDirectory = fs.mkdtempSync(join(tmpdir(), 'kkk-video-publication-'))
beforeAll(() => {
  fs.writeFileSync(
    join(publicationDirectory, 'geonames-publish-countries.json'),
    JSON.stringify({ JP: { name_en: 'Japan', iso3: 'JPN', geoname_id: '1000001' } })
  )
  fs.writeFileSync(join(publicationDirectory, 'cn-publish-locations.json'), '{}')
  configurePublicationDataDirectory(publicationDirectory)
})
afterAll(() => fs.rmSync(publicationDirectory, { recursive: true, force: true }))

beforeEach(() => {
  vi.clearAllMocks()
  runtime.web.work.mockReset()
  runtime.app.webCookieWork.mockReset()
  runtime.config.amagi.cookies.douyin = ''
  runtime.config.douyin.sendContent = []
  runtime.config.douyin.videoInfoMode = 'image'
  runtime.config.douyin.displayContent = ['cover']
  runtime.config.douyin.burnDanmaku = false
  runtime.config.douyin.videoCodec = 'h265'
  runtime.config.douyin.commentImageCollection = false
  runtime.config.laboratory.douyinApp.dailyWork = false
  runtime.config.laboratory.douyinApp.appComments = false
  runtime.config.laboratory.douyinApp.imageStickerOverlay = false
  runtime.config.laboratory.douyinApp.signUrl = ''
  runtime.config.pushlist.douyin = []
  runtime.web.work.mockImplementation(async ({ aweme_id }: { aweme_id: string }) =>
    success('douyin.parseWork', { aweme_detail: { ...videoWork, aweme_id } })
  )
  runtime.web.comments.mockResolvedValue(success('douyin.comments', { comments: [], total: 0 }))
  runtime.app.work.mockResolvedValue(success('douyin.appParseWork', { aweme_detail: videoWork }))
  runtime.app.comments.mockResolvedValue(success('douyin.appComments', { comments: [], total: 0 }))
  runtime.web.userProfile.mockResolvedValue(success('douyin.userProfile', profile))
  runtime.web.emojis.mockResolvedValue(success('douyin.emojiList', { emoji_list: [] }))
  runtime.web.danmaku.mockResolvedValue(success('douyin.danmakuList', { danmaku_list: [] }))
  runtime.web.mixWorks.mockResolvedValue(success('douyin.mixAweme', { aweme_list: [] }))
  runtime.web.music.mockResolvedValue(success('douyin.musicInfo', { music_info: null }))
  for (const method of ['userWorks', 'userLikes', 'userRecommendations'] as const) {
    runtime.web[method].mockResolvedValue(success('douyin.userVideoList', { aweme_list: [] }))
  }
  for (const processor of Object.values(runtime.processors)) processor.mockResolvedValue([])
  runtime.render.mockResolvedValue([image])
  runtime.processImageUrl.mockImplementation(async (url: string) => url)
  runtime.renderWorkImage.mockResolvedValue([image])
  runtime.parseComments.mockResolvedValue({ CommentsData: [], image_url: [], image_media: [] })
  runtime.downloadFile.mockResolvedValue({})
  runtime.downloadVideo.mockResolvedValue(undefined)
  runtime.uploadFile.mockResolvedValue(true)
  runtime.getDouyinID.mockResolvedValue({ type: 'one_work' })
  runtime.getLongLink.mockImplementation(async (url: string) => url)
  runtime.sendMsg.mockResolvedValue({ message_id: 'push-message-1' })
  runtime.contactGroup.mockReturnValue({ scene: 'group', peer: 'group-1' })
  runtime.getBot.mockReturnValue(undefined)
  runtime.burnDanmaku.mockResolvedValue(false)
  runtime.modify.mockResolvedValue(undefined)
  runtime.cleanOldDynamicCache.mockResolvedValue(0)
  runtime.db.getGroupSubscriptions.mockResolvedValue([])
  runtime.db.shouldFilter.mockResolvedValue(false)
  runtime.db.addAwemeCache.mockResolvedValue(undefined)
})

describe('抖音主解析消费者的 v7 Web API', () => {
  it.each(['image', 'text'])('同作品补媒体不丢发布地，普通视频 %s 信息使用作品字段', async (mode) => {
    runtime.config.douyin.sendContent = ['info', 'video']
    runtime.config.douyin.videoInfoMode = mode
    runtime.config.douyin.displayContent = ['title']
    runtime.web.work.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: {
          ...videoWork,
          desc: '实况拍摄的普通视频',
          region: 'JP',
          city: '1850147',
          ip_attribution: 'IP属地：日本',
          author: { ...videoWork.author, ip_location: '美国' },
          poi_info: { city: '杭州市' },
          video: { ...videoWork.video, play_addr: videoWork.video.bit_rate[0].play_addr }
        }
      })
    )
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)
    if (mode === 'image') {
      expect(runtime.renderWorkImage).toHaveBeenCalledWith(
        expect.objectContaining({
          Detail_Data: expect.objectContaining({
            aweme_type: 0,
            region: 'JP',
            city: '1850147',
            ip_attribution: 'IP属地：日本',
            publication_source: 'web-app',
            publication: expect.objectContaining({ detail_source: 'web-app', publish_location: '日本', ip_location: '日本' })
          })
        })
      )
    } else {
      expect(reply).toHaveBeenCalledWith([{ type: 'text', text: '\n📺 标题: 实况拍摄的普通视频\n发布地: 日本（仅国家/地区）\n' }])
    }
    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: 'https://example.test/video.mp4' }),
      expect.anything()
    )
    expect(runtime.app.work).not.toHaveBeenCalled()
  })

  it('文案提到实况的普通视频在文字信息中显示作品发布地', async () => {
    runtime.config.douyin.sendContent = ['info', 'video']
    runtime.config.douyin.videoInfoMode = 'text'
    runtime.config.douyin.displayContent = ['stats', 'author', 'title']
    runtime.web.work.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: { ...videoWork, desc: '实况拍摄的普通视频', region: 'JP', author: { ...videoWork.author, ip_location: '美国' } }
      })
    )
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)
    expect(reply).toHaveBeenCalledWith([
      expect.objectContaining({ type: 'text', text: '\n📺 标题: 实况拍摄的普通视频\n发布地: 日本（仅国家/地区）\n' }),
      expect.objectContaining({ type: 'text', text: expect.stringContaining('作者: 作者') }),
      expect.objectContaining({ type: 'text', text: expect.stringContaining('3') })
    ])
    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: 'https://example.test/video.mp4' }),
      expect.anything()
    )
  })

  it('视频没有作品地区字段时文字信息不借用作者 IP 或 POI', async () => {
    runtime.config.douyin.sendContent = ['info']
    runtime.config.douyin.videoInfoMode = 'text'
    runtime.config.douyin.displayContent = ['title']
    runtime.web.work.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: {
          ...videoWork,
          region: undefined,
          author: { ...videoWork.author, ip_location: '美国' },
          poi_info: { city: '杭州市' }
        }
      })
    )
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)
    expect(reply).toHaveBeenCalledWith([{ type: 'text', text: '\n📺 标题: 视频简介\n' }])
  })

  it('关闭标题时视频文字信息不额外发送发布地', async () => {
    runtime.config.douyin.sendContent = ['info']
    runtime.config.douyin.videoInfoMode = 'text'
    runtime.config.douyin.displayContent = ['author']
    runtime.web.work.mockResolvedValue(success('douyin.parseWork', { aweme_detail: { ...videoWork, region: 'JP' } }))
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)
    expect(reply).toHaveBeenCalledWith([{ type: 'text', text: '\n👤 作者: 作者\n' }])
  })

  it('Web-App 只有播放地址、同来源 Web 补媒体失败时仍能发送视频', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.douyin.sendContent = ['video']
    runtime.web.work
      .mockResolvedValueOnce(
        success('douyin.parseWork', {
          aweme_detail: {
            ...videoWork,
            video: { duration: 2000, play_addr: { ...videoWork.video.bit_rate[0].play_addr, uri: 'video-id' } }
          }
        })
      )
      .mockRejectedValueOnce(Object.assign(new Error('未返回详情'), { amagiCode: 'NOT_FOUND' }))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)
    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: 'https://example.test/video.mp4' }),
      expect.anything()
    )
    expect(runtime.app.work).not.toHaveBeenCalled()
  })

  it('日常解析保留 Web-App 日常标记，同来源 Web 补充视频码率', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.douyin.sendContent = ['info', 'video']
    runtime.web.work
      .mockResolvedValueOnce(
        success('douyin.parseWork', {
          aweme_detail: {
            ...videoWork,
            is_story: 1,
            ip_attribution: '上海',
            video: { ...videoWork.video, duration: 2000, play_addr: videoWork.video.bit_rate[0].play_addr }
          }
        })
      )
      .mockResolvedValueOnce(success('douyin.parseWork', { aweme_detail: videoWork }))
    runtime.app.work.mockRejectedValue(new Error('App 签名服务离线'))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: 'https://example.test/video.mp4' }),
      expect.anything()
    )
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({ is_story: 1, ip_attribution: '上海' })
      })
    )
    expect(runtime.web.work).toHaveBeenCalledTimes(1)
    expect(runtime.web.work).toHaveBeenCalledExactlyOnceWith({
      aweme_id: 'aweme-1',
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.web.work).not.toHaveBeenNthCalledWith(2, { aweme_id: 'aweme-1' })
    expect(runtime.app.work).not.toHaveBeenCalled()
  })

  it('账号 Web-App 图集贴字无需 App 签名即可交付合成图片', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    runtime.config.laboratory.douyinApp.signUrl = ''
    runtime.config.amagi.cookies.douyin = testWebCookie
    const photo = 'https://example.test/web-sticker.jpg'
    runtime.app.webCookieWork.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_type: 68,
          images: [{ clip_type: 2, width: 1080, height: 1920, url_list: [photo] }],
          interaction_stickers: [
            { image_index: 0, track_info: '[{"x":0.1,"y":0.2,"w":0.3,"h":0.05}]', tag_interaction: { title: 'Web 贴字' } }
          ]
        }
      })
    )
    runtime.app.work.mockRejectedValue(new Error('未配置 App 签名'))
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.render).toHaveBeenCalledWith(
      event,
      'douyin/image-sticker',
      expect.objectContaining({
        image: photo,
        stickers: [expect.objectContaining({ text: 'Web 贴字' })]
      })
    )
    expect(reply).toHaveBeenCalledWith([image])
    expect(runtime.app.work).not.toHaveBeenCalled()
  })

  it('账号 Web-App 只返回 ByteVC2 画质档时，下载地址和卡片使用同一个 H.264 备用流', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.amagi.cookies.douyin = testWebCookie
    runtime.config.douyin.sendContent = ['info', 'video']
    const h264 = {
      uri: 'video-id',
      url_key: 'video-id_h264_720p_280794',
      url_list: ['https://example.test/720p.mp4'],
      data_size: 704337,
      width: 720,
      height: 1418
    }
    const work = {
      ...videoWork,
      aweme_id: '1000000000000000001',
      video: {
        ...videoWork.video,
        bit_rate: [
          {
            format: 'mp4',
            is_bytevc1: 2,
            is_h265: 2,
            video_extra: '{"definition":"540p"}',
            play_addr: { ...videoWork.video.bit_rate[0].play_addr, url_key: 'video-id_bytevc2_540p_120212' }
          }
        ],
        play_addr_h264: h264
      }
    }
    runtime.app.webCookieWork.mockResolvedValue(success('douyin.appParseWork', { aweme_detail: work }))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: '1000000000000000001' }

    await new DouYin(event, data).DouyinHandler(data)

    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: h264.url_list[0] }),
      expect.not.objectContaining({ forceH264: true })
    )
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({
        videoSource: expect.objectContaining({ play_addr: expect.objectContaining(h264) }),
        shareLink: h264.url_list[0]
      })
    )
  })

  it('ByteVC2 没有 H.264 备用流时改用 play_addr_265 并走 ByteVC1 兼容性转码', async () => {
    runtime.config.douyin.sendContent = ['video']
    const bytevc1Fallback = {
      data_size: 303611,
      file_cs: 'bytevc1-checksum',
      file_hash: 'bytevc1-hash',
      height: 1134,
      uri: 'video-id-bytevc1',
      url_key: 'video-id_bytevc1_540p_121038',
      url_list: ['https://example.test/bytevc1-fallback.mp4'],
      width: 576
    }
    const bytevc2Work = {
      ...videoWork,
      aweme_id: 'bytevc2-without-h264',
      video: {
        ...videoWork.video,
        bit_rate: [
          {
            ...videoWork.video.bit_rate[0],
            is_bytevc1: 2,
            is_h265: 2,
            video_extra: '{"definition":"540p","v_gear_id":"aweme/bvc2_test_high"}',
            play_addr: { ...videoWork.video.bit_rate[0].play_addr, url_key: 'video-id_bytevc2_540p_120212' }
          }
        ],
        play_addr_h264: undefined,
        play_addr_265: bytevc1Fallback
      }
    }
    runtime.web.work.mockResolvedValue(success('douyin.parseWork', { aweme_detail: bytevc2Work }))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'bytevc2-without-h264' }

    await expect(new DouYin(event, data).DouyinHandler(data)).resolves.toBe(true)

    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: bytevc1Fallback.url_list[0] }),
      expect.objectContaining({ forceH264: true })
    )
  })

  it('ByteVC1 普通发送将兼容性转码标记传给上传流程', async () => {
    runtime.config.douyin.sendContent = ['video']
    const bytevc1Work = {
      ...videoWork,
      aweme_id: 'bytevc1-work',
      video: {
        ...videoWork.video,
        bit_rate: [{ ...videoWork.video.bit_rate[0], is_bytevc1: 1 }]
      }
    }
    runtime.web.work.mockResolvedValue(success('douyin.parseWork', { aweme_detail: bytevc1Work }))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'bytevc1-work' }

    await new DouYin(event, data).DouyinHandler(data)

    expect(runtime.logger.debug).toHaveBeenCalledWith(expect.stringContaining('检测到 ByteVC1'))
    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: 'https://example.test/video.mp4' }),
      expect.objectContaining({ forceH264: true })
    )
  })

  it('普通视频来源不要求兼容性转码', async () => {
    runtime.config.douyin.sendContent = ['video']
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'h264-work' }

    await new DouYin(event, data).DouyinHandler(data)

    expect(runtime.downloadVideo).toHaveBeenCalledWith(event, expect.any(Object), expect.not.objectContaining({ forceH264: true }))
  })

  it('ByteVC1 弹幕烧录使用 H.264，失败后保留源文件并尝试兼容性发送', async () => {
    runtime.config.douyin.sendContent = ['video']
    runtime.config.douyin.burnDanmaku = true
    runtime.web.work.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_id: 'bytevc1-burn-failure',
          video: { ...videoWork.video, bit_rate: [{ ...videoWork.video.bit_rate[0], is_bytevc1: 1 }] }
        }
      })
    )
    runtime.web.danmaku.mockResolvedValue(
      success('douyin.danmakuList', { danmaku_list: [{ danmaku_id: 'dm-1', text: '弹幕', offset_time: 0 }] })
    )
    runtime.downloadFile.mockResolvedValue({ filepath: 'D:/test/video/source.mp4', totalBytes: 1048576 })
    runtime.burnDanmaku.mockResolvedValue(false)
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'bytevc1-burn-failure' }

    await new DouYin(event, data).DouyinHandler(data)

    expect(runtime.burnDanmaku).toHaveBeenCalledWith(
      'D:/test/video/source.mp4',
      expect.any(Array),
      expect.stringMatching(/Douyin_Result_\d+\.mp4$/),
      expect.objectContaining({ videoCodec: 'h264', audioCodec: 'aac-lc' })
    )
    expect(runtime.uploadFile).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ filepath: 'D:/test/video/source.mp4', totalBytes: 1 }),
      '',
      { forceH264: true }
    )
  })

  it('ByteVC1 弹幕烧录异常时仍回退发送原视频', async () => {
    runtime.config.douyin.sendContent = ['video']
    runtime.config.douyin.burnDanmaku = true
    runtime.web.work.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_id: 'bytevc1-burn-exception',
          video: { ...videoWork.video, bit_rate: [{ ...videoWork.video.bit_rate[0], is_bytevc1: 1 }] }
        }
      })
    )
    runtime.web.danmaku.mockResolvedValue(
      success('douyin.danmakuList', { danmaku_list: [{ danmaku_id: 'dm-1', text: '弹幕', offset_time: 0 }] })
    )
    runtime.downloadFile.mockResolvedValue({ filepath: 'D:/test/video/source.mp4', totalBytes: 1048576 })
    runtime.burnDanmaku.mockRejectedValue(new Error('ffmpeg failed'))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'bytevc1-burn-exception' }

    await expect(new DouYin(event, data).DouyinHandler(data)).resolves.toBe(true)

    expect(runtime.uploadFile).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ filepath: 'D:/test/video/source.mp4', totalBytes: 1 }),
      '',
      expect.objectContaining({ forceH264: true })
    )
  })

  it('普通来源的弹幕烧录继续沿用配置编码器', async () => {
    runtime.config.douyin.sendContent = ['video']
    runtime.config.douyin.burnDanmaku = true
    runtime.web.danmaku.mockResolvedValue(
      success('douyin.danmakuList', { danmaku_list: [{ danmaku_id: 'dm-1', text: '弹幕', offset_time: 0 }] })
    )
    runtime.downloadFile.mockResolvedValue({ filepath: 'D:/test/video/source.mp4', totalBytes: 1048576 })
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'h264-burn-failure' }

    await new DouYin(event, data).DouyinHandler(data)

    expect(runtime.burnDanmaku).toHaveBeenCalledWith(
      'D:/test/video/source.mp4',
      expect.any(Array),
      expect.any(String),
      expect.objectContaining({ videoCodec: 'h265' })
    )
    expect(runtime.uploadFile).not.toHaveBeenCalled()
  })

  it('使用 work、comments、userProfile、emojis 和 danmaku，保留参数及响应信封读取', async () => {
    runtime.config.douyin.sendContent = ['info', 'comment', 'video']
    runtime.config.douyin.burnDanmaku = true
    runtime.web.danmaku.mockResolvedValue(
      success('douyin.danmakuList', { danmaku_list: [{ danmaku_id: 'dm-1', text: '弹幕', offset_time: 0 }] })
    )
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-1' }
    const consumer = new DouYin(event, data)

    expect(await consumer.DouyinHandler(data)).toBe(true)

    expect(runtime.web.work).toHaveBeenCalledWith({
      aweme_id: 'aweme-1',
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.web.comments).toHaveBeenCalledWith({ aweme_id: 'aweme-1', number: 3, request_mode: 'web-app', fallback_to_web: true })
    expect(runtime.web.userProfile).toHaveBeenCalledWith({ sec_uid: 'author-1' })
    expect(runtime.web.emojis).toHaveBeenCalledExactlyOnceWith()
    expect(runtime.web.danmaku).toHaveBeenCalledWith({ aweme_id: 'aweme-1', duration: 2000 })
    expect(runtime.parseComments).toHaveBeenCalledWith({ comments: [], total: 0 }, [], {
      app: false,
      requestMode: 'web-app',
      webAppSource: 'web-guest'
    })
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({ Detail_Data: expect.objectContaining({ user_info: profile }) })
    )
    expect(reply).toHaveBeenCalledWith([image])
    expect(reply).toHaveBeenCalledWith('这个作品没有评论 ~')
    expect(consumer.workType).toBe('video')
  })

  it('账号 Web-App 作品信息卡片跳过 HEIC 封面并选用同列表中的可显示备选', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.amagi.cookies.douyin = testWebCookie
    runtime.config.douyin.sendContent = ['info']
    runtime.config.douyin.videoInfoMode = 'text'
    const heicCover = 'https://cdn.example.test/app-cover.heic?biz_tag=aweme_video'
    const jpgCover = 'https://cdn.example.test/app-cover.jpg'
    runtime.app.webCookieWork.mockResolvedValue(
      success('douyin.appParseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_id: 'aweme-heic-cover',
          statistics: { ...videoWork.statistics, recommend_count: 3 },
          video: {
            ...videoWork.video,
            animated_cover: { url_list: [heicCover] },
            cover: { url_list: [heicCover, jpgCover] },
            origin_cover: { url_list: [heicCover, jpgCover] }
          }
        }
      })
    )
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-heic-cover' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.processImageUrl).toHaveBeenCalledWith(jpgCover, videoWork.desc)
    expect(runtime.processImageUrl).not.toHaveBeenCalledWith(heicCover, videoWork.desc)
  })

  const stickerTrack = (x: number, y: number) =>
    JSON.stringify([
      {
        checked_position: false,
        global_width: 720,
        global_height: 1446,
        global_x: x,
        global_y: y,
        global_w: 0.25,
        global_h: 0.03,
        x,
        y,
        w: 0.25,
        h: 0.03,
        r: 0,
        s: 1,
        p: -1
      }
    ])

  it('开启贴字合成时，按图片坐标调用 KTR 模板并只转发合成图片', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    const firstImageUrl = 'https://example.test/image-1.jpg'
    const secondImageUrl = 'https://example.test/image-2.jpg'
    runtime.web.work.mockResolvedValue(
      success('douyin.appParseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_id: '1000000000000000002',
          aweme_type: 68,
          is_slides: false,
          preview_title: '贴字图集',
          images: [
            { clip_type: 2, width: 1440, height: 1918, url_list: [firstImageUrl] },
            { clip_type: 2, width: 1440, height: 2890, url_list: [secondImageUrl] }
          ],
          interaction_stickers: [
            {
              image_index: 0,
              track_info: stickerTrack(0.1, 0.2),
              tag_interaction: { title: '第一张贴字', custom_tag: { name: '第一张贴字' } }
            },
            {
              image_index: 1,
              track_info: stickerTrack(0.3, 0.4),
              tag_interaction: { title: '第二张贴字', custom_tag: { name: '第二张贴字' } }
            }
          ]
        }
      })
    )
    runtime.processImageUrl.mockImplementation(async (url: string) => url)
    const { event, sendForwardMsg } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: '1000000000000000002' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.render).toHaveBeenNthCalledWith(
      1,
      event,
      'douyin/image-sticker',
      expect.objectContaining({
        image: firstImageUrl,
        width: 1440,
        height: 1918,
        stickers: [expect.objectContaining({ text: '第一张贴字', x: 0.1, y: 0.2 })]
      })
    )
    expect(runtime.render).toHaveBeenNthCalledWith(
      2,
      event,
      'douyin/image-sticker',
      expect.objectContaining({
        image: secondImageUrl,
        width: 1440,
        height: 2890,
        stickers: [expect.objectContaining({ text: '第二张贴字', x: 0.3, y: 0.4 })]
      })
    )
    expect(sendForwardMsg).toHaveBeenCalledOnce()
    expect(sendForwardMsg.mock.calls[0]?.[1]).toEqual([[image], [image]])
    expect(JSON.stringify(sendForwardMsg.mock.calls[0]?.[1])).not.toContain('图上文字')
  })

  const mockStickerlessWebAlbum = () => {
    const detail = {
      ...videoWork,
      aweme_id: '1000000000000000003',
      aweme_type: 68,
      preview_title: '贴字图集',
      images: [
        { uri: 'image-1', clip_type: 2, width: 1440, height: 1918, url_list: ['https://example.test/web-1.jpg'] },
        { uri: 'image-2', clip_type: 2, width: 1440, height: 2890, url_list: ['https://example.test/web-2.jpg'] }
      ],
      interaction_stickers: null
    }
    runtime.web.work.mockResolvedValue(success('douyin.parseWork', { aweme_detail: detail }))
    return detail
  }

  it('Web-App 图集只合成第二张贴字，保留图片尺寸、地址与顺序', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    runtime.config.laboratory.douyinApp.signUrl = 'https://example.test/sign'
    runtime.config.amagi.cookies.douyin = testWebCookie
    const detail = mockStickerlessWebAlbum()
    const [firstImage, secondImage] = detail.images
    runtime.app.webCookieWork.mockResolvedValue(
      success('douyin.appParseWork', {
        aweme_detail: {
          ...detail,
          interaction_stickers: [{ image_index: 1, track_info: stickerTrack(0.3, 0.4), tag_interaction: { title: '第二张贴字' } }]
        }
      })
    )
    const { event, sendForwardMsg } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: detail.aweme_id }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.app.webCookieWork).toHaveBeenCalledExactlyOnceWith({
      aweme_id: detail.aweme_id,
      detail_source: 'app',
      detail_profile: 'default'
    })
    expect(runtime.web.work).not.toHaveBeenCalled()
    expect(runtime.app.work).not.toHaveBeenCalled()
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/image-sticker',
      expect.objectContaining({
        image: secondImage.url_list[0],
        width: secondImage.width,
        height: secondImage.height,
        stickers: [expect.objectContaining({ text: '第二张贴字', x: 0.3, y: 0.4 })]
      })
    )
    expect(sendForwardMsg).toHaveBeenCalledOnce()
    expect(sendForwardMsg.mock.calls[0]?.[1]).toEqual([[{ type: 'image', file: firstImage.url_list[0] }], [image]])
  })

  it.each([
    { scenario: '关闭日常作品解析', dailyWork: false, overlay: true, webCalls: 1 },
    { scenario: '关闭贴字合成', dailyWork: true, overlay: false, webCalls: 1 },
    { scenario: '游客 Web-App 缺少贴字', dailyWork: true, overlay: true, webCalls: 2 }
  ])('$scenario 时按顺序转发 Web 原图', async ({ dailyWork, overlay, webCalls }) => {
    runtime.config.laboratory.douyinApp.dailyWork = dailyWork
    runtime.config.laboratory.douyinApp.imageStickerOverlay = overlay
    runtime.config.laboratory.douyinApp.signUrl = 'https://example.test/sign'
    const detail = mockStickerlessWebAlbum()
    runtime.app.work.mockRejectedValue(new Error('App 签名服务离线'))
    const { event, sendForwardMsg } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: detail.aweme_id }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.app.work).not.toHaveBeenCalled()
    expect(runtime.app.webCookieWork).not.toHaveBeenCalled()
    expect(runtime.web.work).toHaveBeenCalledTimes(webCalls)
    expect(runtime.web.work).toHaveBeenNthCalledWith(1, {
      aweme_id: detail.aweme_id,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    if (webCalls === 2) expect(runtime.web.work).toHaveBeenNthCalledWith(2, { aweme_id: detail.aweme_id, preserve_identity: true })
    expect(runtime.render).not.toHaveBeenCalled()
    expect(sendForwardMsg).toHaveBeenCalledOnce()
    expect(sendForwardMsg.mock.calls[0]?.[1]).toEqual(detail.images.map((item) => [{ type: 'image', file: item.url_list[0] }]))
  })

  it('贴字模板渲染失败时回退原图，不把贴字作为文本消息发送', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.laboratory.douyinApp.imageStickerOverlay = true
    const imageUrl = 'https://example.test/image-1.jpg'
    runtime.web.work.mockResolvedValue(
      success('douyin.appParseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_id: '1000000000000000002',
          aweme_type: 68,
          is_slides: false,
          preview_title: '贴字图集',
          images: [{ clip_type: 2, url_list: [imageUrl] }],
          interaction_stickers: [
            {
              image_index: 0,
              track_info: stickerTrack(0.1, 0.2),
              tag_interaction: { title: '第一张贴字', custom_tag: { name: '第一张贴字' } }
            }
          ]
        }
      })
    )
    runtime.render.mockRejectedValueOnce(new Error('render failed'))
    runtime.processImageUrl.mockImplementation(async (url: string) => url)
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: '1000000000000000002' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.logger.warn).toHaveBeenCalledWith(expect.stringContaining('贴字合成失败'))
    expect(reply).toHaveBeenCalledWith([{ type: 'image', file: imageUrl }])
    expect(JSON.stringify(reply.mock.calls)).not.toContain('图上文字')
  })
  it('关闭贴字合成时保持原图转发，不把贴字作为文本消息发送', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    const firstImageUrl = 'https://example.test/image-1.jpg'
    const secondImageUrl = 'https://example.test/image-2.jpg'
    runtime.web.work.mockResolvedValue(
      success('douyin.appParseWork', {
        aweme_detail: {
          ...videoWork,
          aweme_id: '1000000000000000002',
          aweme_type: 68,
          is_slides: false,
          preview_title: '贴字图集',
          images: [
            { clip_type: 2, url_list: [firstImageUrl] },
            { clip_type: 2, url_list: [secondImageUrl] }
          ],
          interaction_stickers: [
            {
              image_index: 0,
              track_info: stickerTrack(0.1, 0.2),
              tag_interaction: { title: '第一张贴字', custom_tag: { name: '第一张贴字' } }
            },
            {
              image_index: 1,
              track_info: stickerTrack(0.3, 0.4),
              tag_interaction: { title: '第二张贴字', custom_tag: { name: '第二张贴字' } }
            }
          ]
        }
      })
    )
    runtime.processImageUrl.mockImplementation(async (url: string) => url)
    const { event, sendForwardMsg } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: '1000000000000000002' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.render).not.toHaveBeenCalled()
    expect(sendForwardMsg).toHaveBeenCalledOnce()
    expect(sendForwardMsg.mock.calls[0]?.[1]).toEqual([[{ type: 'image', file: firstImageUrl }], [{ type: 'image', file: secondImageUrl }]])
    expect(JSON.stringify(sendForwardMsg.mock.calls[0]?.[1])).not.toContain('图上文字')
  })
  it('开启日常作品解析后仍用 Web-App 与同来源 Web 补齐媒体，不依赖 App 签名', async () => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    runtime.config.douyin.sendContent = ['info', 'video']
    const awemeId = 'aweme-app-1'
    runtime.web.work
      .mockResolvedValueOnce(
        success('douyin.parseWork', {
          aweme_detail: {
            ...videoWork,
            aweme_id: awemeId,
            is_24_story: 1,
            video: { ...videoWork.video, duration: 2000, play_addr: videoWork.video.bit_rate[0].play_addr }
          }
        })
      )
      .mockResolvedValueOnce(success('douyin.parseWork', { aweme_detail: { ...videoWork, aweme_id: awemeId } }))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: awemeId }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.web.work).toHaveBeenCalledTimes(1)
    expect(runtime.web.work).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.web.work).not.toHaveBeenNthCalledWith(2, { aweme_id: awemeId })
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({
        Detail_Data: expect.objectContaining({
          aweme_id: awemeId,
          is_24_story: 1,
          video: expect.objectContaining({ bit_rate: videoWork.video.bit_rate, play_addr: videoWork.video.bit_rate[0].play_addr })
        })
      })
    )
    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: videoWork.video.bit_rate[0].play_addr.url_list[0] }),
      expect.anything()
    )
    expect(runtime.app.work).not.toHaveBeenCalled()
  })

  it.each(['游客', '账号'])('%s日常文章保留 Web-App 封面，仅在正文缺失时补取 Web 正文', async (source) => {
    runtime.config.laboratory.douyinApp.dailyWork = true
    const account = source === '账号'
    if (account) runtime.config.amagi.cookies.douyin = testWebCookie
    runtime.config.douyin.sendContent = ['info']
    const awemeId = 'article-app-web-1'
    const appCoverUrl = 'https://example.test/app-article-cover.jpg'
    const webCoverUrl = 'https://example.test/web-article-cover.jpg'
    const appArticleContent = JSON.stringify({
      markdown: account ? '' : '来自 Web 的可用正文',
      head_poster_list: { url_list: [appCoverUrl] }
    })
    const webArticleContent = JSON.stringify({ markdown: '来自 Web 的可用正文' })
    const makeArticle = (article_content: string, head_poster_url: string) => ({
      ...videoWork,
      aweme_id: awemeId,
      aweme_type: 163,
      article_info: {
        article_title: '文章标题',
        article_content,
        fe_data: JSON.stringify({ head_poster_list: { url_list: [head_poster_url] }, image_list: [], read_time: 1 })
      }
    })
    runtime.app.work.mockRejectedValue(new Error('App 签名服务离线'))
    const primary = account ? runtime.app.webCookieWork : runtime.web.work
    primary.mockResolvedValueOnce(success('douyin.parseWork', { aweme_detail: makeArticle(appArticleContent, appCoverUrl) }))
    runtime.web.work.mockResolvedValueOnce(success('douyin.parseWork', { aweme_detail: makeArticle(webArticleContent, webCoverUrl) }))
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: awemeId }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.app.work).not.toHaveBeenCalled()
    expect(primary).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      detail_source: 'app',
      detail_profile: 'default',
      ...(account ? {} : { fallback_to_web: true })
    })
    if (account) expect(runtime.web.work).toHaveBeenCalledExactlyOnceWith({ aweme_id: awemeId, preserve_identity: true })
    else expect(runtime.app.webCookieWork).not.toHaveBeenCalled()
    const detail = runtime.renderWorkImage.mock.calls[0]?.[0]?.Detail_Data
    expect(JSON.parse(detail.article_info.article_content).markdown).toBe('来自 Web 的可用正文')
    expect(JSON.parse(detail.article_info.fe_data).head_poster_list.url_list[0]).toBe(appCoverUrl)
  })

  it.each(['is_25_story', 'is_story'] as const)('$storyField 为 1 时跳过评论处理且不添加限时日常展示标记', async (storyField) => {
    runtime.config.laboratory.douyinApp.appComments = true
    runtime.config.douyin.sendContent = ['info', 'comment']
    runtime.config.douyin.videoInfoMode = 'image'
    runtime.web.work.mockResolvedValue(
      success('douyin.parseWork', {
        aweme_detail: { ...videoWork, aweme_id: 'story-aweme-1', [storyField]: 1 }
      })
    )
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'story-aweme-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.web.comments).not.toHaveBeenCalled()
    expect(runtime.app.comments).not.toHaveBeenCalled()
    expect(runtime.web.emojis).not.toHaveBeenCalled()
    expect(runtime.parseComments).not.toHaveBeenCalled()
    expect(reply).not.toHaveBeenCalledWith('这个作品没有评论 ~')
    expect(runtime.renderWorkImage).toHaveBeenCalledWith(
      expect.objectContaining({
        dynamicTypeLabel: '视频作品',
        Detail_Data: expect.objectContaining({ [storyField]: 1 })
      })
    )
  })

  it('开启评论扩展和评论图片收集时使用 Web-App 数据并交付完整 Live Photo 图片媒体', async () => {
    runtime.config.laboratory.douyinApp.appComments = true
    runtime.config.laboratory.douyinApp.signUrl = 'http://signer.test'
    runtime.config.douyin.commentImageCollection = true
    runtime.config.douyin.sendContent = ['comment']
    const comment = {
      cid: 'comment-1',
      text: { nodes: [{ type: 'text', text: '评论' }] },
      nickname: '用户',
      userimageurl: 'https://example.test/avatar.png',
      create_time: 1700000000,
      ip_label: '上海',
      digg_count: 3
    }
    const media = [
      { imageUrl: 'https://example.test/comment-static.jpg' },
      { imageUrl: 'https://example.test/comment.jpg', liveVideoUrl: 'https://example.test/comment.mp4' }
    ]
    const commentData = {
      comments: [
        {
          cid: 'comment-1',
          image_list: [
            { origin_url: { url_list: ['https://example.test/comment-static.jpg'] } },
            {
              origin_url: { url_list: ['https://example.test/comment.jpg'] },
              live_video: { url_list: ['https://example.test/comment.mp4'] }
            }
          ]
        }
      ],
      total: 1
    }
    runtime.web.comments.mockResolvedValue(success('douyin.comments', commentData))
    runtime.app.comments.mockResolvedValue(success('douyin.appComments', { comments: [{ cid: 'comment-1' }] }))
    runtime.parseComments.mockResolvedValue({ CommentsData: [comment], image_url: [], image_media: media })
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'one_work', aweme_id: 'aweme-app-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.web.comments).toHaveBeenCalledWith({
      aweme_id: 'aweme-app-1',
      number: 3,
      request_mode: 'web-app',
      fallback_to_web: true
    })
    expect(runtime.app.comments).not.toHaveBeenCalled()
    expect(runtime.parseComments).toHaveBeenCalledWith(commentData, [], {
      app: false,
      requestMode: 'web-app',
      webAppSource: 'web-guest'
    })
    expect(runtime.sendCommentImages).toHaveBeenCalledWith(event, media, '视频简介')
  })

  it('使用 userWorks 展示用户作品，保留用户资料与等待选择的流程', async () => {
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'user_dynamic', sec_uid: 'author-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.web.userWorks).toHaveBeenCalledWith({ sec_uid: 'author-1' })
    expect(runtime.web.userProfile).toHaveBeenCalledWith({ sec_uid: 'author-1' })
    expect(runtime.render).toHaveBeenCalledWith(
      event,
      'douyin/user_profile',
      expect.objectContaining({ user: expect.objectContaining({ nickname: '作者' }), videos: [] })
    )
    expect(reply).toHaveBeenCalledWith([image])
  })

  it('使用 mixWorks 获取合集，保留数量上限和空合集错误', async () => {
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'mix_work', mix_id: 'mix-1' }

    await expect(new DouYin(event, data).DouyinHandler(data)).rejects.toThrow('获取合集作品列表失败')
    expect(runtime.web.mixWorks).toHaveBeenCalledWith({ mix_id: 'mix-1', number: 200 })
  })

  it('抖音文字选集超时后引用最新合集消息并触发提醒', async () => {
    runtime.web.mixWorks.mockResolvedValue(
      success('douyin.mixAweme', {
        aweme_list: [
          {
            aweme_id: 'aweme-1',
            mix_info: {
              mix_name: '测试合集',
              cover_url: { url_list: [] },
              statis: { total_episode: 1, updated_to_episode: 1, current_episode: 1 }
            },
            author: {
              nickname: '作者',
              avatar_thumb: { url_list: [] },
              unique_id: '',
              short_id: '1',
              follower_count: 0,
              custom_verify: '',
              enterprise_verify_reason: ''
            },
            desc: '第一集',
            video: { duration: 1000, cover: { url_list: [] }, origin_cover: { url_list: [] } },
            statistics: { play_count: 0, digg_count: 0, collect_count: 0 }
          }
        ]
      })
    )
    const { event } = createEvent()
    const data: DouyinIdData = { type: 'mix_work', mix_id: 'mix-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.selectionTimeout).toHaveBeenCalledWith(event, 'message-1')
  })

  it('使用 music 获取音乐，无详情时仍给出原有提示', async () => {
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'music_work', music_id: '12345' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.web.music).toHaveBeenCalledWith({ music_id: '12345' })
    expect(reply).toHaveBeenCalledWith('解析错误！未获取到音乐信息，无法下载', { reply: true })
  })

  it('音乐详情没有 sec_uid 时仍渲染海报并发送音频', async () => {
    runtime.web.music.mockResolvedValue(
      success('douyin.musicInfo', {
        music_info: {
          id: '1000000000000000003',
          id_str: '1000000000000000003',
          mid: '1000000000000000003',
          title: 'We Never choose',
          author: '阿峰',
          owner_nickname: '',
          cover_hd: { url_list: ['https://example.test/music-cover.png'] },
          play_url: { uri: 'https://example.test/music.mp3' },
          user_count: 168043,
          material_use_count: 146068,
          duration: 40,
          is_pgc: true,
          cover_color_hsv: { h: 210, s: 23, v: 10 }
        } as never
      })
    )
    runtime.downloadFile.mockResolvedValue({ filepath: 'D:/test/music.mp3' })
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'music_work', music_id: '1000000000000000003' }
    const audioBytes = Buffer.from('test audio bytes')
    const readFileSync = vi.spyOn(fs, 'readFileSync').mockReturnValue(audioBytes)

    try {
      expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)
    } finally {
      readFileSync.mockRestore()
    }

    const audio = `base64://${audioBytes.toString('base64')}`
    expect(runtime.web.music).toHaveBeenCalledWith({ music_id: '1000000000000000003' })
    expect(runtime.web.userProfile).not.toHaveBeenCalled()
    expect(runtime.render).toHaveBeenCalledWith(
      event,
      'douyin/musicinfo',
      expect.objectContaining({
        desc: 'We Never choose',
        username: '阿峰',
        is_pgc: true,
        duration: 40,
        user_count: '168043',
        material_use_count: '146068',
        cover_color_hsv: { h: 210, s: 23, v: 10 },
        has_author_profile: false,
        avater_url: '',
        user_shortid: '',
        fans: undefined,
        following_count: undefined,
        total_favorited: undefined
      })
    )
    expect(reply).toHaveBeenCalledWith(expect.arrayContaining([image]))
    expect(runtime.downloadFile).toHaveBeenCalledWith('https://example.test/music.mp3', expect.any(Object))
    expect(runtime.segment.record).toHaveBeenCalledWith(audio, false)
    expect(reply).toHaveBeenCalledWith({ type: 'record', file: audio, cache: false })
  })

  it('使用 liveRoom 获取直播详情，保留 web_rid 与内部 room_id 参数', async () => {
    runtime.web.userProfile.mockResolvedValue(
      success('douyin.userProfile', {
        user: { ...profile.user, live_status: 1, room_id_str: 'room-1', room_data: JSON.stringify({ owner: { web_rid: 'web-1' } }) }
      })
    )
    runtime.web.liveRoom.mockResolvedValue(
      success('douyin.liveRoomInfo', { data: { data: [{ title: '正在直播', cover: { url_list: ['https://example.test/live.png'] } }] } })
    )
    const { event, reply } = createEvent()
    const data: DouyinIdData = { type: 'live_room_detail', sec_uid: 'author-1' }

    expect(await new DouYin(event, data).DouyinHandler(data)).toBe(true)

    expect(runtime.web.liveRoom).toHaveBeenCalledWith({ room_id: 'room-1', web_rid: 'web-1' })
    expect(runtime.render).toHaveBeenCalledWith(event, 'douyin/live', expect.objectContaining({ text: '正在直播', room_id: 'web-1' }))
    expect(reply).toHaveBeenCalledWith([image])
  })
})

describe('抖音推送消费者的 v7 Web API', () => {
  it.each([
    { type: 'post', method: 'userWorks' },
    { type: 'favorite', method: 'userLikes' },
    { type: 'recommend', method: 'userRecommendations' }
  ] as const)('使用 $method 获取 $type 列表，保留条数和下游数据', async ({ type, method }) => {
    const list = [{ aweme_id: 'push-aweme-1' }]
    runtime.web[method].mockResolvedValue(success('douyin.userVideoList', { aweme_list: list }))
    const item = subscription([type])
    const pushItem = { pushType: type, Detail_Data: { aweme_id: 'push-aweme-1' } }
    runtime.processors[type].mockResolvedValue([pushItem])
    const { event } = createEvent()

    const result = await new DouYinpush(event).getDynamicList([item])

    expect(runtime.web.userProfile).toHaveBeenCalledWith({ sec_uid: 'author-1' })
    expect(runtime.web[method]).toHaveBeenCalledWith({ sec_uid: 'author-1', number: 15 })
    expect(runtime.processors[type]).toHaveBeenCalledWith(
      list,
      'author-1',
      profile,
      item,
      [{ groupId: 'group-1', botId: 'bot-1' }],
      ...(type === 'post' ? [] : [false])
    )
    expect(result).toEqual({ [`${type}_push-aweme-1`]: pushItem })
  })

  it('通过 search 补齐订阅用户 sec_uid，保存配置后继续正常推送流程', async () => {
    const item = { ...subscription(), sec_uid: '' }
    runtime.config.pushlist.douyin = [item]
    runtime.web.search.mockResolvedValue(
      success('douyin.search', { user_list: [{ user_info: { unique_id: 'author', sec_uid: 'author-1' } }] })
    )
    const { event } = createEvent()

    expect(await new DouYinpush(event).action()).toBe(true)

    expect(runtime.web.search).toHaveBeenCalledWith({ query: 'author', type: 'user' })
    expect(item.sec_uid).toBe('author-1')
    expect(runtime.modify).toHaveBeenCalledWith('pushlist', 'douyin', [item])
    expect(runtime.web.userWorks).toHaveBeenCalledWith({ sec_uid: 'author-1', number: 15 })
  })

  it('ByteVC2 没有 H.264 备用流时，作品推送解析把 play_addr_265 交给 H.264 转码', async () => {
    runtime.config.douyin.push.parsedynamic = true
    const bytevc1Fallback = {
      data_size: 303611,
      file_cs: 'bytevc1-checksum',
      file_hash: 'bytevc1-hash',
      height: 1134,
      uri: 'video-id-bytevc1',
      url_key: 'video-id_bytevc1_540p_121038',
      url_list: ['https://example.test/bytevc1-push-fallback.mp4'],
      width: 576
    }
    const detail = {
      ...videoWork,
      video: {
        ...videoWork.video,
        play_addr: undefined,
        bit_rate: [
          {
            ...videoWork.video.bit_rate[0],
            is_bytevc1: 2,
            is_h265: 2,
            video_extra: '{"definition":"540p","v_gear_id":"aweme/bvc2_test_high"}',
            play_addr: { ...videoWork.video.bit_rate[0].play_addr, url_key: 'video-id_bytevc2_540p_120212' }
          }
        ],
        play_addr_h264: undefined,
        play_addr_265: bytevc1Fallback
      }
    }
    runtime.web.work.mockResolvedValue(success('douyin.parseWork', { aweme_detail: detail }))
    const pushItem = {
      pushType: 'post',
      sec_uid: 'author-1',
      remark: '作者',
      create_time: 1700000000,
      targets: [{ groupId: 'group-1', botId: 'bot-1' }],
      avatar_img: 'https://example.test/avatar.png',
      living: false,
      Detail_Data: detail
    }
    const { event } = createEvent()

    await new DouYinpush(event).getdata({ 'post_aweme-1': pushItem } as never)

    expect(runtime.web.work).toHaveBeenCalledWith({
      aweme_id: 'aweme-1',
      detail_source: 'app',
      detail_profile: 'default',
      fallback_to_web: true
    })
    expect(runtime.logger.error).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).toHaveBeenCalledWith(
      event,
      expect.objectContaining({ video_url: bytevc1Fallback.url_list[0] }),
      expect.objectContaining({ active: true, forceH264: true })
    )
  })

  it('通过 userProfile 渲染订阅列表，保留统计字段与推送类型', async () => {
    runtime.config.pushlist.douyin = [subscription()]
    runtime.db.getGroupSubscriptions.mockResolvedValue([{ sec_uid: 'author-1' }])
    const { event, reply } = createEvent()

    await new DouYinpush(event).renderPushList()

    expect(runtime.web.userProfile).toHaveBeenCalledWith({ sec_uid: 'author-1' })
    expect(runtime.render).toHaveBeenCalledWith(
      event,
      'douyin/userlist',
      expect.objectContaining({
        renderOpt: [
          {
            avatar_img: 'https://example.test/avatar.png',
            username: '作者',
            short_id: 'author',
            fans: '12',
            total_favorited: '25',
            following_count: '4',
            switch: true,
            pushTypes: ['post']
          }
        ]
      })
    )
    expect(reply).toHaveBeenCalledWith([image])
  })

  it('通过 userProfile 补齐订阅备注并保存原有配置', async () => {
    const item = { ...subscription(), remark: '' }
    runtime.config.pushlist.douyin = [item]
    const { event } = createEvent()

    expect(await new DouYinpush(event).checkremark()).toBe(false)

    expect(item.remark).toBe('作者')
    expect(runtime.modify).toHaveBeenCalledWith('pushlist', 'douyin', [item])
  })
})
