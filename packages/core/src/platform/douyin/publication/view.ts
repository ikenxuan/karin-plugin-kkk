import type { PublishLocation, PublishLocationFields, PublishLocationResolver } from './types'

export interface DouyinWorkPublication {
  /** 经类型筛选的作品原始字段；不包含作者或评论信息。 */
  raw: PublishLocationFields & { readonly create_time?: number | null }
  /** 可展示的 Unix 秒数，非法／缺失时为 null；不自动将毫秒换算成秒。 */
  create_time: number | null
  /** 使用插件运行环境的本地时区，仅用于显示，不覆盖 create_time。 */
  create_time_text: string | null
  time_status: 'valid' | 'missing' | 'invalid'
  ip_attribution: string | null
  /** 仅来自作品 IP 文本，不用 region、作者或离线城市填充。 */
  ip_location: string | null
  /** 插件详情来源 metadata，非平台字段；unknown 保留旧无标记数据的兼容映射。 */
  detail_source: 'web' | 'web-mobile' | 'web-app' | 'unknown'
  /** 插件离线映射结果，不是抖音原始响应字段；未验证的移动 Web 来源不展示。 */
  publish_location: string | null
  location: PublishLocation
}

/** 只格式化海报展示文本；国家级结果明确粒度，不改原始字段或地区映射结果。 */
export const formatDouyinPublishLocation = (publication: DouyinWorkPublication): string | undefined => {
  const location = publication.publish_location
  if (!location) return undefined
  return publication.location.location_level === 'country' ? `${location}（仅国家/地区）` : location
}

const record = (input: unknown): input is Record<string, unknown> => input !== null && typeof input === 'object' && !Array.isArray(input)
const own = (input: object, key: string): boolean => Object.prototype.hasOwnProperty.call(input, key)
const workOf = (input: unknown): Record<string, unknown> => {
  if (!record(input)) return {}
  const work = own(input, 'aweme_detail') ? input.aweme_detail : input
  return record(work) ? work : {}
}
const ipText = (input: unknown): string | null =>
  typeof input === 'string' ? input.replace(/^\s*IP属地[：:]?\s*/, '').trim() || null : null
const dateText = (seconds: number): string => {
  const date = new Date(seconds * 1000)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 三种信息各自有证据，绝不把作者 IP 或 region 转换结果当作品 IP 文本。 */
export const createWorkPublicationResolver =
  (resolve: PublishLocationResolver): ((input: unknown) => DouyinWorkPublication) =>
  (input: unknown): DouyinWorkPublication => {
    const work = workOf(input)
    const detailSource =
      work.publication_source === 'web'
        ? 'web'
        : work.publication_source === 'web-mobile'
          ? 'web-mobile'
          : work.publication_source === 'web-app'
            ? 'web-app'
            : 'unknown'
    const resolved = resolve(input)
    // 保留原地区／时间／IP及映射证据，但普通移动 Web 不能冒充真正 Web-App 发布地。
    const location = detailSource === 'web' || detailSource === 'web-mobile' ? { ...resolved, publish_location: null } : resolved
    const value = own(work, 'create_time') ? work.create_time : undefined
    const valid = typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 253402300800
    const raw: DouyinWorkPublication['raw'] = { ...location.raw }
    if (typeof value === 'number' || value === null) Object.assign(raw, { create_time: value })
    const ip = own(work, 'ip_attribution') ? work.ip_attribution : own(work, 'ip_location') ? work.ip_location : undefined
    return {
      raw,
      create_time: valid ? value : null,
      create_time_text: valid ? dateText(value) : null,
      time_status: valid ? 'valid' : value == null ? 'missing' : 'invalid',
      ip_attribution: location.ip_attribution,
      ip_location: ipText(ip),
      detail_source: detailSource,
      publish_location: location.publish_location,
      location
    }
  }
