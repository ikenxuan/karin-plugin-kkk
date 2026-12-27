import type { Message } from 'node-karin'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ get: vi.fn(), debug: vi.fn(), warn: vi.fn() }))
vi.mock('node-karin/axios', () => ({ default: { get: runtime.get } }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: runtime.debug, warn: runtime.warn } }))
import { getDouyinID } from '../src/platform/douyin/getID'

describe('通过模拟 302 跳转识别原声分享短链的音乐 ID', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  it.each([
    ['https://v.douyin.com/MockMusic01/', '1000000000000000007'],
    ['https://v.douyin.com/Mock-Music2/', '1000000000000000008']
  ])('%s 原声ID保留数字字符串精度，不错误归为作品', async (url, id) => {
    runtime.get.mockResolvedValue({ request: { res: { responseUrl: `https://www.iesdouyin.com/share/music/${id}` } } })
    const result = await getDouyinID({} as Message, url)
    expect(result).toEqual({ type: 'music_work', music_id: id })
    expect(runtime.get).toHaveBeenCalledExactlyOnceWith(url, expect.any(Object))
    expect(runtime.debug).toHaveBeenCalledWith(result)
  })
})
