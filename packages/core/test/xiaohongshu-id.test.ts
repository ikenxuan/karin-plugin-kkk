import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())

vi.mock('node-karin/axios', () => ({ default: { get } }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn() } }))

import { getXiaohongshuID } from '@/platform/xiaohongshu/getID'

const noteId = '65a1b2c3000000000d00abcd'

describe('小红书和 RedNote 笔记链接', () => {
  beforeEach(() => {
    get.mockReset()
  })

  it.each([
    [`https://www.xiaohongshu.com/explore/${noteId}`, `https://www.xiaohongshu.com/explore/${noteId}`],
    [`https://www.xiaohongshu.com/discovery/item/${noteId}`, `https://www.xiaohongshu.com/discovery/item/${noteId}`],
    [`https://www.rednote.com/explore/${noteId}`, `https://www.rednote.com/explore/${noteId}`],
    [`https://www.rednote.com/discovery/item/${noteId}`, `https://www.rednote.com/discovery/item/${noteId}`],
    [`https://www.xiaohongshu.com/search_result/${noteId}`, `https://www.xiaohongshu.com/search_result/${noteId}`],
    [`https://www.rednote.com/search_result/${noteId}`, `https://www.rednote.com/search_result/${noteId}`],
    ['https://xhslink.cn/o/search', `https://www.xiaohongshu.com/search_result/${noteId}`],
    ['https://xhslink.com/abc', `https://www.rednote.com/explore/${noteId}`],
    ['https://xhslink.cn/o/abc', `https://www.rednote.com/discovery/item/${noteId}`]
  ])('解析 %s 的笔记 ID 和分享令牌', async (input, destination) => {
    get.mockResolvedValue({ request: { res: { responseUrl: `${destination}?xsec_token=note-token` } } })

    await expect(getXiaohongshuID(input)).resolves.toEqual({
      type: 'note',
      note_id: noteId,
      xsec_token: 'note-token'
    })
  })
})
