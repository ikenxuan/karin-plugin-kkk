import { PublishLocationData } from './data'
import type { CountryTable, DomesticTable, GeoPlace } from './data'
import type { PublishLocation, PublishLocationDowngradeReason, PublishLocationFields, PublishLocationResolver } from './types'

const normalizeProvince = (value: string): string => value.replace(/(?:特别行政区|壮族自治区|回族自治区|维吾尔自治区|自治区|省|市)$/, '')
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const own = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const readFields = (input: unknown): PublishLocationFields => {
  if (!record(input)) return {}
  // 有 aweme_detail 时只读该对象；缺详情不退回响应信封的同名字段。
  const work = own(input, 'aweme_detail') ? input.aweme_detail : input
  if (!record(work)) return {}
  const raw: { ip_attribution?: string | null; city?: string | number | null; region?: string | null } = {}
  if (own(work, 'ip_attribution') && (typeof work.ip_attribution === 'string' || work.ip_attribution === null))
    raw.ip_attribution = work.ip_attribution
  if (own(work, 'region') && (typeof work.region === 'string' || work.region === null)) raw.region = work.region
  if (
    own(work, 'city') &&
    (typeof work.city === 'string' ||
      work.city === null ||
      (typeof work.city === 'number' && Number.isSafeInteger(work.city) && work.city >= 0))
  )
    raw.city = work.city
  return raw
}

const baseResult = (raw: PublishLocationFields): PublishLocation => {
  const cityCode = raw.city == null ? null : String(raw.city).trim() || null
  return {
    raw,
    ip_attribution: raw.ip_attribution ?? null,
    city: raw.city ?? null,
    city_code: cityCode,
    region: raw.region ?? null,
    country_code: null,
    country_name: null,
    country_source: null,
    country_conflict: false,
    province: null,
    city_name: null,
    city_name_original: null,
    area_name: null,
    area_name_original: null,
    location_level: 'unknown',
    publish_location: null,
    location_source: 'none',
    city_mapping: 'unresolved',
    downgrade_reason: 'no-reliable-country',
    geoname_id: null,
    feature_code: null,
    admin1_geoname_id: null,
    admin2_geoname_id: null
  }
}

const COUNTRY_ALIASES: Readonly<Record<string, string>> = {
  中国: 'CN',
  中国大陆: 'CN',
  中华人民共和国: 'CN',
  中国香港: 'HK',
  香港: 'HK',
  中国澳门: 'MO',
  澳门: 'MO',
  中国台湾: 'TW',
  台湾: 'TW',
  美国: 'US',
  英国: 'GB',
  韩国: 'KR',
  朝鲜: 'KP',
  俄罗斯: 'RU',
  老挝: 'LA',
  越南: 'VN',
  土耳其: 'TR',
  uk: 'GB',
  usa: 'US'
}

const countryIndex = (countries: CountryTable): { names: Map<string, string>; display: Map<string, string> } => {
  const names = new Map<string, string>()
  const display = new Map<string, string>()
  const labels = new Intl.DisplayNames(['zh-Hans'], { type: 'region', fallback: 'none' })
  for (const [code, country] of Object.entries(countries)) {
    // ICU 把历史 CS/AN 代码重定向到现代 RS/CW，不能让历史别名覆盖现代国家证据。
    const name = (code === 'CS' || code === 'AN' ? country.name_en : labels.of(code)) ?? country.name_en
    display.set(code, name)
    for (const alias of [code, country.iso3, country.name_en, name]) names.set(alias.toLowerCase(), code)
  }
  for (const [alias, code] of Object.entries(COUNTRY_ALIASES)) if (own(countries, code)) names.set(alias.toLowerCase(), code)
  return { names, display }
}

const provinceIndex = (table: DomesticTable): Map<string, string> => {
  const provinces = new Map<string, string>()
  for (const place of Object.values(table)) provinces.set(normalizeProvince(place.province), place.province)
  return provinces
}

const downgrade = (result: PublishLocation, reason: PublishLocationDowngradeReason): PublishLocation => {
  result.downgrade_reason = reason
  result.city_mapping = result.province ? 'province-only' : result.country_code ? 'country-only' : 'unresolved'
  return result
}

const joinLocation = (...parts: Array<string | null>): string => [...new Set(parts.filter((x): x is string => !!x))].join(' · ')
const geoName = (place: GeoPlace): string => place[2] || place[1]

/** 不从孤立 city 码反推国家，且不触及任何网络或作者路径。 */
export const createResolver = (directory?: string | URL): PublishLocationResolver => {
  const data = directory ? new PublishLocationData(directory) : undefined
  return (input: unknown): PublishLocation => {
    const raw = readFields(input)
    const result = baseResult(raw)
    const attribution = text(raw.ip_attribution).replace(/^IP属地[：:]?\s*/, '')
    const region = text(raw.region).toUpperCase()
    const cityCode = result.city_code
    if (!attribution && !region && !cityCode) return downgrade(result, 'no-work-fields')

    if (!data) return downgrade(result, 'global-data-unavailable')
    const countryTable = data.countries()
    const countries = countryIndex(countryTable)
    const domesticTable = data.domestic()
    const provinces = provinceIndex(domesticTable)
    const attributionCountry = countries.names.get(attribution.toLowerCase()) ?? null
    const attributionProvince = provinces.get(normalizeProvince(attribution)) ?? null
    const attributionEvidence = attributionCountry ?? (attributionProvince ? 'CN' : null)
    // region 必须是作品下发的国家/地区代码；不能从客户端请求 region、作者等补入。
    const regionCountry = /^[A-Z]{2}$/.test(region) && own(countryTable, region) ? region : null
    const country = attributionEvidence ?? regionCountry
    const conflict = !!attributionEvidence && !!regionCountry && attributionEvidence !== regionCountry
    if (!country) return result

    result.country_code = country
    result.country_name = countries.display.get(country) ?? countryTable[country].name_en
    result.country_source = attributionEvidence ? 'work-ip-attribution' : 'work-region'
    result.country_conflict = conflict
    result.location_source = result.country_source
    result.publish_location = result.country_name
    result.location_level = 'country'
    result.city_mapping = 'country-only'
    if (conflict) return downgrade(result, 'country-conflict')
    // 已识别作品 IP 省本身就是可靠省级证据。city 无效只撤去城市，不能丢掉已知省。
    if (country === 'CN' && attributionProvince) {
      result.province = attributionProvince
      result.publish_location = attributionProvince
      result.location_level = 'province'
    }
    if (!cityCode || cityCode === '0') return downgrade(result, 'city-missing')
    if (!/^[1-9]\d*$/.test(cityCode)) return downgrade(result, 'invalid-city-code')

    if (country === 'CN') {
      const place = /^\d{6}$/.test(cityCode) && own(domesticTable, cityCode) ? domesticTable[cityCode] : null
      if (!place) return downgrade(result, 'unknown-city-code')
      // 国内表要同时有匹配的作品省级 IP 属地；仅 CN + 六位码不当作省市证据。
      if (!attributionProvince) return downgrade(result, 'domestic-attribution-unverified')
      if (attributionProvince !== place.province) return downgrade(result, 'province-conflict')
      result.province = place.province
      result.city_name = place.city
      result.location_level = place.city ? 'city' : 'province'
      result.publish_location = joinLocation(place.province, place.city)
      result.location_source = 'cn-offline-table'
      result.city_mapping = 'cn-table-and-attribution-match'
      result.downgrade_reason = null
      return result
    }

    // 非空但无法识别的属地不能证明与 region 同国；仍保留可靠 region 国家，但不补城市。
    if (attribution && !attributionCountry) return downgrade(result, 'unrecognized-ip-attribution')
    const global = data.global(cityCode)
    if (!global.available) return downgrade(result, 'global-data-unavailable')
    const place = global.place
    if (!place) return downgrade(result, 'unknown-city-code')
    if (place[0] !== country) return downgrade(result, 'city-country-conflict')
    const feature = place[3]
    const isCity = feature.startsWith('P.')
    const isArea = feature === 'ADM1' || feature === 'ADM2'
    if (!isCity && !isArea) return downgrade(result, 'unsupported-feature')

    result.geoname_id = cityCode
    result.feature_code = feature
    result.admin1_geoname_id = place[4]
    result.admin2_geoname_id = place[5]
    result.location_level = isCity ? 'city' : 'administrative-area'
    result.city_name = isCity ? geoName(place) : null
    result.city_name_original = isCity ? place[1] : null
    result.area_name = isArea ? geoName(place) : null
    result.area_name_original = isArea ? place[1] : null
    // 父级名称同样核对国家与 ADM1；不把 ADM2 冒充城市。
    const parent = place[4] ? data.global(place[4]).place : null
    if (parent && parent[0] === country && parent[3] === 'ADM1') result.province = geoName(parent)
    if (feature === 'ADM1') result.province = geoName(place)
    result.publish_location = joinLocation(result.country_name, geoName(place))
    result.location_source = 'geonames-offline'
    result.city_mapping = 'geonames-id-and-country-match'
    result.downgrade_reason = null
    return result
  }
}
