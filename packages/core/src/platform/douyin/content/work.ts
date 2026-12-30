import type { AmagiSuccess, SuccessAmagiClient } from '@ikenxuan/amagi'

import { buildDouyinWorkDetail, mergeDouyinArticleInfo, type DouyinWorkDetailData } from '@/platform/douyin/types'

import { resolveDouyinWorkPublication } from '../publication'
import { canFallbackDouyinApi, unavailableDouyinWork } from './apiFallback'
import { type DouyinWebAppSource, requireDouyinWebAppResult } from './webApp'

type WorkApi = SuccessAmagiClient['douyin']
type WorkDetail = DouyinWorkDetailData & { preview_title: string; aweme_type: number }
type WorkResult = AmagiSuccess<{ aweme_detail: WorkDetail }>

/** 只在同作品完整合并后附加插件视图，不覆写原秒数或地区字段。 */
const withPublication = (result: WorkResult): WorkResult => ({
  ...result,
  data: {
    ...result.data,
    aweme_detail: { ...result.data.aweme_detail, publication: resolveDouyinWorkPublication(result.data.aweme_detail) }
  }
})

export interface DouyinWorkOptions {
  /** 正常作品从起点请求 Web-App 扩展字段，不等网页详情缺媒体后才触发。 */
  webAppSource?: DouyinWebAppSource
  preferMobile?: boolean
  appFallback?: boolean
  webCookieFallback?: boolean
}

/** 移动 Web 的内容过滤可能只限制当前请求来源，继续用普通 Web 确认作品状态。 */
const canConfirmMobileFilteredWork = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false
  const failure = error as { amagiCode?: string; httpStatus?: number; kind?: string }
  return (
    failure.kind === 'forbidden' &&
    ['PRIVATE', 'SOURCE_RESTRICTED', 'CONTENT_FILTERED'].includes(failure.amagiCode ?? '') &&
    failure.httpStatus === 200
  )
}

const workResult = (result: AmagiSuccess<unknown>, awemeId: string): WorkResult => {
  type RawDetail = { aweme_id?: unknown; awemeId?: unknown }
  const raw = result.data as { aweme_detail?: RawDetail | null; aweme?: RawDetail | null } | null
  const aweme = raw?.aweme_detail || raw?.aweme
  const id = aweme?.aweme_id ?? aweme?.awemeId
  if (!aweme || (typeof id !== 'string' && !Number.isSafeInteger(id)) || String(id) !== awemeId) throw unavailableDouyinWork()
  const detail = buildDouyinWorkDetail(aweme)
  return {
    ...result,
    data: {
      ...raw,
      aweme_detail: {
        ...detail,
        aweme_id: detail.aweme_id ?? awemeId,
        author: detail.author ?? ({} as WorkDetail['author']),
        statistics: detail.statistics ?? ({} as WorkDetail['statistics']),
        preview_title: detail.preview_title ?? detail.desc ?? '',
        aweme_type: detail.aweme_type ?? 0
      }
    }
  }
}

/** 同一作品的补充响应按图片 URI 对齐，不把不同图片的动态视频或贴字拼在一起。 */
const mergeImages = (primary: WorkDetail['images'], extra: WorkDetail['images']): WorkDetail['images'] =>
  primary?.map((image, index) => {
    const supplement = image.uri
      ? extra?.find((candidate) => candidate.uri === image.uri)
      : extra?.length === primary.length && !extra[index]?.uri
        ? extra[index]
        : undefined
    const video = image.video || supplement?.video
    return {
      ...supplement,
      ...image,
      ...(video
        ? {
            video: {
              ...supplement?.video,
              ...image.video,
              play_addr: image.video?.play_addr?.url_list?.length ? image.video.play_addr : supplement?.video?.play_addr,
              play_addr_h264: image.video?.play_addr_h264?.url_list?.length
                ? image.video.play_addr_h264
                : (supplement?.video?.play_addr_h264 ??
                  supplement?.video?.play_addr ??
                  image.video?.play_addr_h264 ??
                  image.video?.play_addr)
            }
          }
        : {})
    }
  }) ?? extra

const hasRequiredDouyinWorkData = (detail: WorkDetail): boolean => {
  if (detail.aweme_type === 163) return Boolean(detail.article_info)
  if (detail.aweme_type === 68 && !detail.images?.length) return false
  const video = detail.video
  const hasUrl = (address: { url_list?: string[] } | null | undefined) => Boolean(address?.url_list?.some((url) => Boolean(url)))
  const hasVideo = Boolean(
    video?.bit_rate?.some((rate) => hasUrl(rate.play_addr)) ||
    hasUrl(video?.play_addr) ||
    hasUrl(video?.play_addr_h264) ||
    hasUrl(video?.play_addr_265)
  )
  if ([0, 4, 55, 61].includes(detail.aweme_type) && !hasVideo) return false
  return (
    detail.images?.every((image) =>
      [4, 5].includes(image.clip_type ?? 2)
        ? hasUrl(image.video?.play_addr_h264) || hasUrl(image.video?.play_addr)
        : image.url_list?.some((url) => Boolean(url))
    ) ?? true
  )
}

const mergeWebVideo = (mobile: WorkDetail['video'], desktop: WorkDetail['video']): WorkDetail['video'] => {
  if (!desktop) return mobile
  const hasUrl = (address: { url_list?: string[] } | null | undefined) => Boolean(address?.url_list?.some((url) => Boolean(url)))
  const desktopHasBitRate = desktop.bit_rate?.some((rate) => hasUrl(rate.play_addr))
  return {
    ...mobile,
    ...desktop,
    bit_rate: desktopHasBitRate ? desktop.bit_rate : mobile?.bit_rate,
    play_addr: hasUrl(desktop.play_addr) ? desktop.play_addr : (mobile?.play_addr ?? desktop.play_addr),
    play_addr_h264: hasUrl(desktop.play_addr_h264) ? desktop.play_addr_h264 : (mobile?.play_addr_h264 ?? desktop.play_addr_h264),
    play_addr_265: hasUrl(desktop.play_addr_265) ? desktop.play_addr_265 : (mobile?.play_addr_265 ?? desktop.play_addr_265)
  } as WorkDetail['video']
}

/** 移动 Web 负责扩展字段，普通 Web 保留完整码率、音轨和文章正文。 */
const mergeWebWork = (mobile: WorkResult, desktop: WorkResult): WorkResult => {
  const primary = mobile.data.aweme_detail
  const extra = desktop.data.aweme_detail
  return {
    ...mobile,
    data: {
      ...mobile.data,
      aweme_detail: {
        ...extra,
        ...primary,
        region: primary.region || extra.region,
        city: primary.city && primary.city !== '0' ? primary.city : extra.city,
        ip_attribution: primary.ip_attribution || extra.ip_attribution,
        author: { ...extra.author, ...primary.author },
        statistics: { ...extra.statistics, ...primary.statistics },
        video: mergeWebVideo(primary.video, extra.video),
        music: extra.music ?? primary.music,
        article_info:
          primary.article_info && extra.article_info
            ? mergeDouyinArticleInfo(primary.article_info, extra.article_info)
            : (extra.article_info ?? primary.article_info),
        images: mergeImages(primary.images, extra.images)
      }
    }
  }
}

/** 保持原生图集形态；slidesinfo 只补媒体，不替代作品作者、统计和内容类型。 */
const supplementSlides = async (api: WorkApi, result: WorkResult, awemeId: string): Promise<WorkResult> => {
  const detail = result.data.aweme_detail
  if (!detail.images?.some((image) => [4, 5].includes(image.clip_type ?? 2) && !image.video?.play_addr_h264 && !image.video?.play_addr)) {
    return result
  }
  try {
    const slides = await api.web.slidesInfo({ aweme_id: awemeId })
    const supplement = slides.data.aweme_details.find((work) => work.aweme_id === awemeId)
    return supplement
      ? { ...result, data: { ...result.data, aweme_detail: { ...detail, images: mergeImages(detail.images, supplement.images) } } }
      : result
  } catch (error) {
    if (!canFallbackDouyinApi(error)) throw error
    return result
  }
}

/** Web-App 来源预先选定；图文保留原生形态，视频／文章仅同作品补普通 Web 的完整媒体。 */
const fetchWebAppWork = async (api: WorkApi, awemeId: string, source: DouyinWebAppSource): Promise<WorkResult> => {
  const primary = workResult(
    source === 'web-guest'
      ? requireDouyinWebAppResult(await api.web.guest.webCookieWork({ aweme_id: awemeId }))
      : await api.app.webCookieWork({ aweme_id: awemeId }),
    awemeId
  )
  const detail = primary.data.aweme_detail
  if (!detail.images?.length) {
    try {
      const desktop = workResult(
        source === 'web-guest'
          ? requireDouyinWebAppResult(await api.web.guest.work({ aweme_id: awemeId }))
          : await api.web.work({ aweme_id: awemeId, preserve_identity: true }),
        awemeId
      )
      return withPublication(mergeWebWork(primary, desktop))
    } catch (error) {
      // 已取得 Web-App 作品时不把补媒体失败当成换身份／原生 App 的理由。
      if (!canFallbackDouyinApi(error) && !canConfirmMobileFilteredWork(error)) throw error
    }
  }
  return withPublication(primary)
}

/** 在已有开关下优先用 Web，确实取不到时才使用已有 Cookie 或签名 App 接口。 */
export const fetchDouyinWork = async (api: WorkApi, awemeId: string, options: DouyinWorkOptions = {}): Promise<WorkResult> => {
  if (options.webAppSource) return fetchWebAppWork(api, awemeId, options.webAppSource)
  let failure: unknown
  let mobile: WorkResult | undefined
  if (options.preferMobile) {
    try {
      mobile = workResult(await api.web.work({ aweme_id: awemeId, request_mode: 'web-mobile' }), awemeId)
    } catch (error) {
      if (!canFallbackDouyinApi(error) && !canConfirmMobileFilteredWork(error)) throw error
      failure = error
    }
  }

  let desktop: WorkResult | undefined
  try {
    desktop = workResult(await api.web.work({ aweme_id: awemeId }), awemeId)
  } catch (error) {
    if (!canFallbackDouyinApi(error) && !mobile) throw error
    failure = error
  }
  const web = options.preferMobile ? (mobile && desktop ? mergeWebWork(mobile, desktop) : (mobile ?? desktop)) : desktop
  if (web) {
    const supplemented = await supplementSlides(api, web, awemeId)
    if (hasRequiredDouyinWorkData(supplemented.data.aweme_detail)) return withPublication(supplemented)
    failure = unavailableDouyinWork()
  }

  if (options.webCookieFallback) {
    try {
      return withPublication(workResult(await api.app.webCookieWork({ aweme_id: awemeId }), awemeId))
    } catch (error) {
      if (!canFallbackDouyinApi(error)) throw error
      failure = error
    }
  }
  if (options.appFallback) return withPublication(workResult(await api.app.work({ aweme_id: awemeId }), awemeId))
  throw failure
}
