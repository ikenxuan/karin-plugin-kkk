import { describe, expect, it, vi } from 'vitest'

vi.mock('@/module/utils/amagi/client', () => ({
  AmagiError: class extends Error {
    constructor(result: { error: { message: string } }) {
      super(result.error.message)
    }
  }
}))
import { fetchDouyinWork } from '../src/platform/douyin/content/work'

const id = '1000000000000000101'
const detail = {
  aweme_id: id,
  aweme_type: 0,
  ip_attribution: '广东',
  create_time: 1700000000,
  author: { nickname: '示例作者' },
  statistics: { digg_count: 1 },
  video: {
    play_addr: { url_list: ['https://example.test/video.mp4'] },
    bit_rate: [{ play_addr: { url_list: ['https://example.test/video.mp4'] } }]
  }
}

describe('Web-App 已完整的视频不能被冗余普通详情请求拖垮', () => {
  it.each(['web-cookie', 'web-guest'] as const)('%s来源一次取得完整视频后不另发Web详情', async (source) => {
    const primary = vi.fn().mockResolvedValue({ success: true, data: { aweme_detail: detail } })
    const web = vi.fn().mockRejectedValue(Object.assign(new Error('冗余请求空体'), { amagiCode: 'EMPTY_RESPONSE', kind: 'auth' }))
    const api = {
      web: { work: web, guest: { webCookieWork: primary, work: web } },
      app: { webCookieWork: primary }
    } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: source })
    expect(result.data.aweme_detail).toMatchObject(detail)
    expect(primary).toHaveBeenCalledExactlyOnceWith({ aweme_id: id })
    expect(web).not.toHaveBeenCalled()
  })
})

describe('Web-App 直接播放地址也属于完整视频', () => {
  it.each(['web-cookie', 'web-guest'] as const)('%s只有play_addr也不重复请求详情', async (source) => {
    const direct = { ...detail, video: { play_addr: detail.video.play_addr } }
    const primary = vi.fn().mockResolvedValue({ success: true, data: { aweme_detail: direct } })
    const web = vi.fn().mockRejectedValue(Object.assign(new Error('不应请求'), { httpStatus: 403, kind: 'risk' }))
    const api = {
      web: { work: web, guest: { webCookieWork: primary, work: web } },
      app: { webCookieWork: primary }
    } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: source })
    expect(result.data.aweme_detail).toMatchObject(direct)
    expect(primary).toHaveBeenCalledOnce()
    expect(web).not.toHaveBeenCalled()
  })
})
