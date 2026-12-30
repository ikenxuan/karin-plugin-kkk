import { describe, expect, it } from 'vitest'

import { resolvePublishLocation } from '../src/platform/douyin/publication'
import { usePublicationFixture } from './douyin-publication-fixture'

usePublicationFixture()

describe('作品发布属地（独立离线入口）', () => {
  it('从 aweme_detail 读取国内省市并原样保留作品字段', () => {
    const fields = { ip_attribution: ' 广东 ', city: 441900, region: 'cn' }
    const result = resolvePublishLocation({ aweme_detail: fields })
    expect(result.raw).toEqual(fields)
    expect(result).toMatchObject({
      ip_attribution: ' 广东 ',
      city: 441900,
      city_code: '441900',
      region: 'cn',
      country_code: 'CN',
      country_name: '中国',
      province: '广东省',
      city_name: '东莞市',
      publish_location: '广东省 · 东莞市',
      location_source: 'cn-offline-table',
      downgrade_reason: null
    })
  })

  it.each(['IP属地：广东', 'IP属地: 广东'])('作品 IP 前缀只在省市匹配时去除，保留原文：%s', (ip_attribution) => {
    const fields = { ip_attribution, city: '441900', region: 'CN' }
    const result = resolvePublishLocation({ aweme_detail: fields })
    expect(result.raw).toEqual(fields)
    expect(result).toMatchObject({
      ip_attribution,
      publish_location: '广东省 · 东莞市',
      location_level: 'city',
      location_source: 'cn-offline-table',
      downgrade_reason: null
    })
  })

  it.each([
    [{ ip_attribution: '北京', city: '110000', region: 'CN' }, '北京市', null],
    [{ ip_attribution: '江苏', city: '320400', region: '' }, '江苏省 · 常州市', '常州市']
  ])('国内已验证省市和直辖市正确处理：%j', (work, label, city) => {
    const result = resolvePublishLocation(work)
    expect(result.publish_location).toBe(label)
    expect(result.city_name).toBe(city)
    expect(result.country_code).toBe('CN')
  })

  it.each([
    ['泰国', 'TH', '1606588', '沙没沙空', 'Samut Sakhon', '沙没沙空府'],
    ['澳大利亚', 'AU', '2174003', '布里斯班', 'Brisbane', 'Queensland'],
    ['澳大利亚', 'AU', '2147714', '悉尼', 'Sydney', '新南威尔士州'],
    ['日本', 'JP', '1850147', '东京', 'Tokyo', '东京都'],
    ['美国', 'US', '5128581', '紐約市', 'New York City', '纽约州']
  ])('全球按作品国家和 GeoNamesID 查询 %s/%s', (name, country, code, city, original, province) => {
    const result = resolvePublishLocation({ ip_attribution: name, city: code, region: country })
    expect(result).toMatchObject({
      country_code: country,
      city_name: city,
      city_name_original: original,
      province,
      area_name: null,
      location_level: 'city',
      location_source: 'geonames-offline',
      city_mapping: 'geonames-id-and-country-match',
      downgrade_reason: null,
      geoname_id: code
    })
    expect(result.publish_location).toBe(`${name} · ${city}`)
  })

  it.each([
    ['越南', 'VN', '1904960', 'Thanh Pho Phu Quoc', 'ADM2'],
    ['法国', 'FR', '2968815', 'Paris', 'ADM2'],
    ['泰国', 'TH', '1606587', '沙没沙空府', 'ADM1']
  ])('GeoNames %s 行政区不能冒充城市', (name, country, code, area, feature) => {
    const result = resolvePublishLocation({ ip_attribution: name, city: code, region: country })
    expect(result).toMatchObject({
      city_name: null,
      city_name_original: null,
      area_name: area,
      location_level: 'administrative-area',
      feature_code: feature
    })
    expect(result.publish_location).toBe(`${name} · ${area}`)
  })

  it.each([
    [{ ip_attribution: '泰国', city: '999999999', region: 'TH' }, '泰国', 'unknown-city-code'],
    [{ ip_attribution: '泰国', city: null, region: 'TH' }, '泰国', 'city-missing'],
    [{ ip_attribution: '泰国', city: '0', region: 'TH' }, '泰国', 'city-missing'],
    [{ ip_attribution: '日本', city: '1606588', region: 'JP' }, '日本', 'city-country-conflict'],
    [{ ip_attribution: '泰国', city: '1606588', region: 'US' }, '泰国', 'country-conflict'],
    [{ ip_attribution: '江苏', city: '320400', region: 'TH' }, '中国', 'country-conflict'],
    [{ city: '441900', region: 'CN' }, '中国', 'domestic-attribution-unverified'],
    [{ ip_attribution: '未知属地', city: '1606588', region: 'TH' }, '泰国', 'unrecognized-ip-attribution'],
    [{ ip_attribution: '泰国', city: 'constructor', region: 'TH' }, '泰国', 'invalid-city-code']
  ])('城市缺失/未知/国家或省份冲突降级到可靠国家：%j', (work, label, reason) => {
    const result = resolvePublishLocation(work)
    expect(result).toMatchObject({
      publish_location: label,
      city_name: null,
      province: null,
      area_name: null,
      location_level: 'country',
      city_mapping: 'country-only',
      downgrade_reason: reason
    })
    expect(result.raw).toEqual(work)
  })

  it.each([
    [{ city: '1606588' }, 'no-reliable-country'],
    [{ ip_attribution: '未知属地', city: '1606588', region: 'ZZ' }, 'no-reliable-country'],
    [{}, 'no-work-fields']
  ])('无可靠国家不从 city 孤码或未知属地猜测：%j', (work, reason) => {
    const result = resolvePublishLocation(work)
    expect(result).toMatchObject({
      country_code: null,
      country_name: null,
      city_name: null,
      publish_location: null,
      location_level: 'unknown',
      downgrade_reason: reason
    })
  })

  it('缺 ip 时作品 region 可补国家，缺 region 时已识别 ip 国家可补城市', () => {
    expect(resolvePublishLocation({ city: '1606588', region: 'TH' })).toMatchObject({
      country_code: 'TH',
      country_source: 'work-region',
      city_name: '沙没沙空'
    })
    expect(resolvePublishLocation({ ip_attribution: '泰国', city: '1606588' })).toMatchObject({
      country_code: 'TH',
      country_source: 'work-ip-attribution',
      city_name: '沙没沙空'
    })
    expect(resolvePublishLocation({ region: 'VU' }).publish_location).toBe('瓦努阿图')
  })

  it('国家识别支持 ISO3、英文和特殊地区，但仍核对作品国家', () => {
    expect(resolvePublishLocation({ ip_attribution: 'Thailand', city: '1606588', region: 'TH' }).country_code).toBe('TH')
    expect(resolvePublishLocation({ ip_attribution: 'THA', city: '1606588' }).city_name).toBe('沙没沙空')
    expect(resolvePublishLocation({ ip_attribution: '中国香港', city: '1819729', region: 'HK' })).toMatchObject({
      country_code: 'HK',
      city_name: '香港'
    })
  })

  it.each([
    [{ ip_attribution: '广东', region: 'CN' }, '广东省', null, 'city-missing'],
    [{ ip_attribution: '广东', city: null }, '广东省', null, 'city-missing'],
    [{ ip_attribution: '广东', city: '441999', region: 'CN' }, '广东省', '441999', 'unknown-city-code'],
    [{ ip_attribution: '广东', city: 'invalid', region: 'CN' }, '广东省', 'invalid', 'invalid-city-code'],
    [{ ip_attribution: '江苏', city: '441900', region: 'CN' }, '江苏省', '441900', 'province-conflict']
  ])('可靠国内作品 IP 省在缺失/未知/非法/冲突 city 时保留，不猜城市：%j', (work, province, code, reason) => {
    const result = resolvePublishLocation({ aweme_detail: work })
    expect(result).toMatchObject({
      raw: work,
      country_code: 'CN',
      country_name: '中国',
      province,
      city_code: code,
      city_name: null,
      area_name: null,
      publish_location: province,
      location_level: 'province',
      location_source: 'work-ip-attribution',
      city_mapping: 'province-only',
      downgrade_reason: reason
    })
  })

  it.each([
    ['塞尔维亚', 'RS'],
    ['库拉索', 'CW']
  ])('历史国家码的 ICU 别名不能覆盖可靠现代国家：%s', (name, country) => {
    expect(resolvePublishLocation({ ip_attribution: name, region: country })).toMatchObject({
      country_code: country,
      country_conflict: false,
      country_name: name
    })
  })

  it('只读作品顶层，不把作者、评论、GPS、请求 region 误用为作品证据', () => {
    const input = {
      author: { ip_attribution: '泰国', city: '1606588', region: 'TH' },
      comments: [{ ip_label: '泰国', city: '1606588' }],
      location: { latitude: 13.5, longitude: 100.2 },
      request: { region: 'TH' }
    }
    expect(resolvePublishLocation(input)).toMatchObject({ raw: {}, country_code: null, publish_location: null })
    expect(resolvePublishLocation({ ...input, aweme_detail: { city: '1606588', author: input.author } })).toMatchObject({
      raw: { city: '1606588' },
      country_code: null,
      publish_location: null
    })
    expect(resolvePublishLocation({ region: 'TH', aweme_detail: null }).country_code).toBeNull()
  })

  it('无效输入与继承的字段不用于发布属地，也不修改原输入', () => {
    for (const input of [null, undefined, [], 'TH', 1, Object.create({ region: 'TH', city: '1606588' })]) {
      expect(resolvePublishLocation(input).country_code).toBeNull()
    }
    const work = Object.freeze({ ip_attribution: null, city: ' 1606588 ', region: 'th' })
    const result = resolvePublishLocation(work)
    expect(result.raw).toEqual(work)
    expect(result.city_code).toBe('1606588')
    expect(result.city_name).toBe('沙没沙空')
  })
})
