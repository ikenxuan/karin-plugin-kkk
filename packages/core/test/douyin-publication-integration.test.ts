import { describe, expect, it } from 'vitest'

import { resolvePublishLocation, createPublishLocationResolver } from '../src/platform/douyin/publication'
import { usePublicationFixture } from './douyin-publication-fixture'

usePublicationFixture()

describe('插件独立作品属地入口', () => {
  it('只使用作品字段匹配国内省市，保留原值不从作者或请求补齐', () => {
    const fields = { ip_attribution: ' 广东 ', city: 441900, region: 'cn' }
    const result = resolvePublishLocation({ aweme_detail: fields, author: { region: 'TH' } })
    expect(result.raw).toEqual(fields)
    expect(result.publish_location).toBe('广东省 · 东莞市')
    expect(result.location_source).toBe('cn-offline-table')
    expect(resolvePublishLocation({ author: { region: 'TH', city: '1606588' } }).country_code).toBeNull()
  })
  it('GeoNames行政区不能冒充城市，国家冲突不猜地址', () => {
    const result = resolvePublishLocation({ ip_attribution: '泰国', city: '1606587', region: 'TH' })
    expect(result.city_name).toBeNull()
    expect(result.area_name).toBe('沙没沙空府')
    expect(result.location_level).toBe('administrative-area')
    expect(resolvePublishLocation({ ip_attribution: '泰国', city: '1606588', region: 'US' }).downgrade_reason).toBe('country-conflict')
  })
  it('创建解析器以及无证据输入不读取字典', () => {
    const resolve = createPublishLocationResolver({ dataDirectory: '/not-existing/fixture-only' })
    expect(resolve({}).downgrade_reason).toBe('no-work-fields')
  })
})
