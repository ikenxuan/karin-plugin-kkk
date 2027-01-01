import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/module/utils/amagi/client', () => ({ AmagiError: class extends Error {} }))
import { fetchDouyinWork } from '../src/platform/douyin/content/work'
import { getWorkTypeInfo } from '../src/platform/douyin/content/workType'
import { configurePublicationDataDirectory } from '../src/platform/douyin/publication'

const directory = mkdtempSync(join(tmpdir(), 'kkk-pr393-location-'))
beforeAll(() => {
  writeFileSync(
    join(directory, 'geonames-publish-countries.json'),
    JSON.stringify({ CN: { name_en: 'China', iso3: 'CHN', geoname_id: '1' } })
  )
  writeFileSync(
    join(directory, 'cn-publish-locations.json'),
    JSON.stringify({ '510600': { province: '四川省', city: '德阳市' }, '440100': { province: '广东省', city: '广州市' } })
  )
  configurePublicationDataDirectory(directory)
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))
const id = '1000000000000000101'

const shapes = [
  { name: '普通图集', image: { url_list: ['https://example.test/image.jpg'], clip_type: 2 } },
  { name: '动态图片图集', image: { url_list: ['https://example.test/image.webp'], clip_type: 2 } },
  {
    name: '实况图集',
    image: {
      url_list: ['https://example.test/image.jpg'],
      clip_type: 5,
      video: { play_addr: { url_list: ['https://example.test/live.mp4'] } }
    }
  },
  {
    name: '短片图集',
    image: {
      url_list: ['https://example.test/image.jpg'],
      clip_type: 4,
      video: { play_addr: { url_list: ['https://example.test/clip.mp4'] } }
    }
  }
]

describe('Web-App 图集和动图只读取作品自己的发布地', () => {
  it.each(shapes)('$name的四川510600解析为德阳市，媒体顺序与形态不改', async ({ image }) => {
    const detail = {
      aweme_id: id,
      aweme_type: 68,
      create_time: 1700000000,
      region: 'CN',
      city: '510600',
      ip_attribution: '四川',
      author: { nickname: '作者', ip_location: '广东' },
      images: [image],
      statistics: {}
    }
    const primary = vi.fn().mockResolvedValue({ success: true, data: { aweme_detail: detail } })
    const web = vi.fn()
    const api = { web: { work: web, guest: { webCookieWork: primary } }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: 'web-guest' })
    expect(result.data.aweme_detail.images).toEqual([image])
    expect(getWorkTypeInfo(result.data.aweme_detail).isImage).toBe(true)
    expect(result.data.aweme_detail.publication).toMatchObject({
      ip_location: '四川',
      publish_location: '四川省 · 德阳市',
      location: { location_level: 'city' }
    })
    expect(primary).toHaveBeenCalledTimes(1)
    expect(web).not.toHaveBeenCalled()
  })

  it('真实Web-App动态图集缺城市不重放同接口，保留原图序和IP', async () => {
    const detail = {
      aweme_id: id,
      aweme_type: 68,
      region: 'CN',
      city: '0',
      ip_attribution: '四川',
      images: [shapes[1].image],
      author: { nickname: '作者' },
      statistics: {}
    }
    const request = vi
      .fn()
      .mockResolvedValueOnce({ success: true, data: { aweme_detail: detail } })
      .mockResolvedValueOnce({
        success: true,
        data: { aweme_detail: { ...detail, city: '510600', images: [{ url_list: ['https://example.test/not-the-source.jpg'] }] } }
      })
    const api = { web: { guest: { webCookieWork: request } }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: 'web-guest' })
    expect(request).toHaveBeenCalledExactlyOnceWith({ aweme_id: id })
    expect(result.data.aweme_detail.images).toEqual(detail.images)
    expect(result.data.aweme_detail.city).toBe('0')
    expect(result.data.aweme_detail.publication).toMatchObject({
      ip_location: '四川',
      publish_location: '四川省',
      location: { location_level: 'province', downgrade_reason: 'city-missing' }
    })
  })

  it('真实Web-App图集只有四川时保留省级，不拿作者或city0猜城市', async () => {
    const detail = {
      aweme_id: id,
      aweme_type: 68,
      region: 'CN',
      city: '0',
      ip_attribution: '四川',
      images: [shapes[1].image],
      author: { city: '440100', ip_location: '广东' },
      statistics: {}
    }
    const request = vi.fn().mockResolvedValue({ success: true, data: { aweme_detail: detail } })
    const api = { web: { guest: { webCookieWork: request } }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: 'web-guest' })
    expect(request).toHaveBeenCalledTimes(1)
    expect(result.data.aweme_detail.publication).toMatchObject({
      ip_location: '四川',
      publish_location: '四川省',
      location: { location_level: 'province', downgrade_reason: 'city-missing' }
    })
    expect(result.data.aweme_detail.city).toBe('0')
  })
})

describe('城市是可选补充，不能丢掉已成功的主图集', () => {
  it.each([
    { kind: 'risk', httpStatus: 403, amagiCode: 'ACCESS_DENIED' },
    { kind: 'risk', httpStatus: 429, amagiCode: 'RATE_LIMITED' },
    { kind: 'network', amagiCode: 'NETWORK_ERROR' }
  ])('补充出现$amagiCode时不换身份、不重试，保留主作品', async (failure) => {
    const detail = {
      aweme_id: id,
      aweme_type: 68,
      region: 'CN',
      city: '0',
      ip_attribution: '四川',
      images: [shapes[2].image],
      author: { nickname: '作者' },
      statistics: {}
    }
    const request = vi
      .fn()
      .mockResolvedValueOnce({ success: true, data: { aweme_detail: detail } })
      .mockRejectedValueOnce(Object.assign(new Error('补充失败'), failure))
    const api = { web: { guest: { webCookieWork: request } }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: 'web-guest' })
    expect(request).toHaveBeenCalledTimes(1)
    expect(result.data.aweme_detail).toMatchObject(detail)
    expect(result.data.aweme_detail.images).toEqual(detail.images)
    expect(result.data.aweme_detail.publication).toMatchObject({ ip_location: '四川', publish_location: '四川省' })
  })

  it('补城市不改主作品缺失的IP字段', async () => {
    const detail = {
      aweme_id: id,
      aweme_type: 68,
      region: 'CN',
      city: '0',
      ip_attribution: '',
      images: [shapes[0].image],
      author: {},
      statistics: {}
    }
    const request = vi
      .fn()
      .mockResolvedValueOnce({ success: true, data: { aweme_detail: detail } })
      .mockResolvedValueOnce({ success: true, data: { aweme_detail: { ...detail, city: '510600', ip_attribution: '四川' } } })
    const api = { web: { guest: { webCookieWork: request } }, app: {} } as unknown as Parameters<typeof fetchDouyinWork>[0]
    const result = await fetchDouyinWork(api, id, { webAppSource: 'web-guest' })
    expect(result.data.aweme_detail.ip_attribution).toBe('')
    expect(request).toHaveBeenCalledExactlyOnceWith({ aweme_id: id })
    expect(result.data.aweme_detail.city).toBe('0')
    expect(result.data.aweme_detail.publication).toMatchObject({
      ip_location: null,
      publish_location: '中国',
      location: { downgrade_reason: 'city-missing' }
    })
  })
})
