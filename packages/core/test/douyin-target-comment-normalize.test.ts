import { describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ replies: vi.fn(), profile: vi.fn(), headers: vi.fn() }))
vi.mock('@/module/utils/amagi/client', () => ({
  douyinWebApi: { commentReplies: runtime.replies, userProfile: runtime.profile, guest: { commentReplies: runtime.replies } },
  douyinAppApi: { commentReplies: runtime.replies }
}))
vi.mock('@/module/utils/config/Config', () => ({ Config: { douyin: { subCommentLimit: 3 } } }))
vi.mock('@/module/utils/common/Common', () => ({ Common: { tempDri: { images: '', video: '' }, removeFile: vi.fn() } }))
vi.mock('@/module/utils/common/Base', () => ({ downloadFile: vi.fn() }))
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getHeaders = runtime.headers
  }
}))
vi.mock('@/module/utils/media/ImageHelper', () => ({
  processImageUrl: async (url: string) => url,
  processLocalImageFile: async (url: string) => url
}))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))

import { douyinComments } from '../src/platform/douyin/content/comments'

const cid = '2000000000000000403'
const awemeId = '1000000000000000402'
const comment = {
  cid,
  aweme_id: awemeId,
  text: '目标评论（离线占位）',
  user: { nickname: '示例评论者乙', avatar_thumb: { url_list: [] } },
  digg_count: 1,
  create_time: 1700000000,
  ip_label: '四川',
  label_type: -1,
  label_list: [],
  sticker: null,
  text_extra: [],
  image_list: null
}

describe('目标评论本身不依赖其回复列表', () => {
  it('skipReplies明确开启时原正文可输出，回复方法完全不调用', async () => {
    runtime.replies.mockRejectedValue(new Error('回复空体不应影响目标'))
    const data = { status_code: 0, comments: [comment], has_more: 0, cursor: 0 }
    const result = await douyinComments(data as unknown as Parameters<typeof douyinComments>[0], [], {
      requestMode: 'web-app',
      webAppSource: 'web-guest',
      skipReplies: true
    })
    expect(result.CommentsData).toHaveLength(1)
    expect(result.CommentsData[0].cid).toBe(cid)
    expect(result.CommentsData[0].text.nodes).toEqual([{ type: 'text', text: comment.text }])
    expect(result.CommentsData[0].replyComment).toBeUndefined()
    expect(runtime.replies).not.toHaveBeenCalled()
  })
})

describe('目标评论卡片仍保留多图与AI原值', () => {
  it('只跳过回复，不丢主评论的两图或ai_url资源对象', async () => {
    runtime.replies.mockClear()
    runtime.replies.mockRejectedValue(new Error('禁止目标卡片查回复'))
    runtime.headers.mockResolvedValue({ 'content-type': 'image/jpeg' })
    const first = 'https://example.test/target-0.jpg'
    const second = 'https://example.test/target-1.jpg'
    const aiUrl = { uri: 'ai-resource', url_list: ['https://example.test/ai.jpg'], width: 100, height: 80 }
    const target = {
      ...comment,
      is_ai_image: true,
      image_list: [
        { origin_url: { url_list: [first] }, is_ai_image: false },
        { origin_url: { url_list: [second] }, is_ai_image: true, ai_source_type: 0, ai_url: aiUrl }
      ]
    }
    const result = await douyinComments(
      { status_code: 0, comments: [target], has_more: 0, cursor: 0 } as unknown as Parameters<typeof douyinComments>[0],
      [],
      { requestMode: 'web-app', webAppSource: 'web-guest', skipReplies: true }
    )
    expect(result.CommentsData[0].cid).toBe(cid)
    expect(result.CommentsData[0].commentimages).toEqual([first, second])
    expect(result.CommentsData[0].commentImageAiFlags).toEqual([false, true])
    expect(result.CommentsData[0].commentImageAiSourceTypes).toEqual([undefined, 0])
    expect(result.CommentsData[0].commentImageAiUrls).toEqual([undefined, aiUrl])
    expect(result.image_url).toEqual([first, second])
    expect(result.CommentsData[0].replyComment).toBeUndefined()
    expect(runtime.replies).not.toHaveBeenCalled()
  })
})
