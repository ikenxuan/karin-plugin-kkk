import type { Message } from 'node-karin'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ responseUrl: '', get: vi.fn() }))
vi.mock('node-karin/axios', () => ({ default: { get: runtime.get } }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn() } }))

import { getDouyinID } from '@/platform/douyin/getID'

beforeEach(() => {
  vi.clearAllMocks()
  runtime.get.mockImplementation(async () => ({ request: { res: { responseUrl: runtime.responseUrl } } }))
})

describe('slides分享仍是单作品：不猜视频或图集类型', () => {
  it('短链首跳slides路径保留精确字符串ID', async () => {
    // 模拟短链的 302 跳转，不请求作品媒体。
    runtime.responseUrl = 'https://www.iesdouyin.com/share/slides/1000000000000000210/'
    expect(await getDouyinID({} as Message, 'https://v.douyin.com/Mo_Slide001/', false)).toEqual({
      type: 'one_work',
      aweme_id: '1000000000000000210'
    })
    expect(runtime.get).toHaveBeenCalledTimes(1)
  })

  it.each(['video', 'note', 'article'])('%s普通作品路径不被slides兼容改坏', async (shape) => {
    runtime.responseUrl = `https://www.iesdouyin.com/share/${shape}/1000000000000000210/`
    expect(await getDouyinID({} as Message, 'https://v.douyin.com/offline/', false)).toEqual({
      type: 'one_work',
      aweme_id: '1000000000000000210'
    })
  })
})
