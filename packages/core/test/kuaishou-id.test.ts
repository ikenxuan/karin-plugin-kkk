import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getKuaishouID } from '@/platform/kuaishou/getID'
import { kuaishouLink } from '@/platform/kuaishou/link'

const expand = vi.hoisted(() => vi.fn())
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getLongLink = expand
  }
}))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn() } }))

describe('快手作品链接', () => {
  beforeEach(() => {
    expand.mockReset()
  })

  it.each([
    'https://www.kuaishou.com/short-video/demo123?from=share#top',
    'https://kuaishou.com/short-video/demo123/',
    'https://m.gifshow.com/fw/photo/demo123',
    'https://v.chenzhongtech.com/fw/photo/demo123#top',
    'https://gifshow.com/fw/photo/demo123'
  ])('从分享文案选中首个快手链接，直接读取 %s', async (url) => {
    const message = `https://example.test/other 看这里 ${url}，https://v.kuaishou.com/other`
    expect(message.match(kuaishouLink)?.[0]).toBe(url)
    await expect(getKuaishouID(url)).resolves.toEqual({ type: 'one_work', photoId: 'demo123' })
    expect(expand).not.toHaveBeenCalled()
  })

  it.each([
    ['https://v.kuaishou.com/a-Z_1.2/?src=a%2Bb&k=1#demo', 'https://m.gifshow.com/fw/photo/demo123'],
    ['https://www.kuaishou.com/f/demo', 'https://www.kuaishou.com/short-video/demo123#top'],
    ['https://v.kuaishou.com/demo', 'https://m.kuaishou.com/share?photoId=demo123#top']
  ])('完整保留短链 %s 并识别展开结果', async (url, destination) => {
    expect(`快手 ${url} 打开`.match(kuaishouLink)?.[0]).toBe(url)
    expand.mockResolvedValue(destination)
    await expect(getKuaishouID(url)).resolves.toEqual({ type: 'one_work', photoId: 'demo123' })
    expect(expand).toHaveBeenCalledOnce()
  })

  it('作品地址优先读 photoId 参数，不混入片段', async () => {
    await expect(getKuaishouID('https://www.kuaishou.com/short-video/demo?photoId=chosen#top')).resolves.toEqual({
      type: 'one_work',
      photoId: 'chosen'
    })
  })

  it('短链没有落到作品页时停止解析', async () => {
    expand.mockResolvedValue('https://www.kuaishou.com/profile/demo')
    await expect(getKuaishouID('https://v.kuaishou.com/demo')).rejects.toThrow('无法获取作品ID')
  })

  it('接受转义的分享链接，排除无关域名与非作品路径', () => {
    expect(String.raw`https:\/\/m.gifshow.com\/fw\/photo\/demo123`).toMatch(kuaishouLink)
    expect('https://notgifshow.com/fw/photo/demo123 https://gifshow.com/profile/demo123 https://v.kuaishou.com.test/demo').not.toMatch(
      kuaishouLink
    )
  })
})
