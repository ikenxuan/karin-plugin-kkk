import type { AmagiSuccess, DouyinAppCommentsResponse, DouyinCommentsResponse } from '@ikenxuan/amagi'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  userProfile: vi.fn(),
  commentReplies: vi.fn(),
  appCommentReplies: vi.fn(),
  getHeaders: vi.fn(),
  subCommentLimit: 2
}))

vi.mock('@/module/utils/amagi/client', () => ({
  douyinWebApi: { userProfile: runtime.userProfile, commentReplies: runtime.commentReplies },
  douyinAppApi: { commentReplies: runtime.appCommentReplies }
}))
vi.mock('@/module/utils/config/Config', () => ({
  Config: {
    douyin: {
      get subCommentLimit() {
        return runtime.subCommentLimit
      }
    }
  }
}))
vi.mock('@/module/utils', () => ({
  Networks: class {
    getHeaders = runtime.getHeaders
  }
}))

vi.mock('@/module/utils/common/Common', () => ({
  Common: { tempDri: { images: 'D:/test/images/', video: 'D:/test/video/' }, removeFile: vi.fn(async () => true) }
}))
vi.mock('@/module/utils/common/Base', () => ({
  downloadFile: vi.fn(async (_url: string, options: { filepath?: string }) => ({ filepath: options.filepath }))
}))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn(async () => true) }))
vi.mock('@/module/utils/media/ImageHelper', () => ({
  processImageUrl: async (url: string) => url,
  processLocalImageFile: async (url: string) => url
}))
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getHeaders = runtime.getHeaders
  }
}))

import { douyinComments } from '@/platform/douyin/content/comments'

const success = <T>(endpoint: string, data: T): AmagiSuccess<T> => ({
  success: true,
  message: '获取成功',
  data,
  meta: { requestId: 'comments-test', clientId: 'test', platform: 'douyin', endpoint, durationMs: 1, attempts: 1 }
})

const comment = (cid: string, text: string, overrides: Record<string, unknown> = {}) => ({
  cid,
  aweme_id: 'aweme-1',
  text,
  user: { nickname: '评论用户', avatar_thumb: { url_list: ['https://example.test/avatar.png'] } },
  create_time: 1700000000,
  digg_count: 3,
  ip_label: '上海',
  label_type: -1,
  label_list: [],
  label_text: '',
  image_list: null,
  sticker: null,
  text_extra: [],
  is_author_digged: false,
  reply_to_reply_id: '0',
  reply_to_username: '',
  ...overrides
})

const commentsResponse = (comments: ReturnType<typeof comment>[] | null): DouyinCommentsResponse =>
  ({ status_code: 0, comments, cursor: 0, has_more: 0, total: comments?.length ?? 0 }) as unknown as DouyinCommentsResponse

describe('抖音评论消费者的 v7 Web API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.subCommentLimit = 2
    runtime.userProfile.mockResolvedValue(success('douyin.userProfile', { user: { sec_uid: 'mention-1', nickname: '被提及用户' } }))
    runtime.commentReplies.mockResolvedValue(success('douyin.commentReplies', { comments: [] }))
    runtime.getHeaders.mockResolvedValue({ 'content-type': 'image/png' })
  })

  it('使用新用户资料和回复接口，保留一级评论与回复的富文本和分页参数', async () => {
    const textExtra = [{ sec_uid: 'mention-1' }]
    runtime.subCommentLimit = 4
    runtime.commentReplies.mockResolvedValue(
      success('douyin.commentReplies', {
        comments: [comment('reply-1', '回复 @被提及用户[赞]', { text_extra: textExtra })]
      })
    )

    const result = await douyinComments(commentsResponse([comment('comment-1', '你好 @被提及用户[赞]', { text_extra: textExtra })]), [
      { name: '[赞]', url: 'https://example.test/emoji.png' }
    ])

    expect(runtime.userProfile).toHaveBeenNthCalledWith(1, { sec_uid: 'mention-1' })
    expect(runtime.userProfile).toHaveBeenNthCalledWith(2, { sec_uid: 'mention-1' })
    expect(runtime.commentReplies).toHaveBeenCalledWith({ aweme_id: 'aweme-1', comment_id: 'comment-1', number: 4 })
    expect(result.CommentsData[0]).toMatchObject({
      cid: 'comment-1',
      nickname: '评论用户',
      is_At_user_id: ['mention-1'],
      text: {
        nodes: [
          { type: 'text', text: '你好 ' },
          { type: 'mention', text: '@被提及用户', userId: 'mention-1' },
          { type: 'emoji', name: '[赞]', src: 'https://example.test/emoji.png' }
        ]
      },
      replyComment: [
        {
          cid: 'reply-1',
          text: {
            nodes: [
              { type: 'text', text: '回复 ' },
              { type: 'mention', text: '@被提及用户', userId: 'mention-1' },
              { type: 'emoji', name: '[赞]', src: 'https://example.test/emoji.png' }
            ]
          }
        }
      ]
    })
    expect(result.image_url).toEqual([])
  })

  it('新用户资料接口抛错时保留原文，继续解析回复', async () => {
    runtime.userProfile.mockRejectedValueOnce(new Error('用户资料不可用'))

    const result = await douyinComments(
      commentsResponse([comment('comment-1', '@被提及用户', { text_extra: [{ sec_uid: 'mention-1' }] })]),
      []
    )

    expect(result.CommentsData[0].text.nodes).toEqual([{ type: 'text', text: '@被提及用户' }])
    expect(runtime.commentReplies).toHaveBeenCalledWith({ aweme_id: 'aweme-1', comment_id: 'comment-1', number: 2 })
  })

  it('新回复接口抛错时沿用消费者原有的异常传播', async () => {
    const failure = new Error('回复获取失败')
    runtime.commentReplies.mockRejectedValueOnce(failure)

    await expect(douyinComments(commentsResponse([comment('comment-1', '正文')]), [])).rejects.toBe(failure)
  })

  it('空评论保持空结果，不访问 API', async () => {
    expect(await douyinComments(commentsResponse(null), [])).toEqual({ CommentsData: [], image_url: [], image_media: [] })
    expect(runtime.userProfile).not.toHaveBeenCalled()
    expect(runtime.commentReplies).not.toHaveBeenCalled()
  })
})

describe('抖音 App 评论消费者', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.subCommentLimit = 2
    runtime.userProfile.mockResolvedValue(success('douyin.userProfile', { user: { sec_uid: 'mention-1', nickname: '被提及用户' } }))
    runtime.appCommentReplies.mockResolvedValue(success('douyin.appCommentReplies', { comments: [] }))
    runtime.getHeaders.mockResolvedValue({ 'content-type': 'image/png' })
  })

  it('移动 Web 回复保留多图和 Live Photo，缺少用户头像时仍输出评论', async () => {
    runtime.commentReplies.mockResolvedValue(
      success('douyin.commentReplies', {
        comments: [
          comment('reply-mobile', '回复', {
            user: { nickname: '移动用户' },
            image_list: [
              { origin_url: { url_list: ['https://example.test/plain.jpg'] } },
              { origin_url: { url_list: ['https://example.test/live.jpg'] }, live_video: { url_list: ['https://example.test/live.mp4'] } }
            ]
          })
        ]
      })
    )
    const result = await douyinComments(commentsResponse([comment('comment-mobile', '正文')]), [], { requestMode: 'web-mobile' })

    expect(result.CommentsData[0].replyComment?.[0]).toMatchObject({
      nickname: '移动用户',
      userimageurl: '',
      image_list: ['https://example.test/plain.jpg', 'https://example.test/live.jpg'],
      imageLivePhotos: [false, true]
    })
    expect(result.image_media).toEqual([
      { imageUrl: 'https://example.test/plain.jpg' },
      { imageUrl: 'https://example.test/live.jpg', liveVideoUrl: 'https://example.test/live.mp4' }
    ])
    expect(runtime.commentReplies).toHaveBeenCalledWith({
      aweme_id: 'aweme-1',
      comment_id: 'comment-mobile',
      number: 2,
      request_mode: 'web-mobile'
    })
    expect(runtime.appCommentReplies).not.toHaveBeenCalled()
  })

  it('保留单条评论的多张图片和 Live Photo 视频源，并使用 App 回复接口', async () => {
    const firstImage = 'https://example.test/comment-1.jpg'
    const liveImage = 'https://example.test/comment-2.jpg'
    const liveVideo = 'https://example.test/comment-2.mp4'
    const data = {
      comments: [
        {
          cid: 'app-comment-1',
          aweme_id: 'aweme-1',
          text: 'App 评论',
          text_extra: [],
          user: { nickname: 'App 用户', avatar_thumb: { url_list: ['https://example.test/avatar.png'] } },
          create_time: 1700000000,
          digg_count: 3,
          ip_label: '上海',
          label_type: -1,
          label_text: '',
          label_list: null,
          image_list: [
            { origin_url: { url_list: [firstImage] } },
            { origin_url: { url_list: [liveImage] }, live_video: { url_list: [liveVideo] } }
          ]
        }
      ]
    } as unknown as DouyinAppCommentsResponse

    const result = await douyinComments(data, [], { app: true })

    expect(result.CommentsData[0].commentimages).toEqual([firstImage, liveImage])
    expect(result.image_media).toEqual([{ imageUrl: firstImage }, { imageUrl: liveImage, liveVideoUrl: liveVideo }])
    expect(runtime.appCommentReplies).toHaveBeenCalledWith({ aweme_id: 'aweme-1', comment_id: 'app-comment-1', number: 2 })
    expect(runtime.commentReplies).not.toHaveBeenCalled()
  })

  it('将 Live Photo 特征按处理后的图片顺序传递给一级评论和回复', async () => {
    const imageUrl = 'https://example.test/plain.jpg'
    const liveImageUrl = 'https://example.test/live.jpg'
    const liveVideoUrl = 'https://example.test/live.mp4'
    const livePhotoImage = { origin_url: { url_list: [liveImageUrl] }, live_video: { url_list: [liveVideoUrl] } }
    runtime.appCommentReplies.mockResolvedValue(
      success('douyin.appCommentReplies', {
        comments: [comment('app-reply-live', '回复带实况图', { image_list: [livePhotoImage] })]
      })
    )
    const data = {
      comments: [
        comment('app-comment-live', '混合图片评论', {
          image_list: [{ origin_url: { url_list: [imageUrl] } }, livePhotoImage]
        })
      ]
    } as unknown as DouyinAppCommentsResponse

    const result = await douyinComments(data, [], { app: true })

    expect(result.CommentsData[0].commentimages).toEqual([imageUrl, liveImageUrl])
    expect(result.CommentsData[0].commentImageLivePhotos).toEqual([false, true])
    expect(result.CommentsData[0].replyComment[0].image_list).toEqual([liveImageUrl])
    expect(result.CommentsData[0].replyComment[0].imageLivePhotos).toEqual([true])
  })
  it('过滤 App 评论用户头像的 HEIC 候选，但保留用户发送的 HEIC 评论图片', async () => {
    const heicAvatar = 'https://cdn.example.test/avatar.heic'
    const pngAvatar = 'https://cdn.example.test/avatar.png'
    const heicCommentImage = 'https://cdn.example.test/comment.heic'
    runtime.appCommentReplies.mockResolvedValue(
      success('douyin.appCommentReplies', {
        comments: [
          {
            cid: 'app-reply-heic',
            aweme_id: 'aweme-1',
            text: 'App 回复',
            text_extra: [],
            user: { nickname: '回复用户', avatar_thumb: { url_list: [heicAvatar, pngAvatar] } },
            create_time: 1700000001,
            digg_count: 0,
            ip_label: '上海',
            label_type: -1,
            label_text: '',
            label_list: null,
            image_list: null,
            reply_to_reply_id: '0',
            reply_to_username: ''
          }
        ]
      })
    )
    const data = {
      comments: [
        {
          cid: 'app-comment-heic',
          aweme_id: 'aweme-1',
          text: 'App 评论',
          text_extra: [],
          user: { nickname: 'App 用户', avatar_thumb: { url_list: [heicAvatar, pngAvatar] } },
          create_time: 1700000000,
          digg_count: 0,
          image_list: [{ origin_url: { url_list: [heicCommentImage] } }]
        }
      ]
    } as unknown as DouyinAppCommentsResponse

    const result = await douyinComments(data, [], { app: true })

    expect(result.CommentsData[0].userimageurl).toBe(pngAvatar)
    expect(result.CommentsData[0].replyComment[0].userimageurl).toBe(pngAvatar)
    expect(result.CommentsData[0].commentimages).toEqual([heicCommentImage])
    expect(result.image_media).toEqual([{ imageUrl: heicCommentImage }])
    expect(result.CommentsData[0]).not.toHaveProperty('commentImageLivePhotos')
    expect(result.CommentsData[0].replyComment[0]).not.toHaveProperty('imageLivePhotos')
  })
})
