import { describe, expect, it, vi } from 'vitest'
vi.mock('@/module/utils/amagi/client', () => ({
  AmagiError: class extends Error {
    amagiCode: string
    constructor(result: any) {
      super(result.error.message)
      this.amagiCode = result.error.code
    }
  }
}))
import { fetchDouyinComments, fetchDouyinCommentReplies } from '../src/platform/douyin/content/commentApi'
import { requireDouyinWebAppResult } from '../src/platform/douyin/content/webApp'
const meta = { endpoint: 'douyin.comments', attempts: 1 }
const failure = {
  success: false,
  message: 'empty',
  error: { code: 'EMPTY_RESPONSE', kind: 'parse', message: 'empty', retryable: false },
  meta
}
const api = (result: any) => ({
  web: {
    comments: vi.fn().mockResolvedValue(result),
    commentReplies: vi.fn().mockResolvedValue(result),
    guest: { comments: vi.fn().mockResolvedValue(result), commentReplies: vi.fn().mockResolvedValue(result) }
  },
  app: { comments: vi.fn(), commentReplies: vi.fn() }
})
describe('真实评论成功信封非空边界', () => {
  it.each([null, undefined])('success=true但data=%s不能冒成功', (data) => {
    expect(() => requireDouyinWebAppResult({ success: true, data, message: 'ok', meta } as never)).toThrow('接口未返回有效数据')
  })
  it('有效空评论数组仍为成功，不为了凑图回退', () => {
    expect(requireDouyinWebAppResult({ success: true, data: { comments: [] }, message: 'ok', meta } as never).data).toEqual({
      comments: []
    })
  })
  it.each(['web-cookie', 'web-guest'] as const)('%s主评论原失败必须抛，不转原生', async (source) => {
    const client = api(failure)
    await expect(fetchDouyinComments(client as never, { aweme_id: '1', number: 50 }, false, false, source)).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE'
    })
    expect(client.app.comments).not.toHaveBeenCalled()
  })
  it.each(['web-cookie', 'web-guest'] as const)('%s回复失败不变成无评论成功', async (source) => {
    const client = api(failure)
    await expect(
      fetchDouyinCommentReplies(
        client as never,
        { aweme_id: '1', comment_id: '2', number: 3 },
        { requestMode: 'web-app', webAppSource: source }
      )
    ).rejects.toMatchObject({ amagiCode: 'EMPTY_RESPONSE' })
    expect(client.app.commentReplies).not.toHaveBeenCalled()
  })
})
