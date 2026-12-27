import { describe, expect, it } from 'vitest'

import { resolveDouyinWorkPublication } from '../src/platform/douyin/publication'
import { usePublicationFixture } from './douyin-publication-fixture'

usePublicationFixture()

describe('插件独立作品发布时间／IP归属地／发布地', () => {
  it('原始秒数、作品IP和发布地分离，作者或评论不能覆盖', () => {
    const work = Object.freeze({
      create_time: 1700000000,
      ip_attribution: ' 广东 ',
      city: '441900',
      region: 'CN',
      author: { ip_location: '美国', region: 'US' },
      comments: [{ ip_label: '日本' }]
    })
    const result = resolveDouyinWorkPublication({ aweme_detail: work })
    expect(result).toMatchObject({
      create_time: 1700000000,
      time_status: 'valid',
      ip_attribution: ' 广东 ',
      ip_location: '广东',
      publish_location: '广东省 · 东莞市'
    })
    expect(result.raw).toEqual({ create_time: 1700000000, ip_attribution: ' 广东 ', city: '441900', region: 'CN' })
    expect(result.create_time_text).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    expect(result.location.location_source).toBe('cn-offline-table')
    expect(work.ip_attribution).toBe(' 广东 ')
  })
  it('只有region和城市时可补发布地，但不能伪造成作品IP属地', () => {
    expect(resolveDouyinWorkPublication({ create_time: 1700000000, region: 'TH', city: '1606588' })).toMatchObject({
      ip_location: null,
      publish_location: '泰国 · 沙没沙空'
    })
    expect(
      resolveDouyinWorkPublication({ author: { create_time: 1700000000, ip_location: '泰国', region: 'TH', city: '1606588' } })
    ).toMatchObject({ create_time: null, time_status: 'missing', ip_location: null, publish_location: null })
  })
  it.each([null, undefined, '', '1700000000', 1700000000000, Number.NaN, Number.POSITIVE_INFINITY, -1, 0, true, {}])(
    '非法或缺失秒数不猜时间／不转换毫秒：%j',
    (create_time) => {
      const result = resolveDouyinWorkPublication({ create_time })
      expect(result.create_time).toBeNull()
      expect(result.create_time_text).toBeNull()
      expect(result.time_status).toBe(create_time == null ? 'missing' : 'invalid')
    }
  )
  it('兼容作品顶层ip_location仅作IP文字，不用作映射国家证据或作者回填', () => {
    expect(resolveDouyinWorkPublication({ ip_location: 'IP属地：江苏' })).toMatchObject({ ip_location: '江苏', publish_location: null })
    expect(resolveDouyinWorkPublication({ ip_attribution: '', ip_location: '美国' }).ip_location).toBeNull()
  })
})
