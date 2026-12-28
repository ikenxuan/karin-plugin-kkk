import type { DouyinAppCommentsResponse, DouyinCommentsResponse } from '@ikenxuan/amagi'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ replies: vi.fn(), processImage: vi.fn() }))
vi.mock('@/module/utils/amagi/client', () => ({ douyinWebApi: {}, douyinAppApi: {} }))
vi.mock('@/module/utils/config/Config', () => ({ Config: { douyin: { subCommentLimit: 2 } } }))
vi.mock('@/platform/douyin/content/commentApi', () => ({ fetchDouyinCommentReplies: runtime.replies }))
vi.mock('@/platform/douyin/content/image', () => ({
  pickChromiumImageUrl: (urls?: string[]) => urls?.[0],
  processDouyinImageUrl: runtime.processImage
}))
vi.mock('@/module/utils/common/Common', () => ({ Common: {} }))
vi.mock('@/module/utils/common/Base', () => ({ downloadFile: vi.fn() }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processImageUrl: vi.fn() }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: {} }))
import { douyinComments } from '@/platform/douyin/content/comments'

import { hasAiCommentImages } from '../ktr/template/douyin/components/ai'

const image = (url: string, extra: Record<string, unknown> = {}) => ({ origin_url: { url_list: [url] }, ...extra })
const row = (extra: Record<string, unknown> = {}) => ({
  cid: 'root',
  aweme_id: 'fixture',
  text: '普通正文',
  text_extra: [],
  user: { nickname: '用户' },
  create_time: 1700000000,
  digg_count: 2,
  ip_label: '浙江',
  label_type: -1,
  label_text: '',
  label_list: null,
  image_list: null,
  reply_to_reply_id: '0',
  reply_to_username: '',
  ...extra
})
const response = (extra: Record<string, unknown>) => ({ comments: [row(extra)] }) as unknown as DouyinCommentsResponse

const assertNoImageAiMetadata = (item: Record<string, unknown>, names: string[]) => {
  for (const name of names) expect(item).not.toHaveProperty(name)
}

const rootAiNames = ['commentIsAiImage', 'commentImageAiFlags', 'commentImageAiSourceTypes', 'commentImageAiUrls']
const replyAiNames = ['isAiImage', 'imageAiFlags', 'imageAiSourceTypes', 'imageAiUrls']

describe('评论图片 AI 元数据不借用作品标签', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.replies.mockResolvedValue({ data: { comments: [] } })
    runtime.processImage.mockImplementation(async (url: string) => (url === 'https://example.test/fail' ? null : url))
  })

  it('一级评论与回复分别保留逐图标记及原始附加信息', async () => {
    runtime.replies.mockResolvedValue({
      data: {
        comments: [
          row({
            cid: 'reply',
            is_ai_image: false,
            image_list: [image('https://example.test/reply', { is_ai_image: true, ai_source_type: 2 })]
          })
        ]
      }
    })
    const result = await douyinComments(
      response({
        is_ai_image: true,
        image_list: [
          image('https://example.test/ai', { is_ai_image: true, ai_source_type: 1, ai_url: 'https://example.test/info' }),
          image('https://example.test/plain', { is_ai_image: false, ai_source_type: null })
        ]
      }),
      []
    )
    const item = result.CommentsData[0]
    expect(item.commentIsAiImage).toBe(true)
    expect(item.commentImageAiFlags).toEqual([true, false])
    expect(item.commentImageAiSourceTypes).toEqual([1, null])
    expect(item.commentImageAiUrls).toEqual(['https://example.test/info', undefined])
    expect(item.commentimages).toEqual(['https://example.test/ai', 'https://example.test/plain'])
    expect(item.replyComment?.[0]).toMatchObject({
      isAiImage: false,
      imageAiFlags: [true],
      imageAiSourceTypes: [2],
      imageAiUrls: [undefined],
      image_list: ['https://example.test/reply']
    })
    expect(item.text.nodes).toEqual([{ type: 'text', text: '普通正文' }])
  })

  it('跳过无URL或转换失败图片后，AI及实况标记与成功图片严格同序', async () => {
    const result = await douyinComments(
      response({
        image_list: [
          { is_ai_image: true, ai_url: 'invalid' },
          image('https://example.test/fail', { is_ai_image: true, ai_source_type: 1 }),
          image('https://example.test/plain', { is_ai_image: false }),
          image('https://example.test/live', {
            is_ai_image: true,
            ai_source_type: 9,
            ai_url: 'https://example.test/info',
            live_video: { url_list: ['https://example.test/live.mp4'] }
          })
        ]
      }),
      []
    )
    expect(result.CommentsData[0]).toMatchObject({
      commentimages: ['https://example.test/plain', 'https://example.test/live'],
      commentImageAiFlags: [false, true],
      commentImageAiSourceTypes: [undefined, 9],
      commentImageAiUrls: [undefined, 'https://example.test/info'],
      commentImageLivePhotos: [false, true]
    })
    expect(result.image_media).toEqual([
      { imageUrl: 'https://example.test/plain' },
      { imageUrl: 'https://example.test/live', liveVideoUrl: 'https://example.test/live.mp4' }
    ])
    expect(result.image_url).toEqual(['https://example.test/plain', 'https://example.test/live'])
    expect(runtime.processImage).not.toHaveBeenCalledWith('invalid')
  })

  it('未知、字符串及数字标记保留原值，作品标记和附加信息均不触发提示', async () => {
    for (const flag of [undefined, null, false, 'true', 1, {}, []]) {
      const result = await douyinComments(
        response({
          is_aigc_media: true,
          is_ai_image: flag,
          image_list: [
            image('https://example.test/plain', {
              is_ai_image: flag,
              ai_url: 'https://example.test/info',
              ai_source_type: 1
            })
          ]
        }),
        []
      )
      const item = result.CommentsData[0]
      expect(item.commentIsAiImage).toBe(flag)
      expect(item.commentImageAiFlags?.[0]).toBe(flag)
      expect(hasAiCommentImages(item.commentimages, item.commentIsAiImage, item.commentImageAiFlags)).toBe(false)
    }
  })

  it('评论标记不把贴纸当原生图片；根评论和回复均不产生图片AI标记', async () => {
    runtime.replies.mockResolvedValue({
      data: {
        comments: [
          row({
            cid: 'sticker',
            is_ai_image: true,
            sticker: { animate_url: { url_list: ['https://example.test/sticker'] } }
          })
        ]
      }
    })
    const result = await douyinComments(
      response({
        is_ai_image: true,
        sticker: { animate_url: { url_list: ['https://example.test/sticker'] } }
      }),
      []
    )
    assertNoImageAiMetadata(result.CommentsData[0], rootAiNames)
    assertNoImageAiMetadata(result.CommentsData[0].replyComment![0], replyAiNames)
    expect(result.CommentsData[0].replyComment?.[0].image_list).toEqual(['https://example.test/sticker'])
    expect(result.image_url).toEqual(['https://example.test/sticker', 'https://example.test/sticker'])
  })

  it('回复跳过缺URL及失败图片后保留AI、URL和实况同序且不继承根标记', async () => {
    runtime.replies.mockResolvedValue({
      data: {
        comments: [
          row({
            cid: 'reply',
            is_ai_image: false,
            reply_to_reply_id: 'root',
            image_list: [
              { is_ai_image: true },
              image('https://example.test/fail', { is_ai_image: true }),
              image('https://example.test/reply-plain', { is_ai_image: false }),
              image('https://example.test/reply-live', {
                is_ai_image: true,
                ai_source_type: null,
                ai_url: { unexpected: 'shape' },
                live_video: { play_addr: { url_list: ['https://example.test/reply-live.mp4'] } }
              })
            ]
          })
        ]
      }
    })
    const result = await douyinComments(
      response({
        is_ai_image: true,
        image_list: [image('https://example.test/root-plain', { is_ai_image: false })]
      }),
      []
    )
    expect(result.CommentsData[0]).toMatchObject({ commentIsAiImage: true, commentImageAiFlags: [false] })
    expect(result.CommentsData[0].replyComment?.[0]).toMatchObject({
      isAiImage: false,
      image_list: ['https://example.test/reply-plain', 'https://example.test/reply-live'],
      imageAiFlags: [false, true],
      imageAiSourceTypes: [undefined, null],
      imageAiUrls: [undefined, { unexpected: 'shape' }],
      imageLivePhotos: [false, true],
      reply_to_reply_id: 'root'
    })
    expect(result.image_media).toEqual([
      { imageUrl: 'https://example.test/root-plain' },
      { imageUrl: 'https://example.test/reply-plain' },
      { imageUrl: 'https://example.test/reply-live', liveVideoUrl: 'https://example.test/reply-live.mp4' }
    ])
  })

  it('根评论和回复只剩失败图片时不产生AI元数据，不误用贴纸', async () => {
    const overrides = {
      is_ai_image: true,
      image_list: [image('https://example.test/fail', { is_ai_image: true })],
      sticker: { animate_url: { url_list: ['https://example.test/sticker'] } }
    }
    runtime.replies.mockResolvedValue({ data: { comments: [row({ cid: 'failed-reply', ...overrides })] } })
    const result = await douyinComments(response(overrides), [])
    assertNoImageAiMetadata(result.CommentsData[0], rootAiNames)
    assertNoImageAiMetadata(result.CommentsData[0].replyComment![0], replyAiNames)
    expect(result.CommentsData[0].commentimages).toBeUndefined()
    expect(result.CommentsData[0].replyComment?.[0].image_list).toEqual([])
  })

  it('无图普通评论和回复不保留图片AI元数据', async () => {
    runtime.replies.mockResolvedValue({ data: { comments: [row({ cid: 'no-image', is_ai_image: true })] } })
    const result = await douyinComments(response({ is_ai_image: true }), [])
    assertNoImageAiMetadata(result.CommentsData[0], rootAiNames)
    assertNoImageAiMetadata(result.CommentsData[0].replyComment![0], replyAiNames)
  })

  it('App评论也只透传原始字段，不因comment级true把每张图变true', async () => {
    const result = await douyinComments(
      response({
        is_ai_image: true,
        image_list: [image('https://example.test/one', { is_ai_image: false }), image('https://example.test/two')]
      }) as unknown as DouyinAppCommentsResponse,
      [],
      { app: true }
    )
    expect(result.CommentsData[0]).toMatchObject({
      commentIsAiImage: true,
      commentImageAiFlags: [false, undefined],
      commentImageAiSourceTypes: [undefined, undefined],
      commentImageAiUrls: [undefined, undefined]
    })
  })

  it('保留AI附加信息的未知形状但不据此判断AI', async () => {
    const sourceType = { future: true }
    const aiUrl = ['not-a-url', 1]
    const result = await douyinComments(
      response({
        image_list: [
          image('https://example.test/plain', {
            ai_source_type: sourceType,
            ai_url: aiUrl
          })
        ]
      }),
      []
    )
    const item = result.CommentsData[0]
    expect(item.commentImageAiSourceTypes?.[0]).toBe(sourceType)
    expect(item.commentImageAiUrls?.[0]).toBe(aiUrl)
    expect(hasAiCommentImages(item.commentimages, item.commentIsAiImage, item.commentImageAiFlags)).toBe(false)
  })

  it('保留作者优先和点赞排序、正文与回复关系', async () => {
    const result = await douyinComments(
      {
        comments: [
          row({ cid: 'low', digg_count: 2, text: '低赞\n正文', is_ai_image: true, image_list: [image('https://example.test/low')] }),
          row({ cid: 'high', digg_count: 9, text: '高赞正文' }),
          row({ cid: 'author', digg_count: 1, label_type: 1, text: '作者正文' })
        ]
      } as unknown as DouyinCommentsResponse,
      []
    )
    expect(result.CommentsData.map(({ cid }) => cid)).toEqual(['author', 'high', 'low'])
    expect(result.CommentsData[2].text.nodes).toEqual([
      { type: 'text', text: '低赞' },
      { type: 'lineBreak' },
      { type: 'text', text: '正文' }
    ])
  })
})

describe('评论AI展示判定', () => {
  it('只认严格true，有原生图片才显示，不猜ai_source_type或ai_url', () => {
    expect(hasAiCommentImages(['native'], true, [false])).toBe(true)
    expect(hasAiCommentImages(['plain', 'ai'], false, [false, true])).toBe(true)
    expect(hasAiCommentImages([], true, [])).toBe(false)
    expect(hasAiCommentImages([''], true, [true])).toBe(false)
    for (const flag of [undefined, null, false, 1, 'true', {}, []]) {
      expect(hasAiCommentImages(['native'], flag, [flag])).toBe(false)
    }
  })

  it('逐图标记长度错位时隐藏，但comment级明确true不依赖逐图数组', () => {
    expect(hasAiCommentImages(['one', 'two'], false, [true])).toBe(false)
    expect(hasAiCommentImages(['one'], false, [false, true])).toBe(false)
    expect(hasAiCommentImages(['one', 'two'], true, [false])).toBe(true)
    expect(hasAiCommentImages(['', 'plain'], false, [true, false])).toBe(false)
  })
})
