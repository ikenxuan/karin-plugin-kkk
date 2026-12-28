/** 仅作品顶层字段；不是作者资料、评论 IP 或拍摄位置。 */
export interface PublishLocationFields {
  readonly ip_attribution?: string | null
  readonly city?: string | number | null
  readonly region?: string | null
}

export type PublishLocationLevel = 'unknown' | 'country' | 'province' | 'city' | 'administrative-area'
export type PublishLocationSource = 'none' | 'work-ip-attribution' | 'work-region' | 'cn-offline-table' | 'geonames-offline'
export type PublishLocationDowngradeReason =
  | 'no-work-fields'
  | 'no-reliable-country'
  | 'country-conflict'
  | 'city-missing'
  | 'invalid-city-code'
  | 'unknown-city-code'
  | 'city-country-conflict'
  | 'province-conflict'
  | 'unrecognized-ip-attribution'
  | 'domestic-attribution-unverified'
  | 'global-data-unavailable'
  | 'unsupported-feature'

export interface PublishLocation {
  /** 有效原字段原样保留（包括空值、大小写、空白和数字类型）；不复制其他字段。 */
  raw: PublishLocationFields
  ip_attribution: string | null
  city: string | number | null
  city_code: string | null
  region: string | null
  country_code: string | null
  country_name: string | null
  country_source: 'work-ip-attribution' | 'work-region' | null
  country_conflict: boolean
  province: string | null
  city_name: string | null
  city_name_original: string | null
  area_name: string | null
  area_name_original: string | null
  location_level: PublishLocationLevel
  publish_location: string | null
  /** 名称补全来自离线外部字典，绝不是抖音下发的省市名称字段。 */
  location_source: PublishLocationSource
  city_mapping: 'unresolved' | 'country-only' | 'province-only' | 'cn-table-and-attribution-match' | 'geonames-id-and-country-match'
  downgrade_reason: PublishLocationDowngradeReason | null
  geoname_id: string | null
  feature_code: string | null
  admin1_geoname_id: string | null
  admin2_geoname_id: string | null
}

export interface PublishLocationResolverOptions {
  /** 指定离线字典的绝对路径或 file URL。未指定时使用启动时已校验的版本。 */
  dataDirectory?: string | URL
}

/** 接收作品字段对象或 { aweme_detail: 作品 }；不会遍历其他路径或自动取数。 */
export type PublishLocationResolver = (input: unknown) => PublishLocation
