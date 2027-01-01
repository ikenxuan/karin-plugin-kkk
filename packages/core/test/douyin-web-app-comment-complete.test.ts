import { describe, expect, it, vi } from 'vitest'

vi.mock('@/module/utils/amagi/client', () => ({
  AmagiError: class extends Error {
    constructor(result: { error: { message: string } }) {
      super(result.error.message)
    }
  }
}))
import { fetchDouyinComments, fetchDouyinCommentReplies } from '../src/platform/douyin/content/commentApi'

const awemeId = '1000000000000000101'
const cid = '1000000000000000102'
const rootImages = Array.from({ length: 9 }, (_, index) => ({ origin_url: { url_list: [`https://example.test/root-${index}.jpg`] } }))
const replyImages = [
  { origin_url: { url_list: ['https://example.test/reply-0.jpg'] }, is_ai_image: false },
  {
    origin_url: { url_list: ['https://example.test/reply-1.jpg'] },
    is_ai_image: true,
    ai_source_type: 0,
    ai_url: { uri: 'ai', url_list: ['https://example.test/ai.jpg'], width: 20, height: 10 }
  }
]

describe('主评论九图与子评论两图统一 Web-App，失败不降级', () => {
  it.each(['web-cookie', 'web-guest'] as const)('%s主子评论均传web-app并保留全部图片顺序与AI对象', async (source) => {
    const root = { success: true, data: { comments: [{ cid, aweme_id: awemeId, image_list: rootImages }] } }
    const reply = { success: true, data: { comments: [{ cid: 'reply', image_list: replyImages, is_ai_image: true }] } }
    const accountRoot = vi.fn().mockResolvedValue(root)
    const guestRoot = vi.fn().mockResolvedValue(root)
    const accountReply = vi.fn().mockResolvedValue(reply)
    const guestReply = vi.fn().mockResolvedValue(reply)
    const native = vi.fn()
    const api = {
      web: { comments: accountRoot, commentReplies: accountReply, guest: { comments: guestRoot, commentReplies: guestReply } },
      app: { comments: native, commentReplies: native }
    } as unknown as Parameters<typeof fetchDouyinComments>[0]
    const page = await fetchDouyinComments(api, { aweme_id: awemeId, number: 50 }, false, true, source)
    const replies = await fetchDouyinCommentReplies(api, { aweme_id: awemeId, comment_id: cid, number: 3 }, page.options)
    expect(page.result.data.comments?.[0].image_list).toEqual(rootImages)
    expect(replies.data.comments?.[0].image_list).toEqual(replyImages)
    expect(source === 'web-cookie' ? accountRoot : guestRoot).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      number: 50,
      request_mode: 'web-app',
      ...(source === 'web-guest' ? { fallback_to_web: true } : {})
    })
    expect(source === 'web-cookie' ? accountReply : guestReply).toHaveBeenCalledExactlyOnceWith({
      aweme_id: awemeId,
      comment_id: cid,
      number: 3,
      request_mode: 'web-app',
      ...(source === 'web-guest' ? { fallback_to_web: true } : {})
    })
    expect(source === 'web-cookie' ? guestRoot : accountRoot).not.toHaveBeenCalled()
    expect(source === 'web-cookie' ? guestReply : accountReply).not.toHaveBeenCalled()
    expect(native).not.toHaveBeenCalled()
  })

  it.each([403, 429])('回复只带web-app选项遇HTTP%i也不能回普通Web或原生App', async (httpStatus) => {
    const failure = Object.assign(new Error('blocked'), { httpStatus, kind: 'risk' })
    const web = vi.fn().mockRejectedValue(failure)
    const native = vi.fn()
    const api = { web: { commentReplies: web }, app: { commentReplies: native } } as unknown as Parameters<
      typeof fetchDouyinCommentReplies
    >[0]
    await expect(
      fetchDouyinCommentReplies(api, { aweme_id: awemeId, comment_id: cid, number: 3 }, { requestMode: 'web-app', appFallback: true })
    ).rejects.toBe(failure)
    expect(web).toHaveBeenCalledExactlyOnceWith({ aweme_id: awemeId, comment_id: cid, number: 3, request_mode: 'web-app' })
    expect(native).not.toHaveBeenCalled()
  })

  it('回复只带web-app选项遇200空响应不能回普通Web或原生App', async () => {
    const failure = Object.assign(new Error('empty'), { httpStatus: 200, kind: 'parse', amagiCode: 'EMPTY_RESPONSE' })
    const web = vi.fn().mockRejectedValue(failure)
    const native = vi.fn()
    const api = { web: { commentReplies: web }, app: { commentReplies: native } } as unknown as Parameters<
      typeof fetchDouyinCommentReplies
    >[0]
    await expect(
      fetchDouyinCommentReplies(api, { aweme_id: awemeId, comment_id: cid, number: 3 }, { requestMode: 'web-app', appFallback: true })
    ).rejects.toBe(failure)
    expect(web).toHaveBeenCalledOnce()
    expect(native).not.toHaveBeenCalled()
  })
})
