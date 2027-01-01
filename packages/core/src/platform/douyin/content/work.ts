import type { AmagiSuccess, SuccessAmagiClient } from '@ikenxuan/amagi'

import { AmagiError } from '@/module/utils/amagi/client'
import { buildDouyinWorkDetail, mergeDouyinArticleInfo, type DouyinWorkDetailData } from '@/platform/douyin/types'

import { resolveDouyinWorkPublication } from '../publication'
import { canFallbackDouyinApi, unavailableDouyinWork } from './apiFallback'
import { type DouyinWebAppSource, getDouyinGuestResponseSource, requireDouyinWebAppResult, requireDouyinWebAppWorkResult } from './webApp'
import { hasDouyinArticleInfo } from './workType'

type WorkApi = SuccessAmagiClient['douyin']
type WorkDetail = DouyinWorkDetailData & { preview_title: string; aweme_type: number }
type WorkResult = AmagiSuccess<{ aweme_detail: WorkDetail }>

/** 附加插件视图及可传递来源，不覆写原秒数或地区字段。 */
const withPublication = (result: WorkResult, source?: 'web' | 'web-mobile' | 'web-app'): WorkResult => {
  const detail = { ...result.data.aweme_detail, ...(source ? { publication_source: source } : {}) }
  return {
    ...result,
    data: { ...result.data, aweme_detail: { ...detail, publication: resolveDouyinWorkPublication(detail) } }
  }
}

export type DouyinWebMobileSource = 'web-cookie' | 'web-guest'

export interface DouyinWorkOptions {
  /** 从起点使用已选 Web Cookie／真实游客身份，只请求一次移动网页详情，失败不换来源。 */
  webMobileSource?: DouyinWebMobileSource
  /** 账号普通作品/推送使用App详情主源；游客可显式兼容旧Web-App入口，默认仍网页。 */
  webAppSource?: DouyinWebAppSource
  /** 仅显式账号 Web-App 主源可选历史38.7 WebCK直调，失败不轮换版本。 */
  webAppDetailProfile?: 'default' | 'story38'
  /** 游客App缺数据时显式允许同身份普通Web一次；验证/登录拒绝不回退，不重建游客。 */
  guestWebFallback?: boolean
  /** 仅已成功的同作品 Web-App 缺媒体时，显式允许同身份普通 Web 补充一次；默认关闭。 */
  webMediaSupplement?: boolean
  /** 普通 one_work 开启贴字时，App 有图但全无有效贴字可同身份降为普通 Web 主数据一次；默认关闭。 */
  stickerWebFallback?: boolean
  preferMobile?: boolean
  appFallback?: boolean
  webCookieFallback?: boolean
  supplementImageStickers?: boolean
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
  const aweme = raw?.aweme_detail ?? raw?.aweme
  const id = aweme?.aweme_id ?? aweme?.awemeId
  if (!aweme || (typeof id !== 'string' && !Number.isSafeInteger(id)) || String(id) !== awemeId) throw unavailableDouyinWork()
  const detail = buildDouyinWorkDetail(aweme)
  return {
    ...result,
    data: {
      ...raw,
      aweme_detail: {
        ...detail,
        aweme_id: awemeId,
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
  !primary?.length
    ? (extra ?? primary)
    : (primary.map((image, index) => {
        const supplement = image.uri
          ? extra?.find((candidate) => candidate.uri === image.uri)
          : extra?.length === primary.length && !extra[index]?.uri
            ? extra[index]
            : undefined
        const video = image.video || supplement?.video
        const hasAddress = (address?: { url_list?: string[] }): boolean =>
          Boolean(address?.url_list?.some((url) => typeof url === 'string' && url.trim()))
        return {
          ...supplement,
          ...image,
          url_list: image.url_list?.some((url) => typeof url === 'string' && url.trim())
            ? image.url_list
            : (supplement?.url_list ?? image.url_list),
          ...(video
            ? {
                video: {
                  ...supplement?.video,
                  ...image.video,
                  play_addr: hasAddress(image.video?.play_addr)
                    ? image.video?.play_addr
                    : (supplement?.video?.play_addr ?? image.video?.play_addr),
                  play_addr_h264: hasAddress(image.video?.play_addr_h264)
                    ? image.video?.play_addr_h264
                    : hasAddress(supplement?.video?.play_addr_h264)
                      ? supplement?.video?.play_addr_h264
                      : hasAddress(supplement?.video?.play_addr)
                        ? supplement?.video?.play_addr
                        : (image.video?.play_addr_h264 ?? image.video?.play_addr)
                }
              }
            : {})
        }
      }) ?? extra)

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

/** 真正 Web-App 负责发布地；普通 Web 只能同 ID 补媒体，不能填其省市或 IP。 */
const mergeWebAppMedia = (primary: WorkResult, desktop: WorkResult): WorkResult => {
  const detail = primary.data.aweme_detail
  const extra = desktop.data.aweme_detail
  return {
    ...primary,
    data: {
      ...primary.data,
      aweme_detail: {
        ...detail,
        video: mergeWebVideo(detail.video, extra.video),
        music: detail.music ?? extra.music,
        article_info:
          detail.article_info && extra.article_info
            ? mergeDouyinArticleInfo(detail.article_info, extra.article_info)
            : (detail.article_info ?? extra.article_info),
        images: mergeImages(
          detail.images,
          extra.images?.map(({ interaction_stickers: _webStickers, ...media }) => media)
        )
      }
    }
  }
}

/** 仅 Web-App 补媒体使用；未知枚举无证据时不按默认视频触发请求，旧回退判定保持不变。 */
const needsWebAppMediaSupplement = (detail: WorkDetail, awemeType: number | undefined): boolean => {
  const hasUrls = (urls?: string[]): boolean => Boolean(urls?.some((url) => typeof url === 'string' && url.trim()))
  const hasAddress = (address?: { url_list?: string[] } | null): boolean => hasUrls(address?.url_list)
  if (awemeType === 163 || hasDouyinArticleInfo(detail.article_info)) {
    try {
      const content: unknown = JSON.parse(detail.article_info?.article_content ?? '')
      return !(
        content &&
        typeof content === 'object' &&
        !Array.isArray(content) &&
        typeof (content as Record<string, unknown>).markdown === 'string' &&
        ((content as Record<string, unknown>).markdown as string).trim()
      )
    } catch {
      return true
    }
  }
  if (awemeType === 68 || detail.images?.length) {
    return (
      !detail.images?.length ||
      detail.images.some((image) => {
        if (!hasUrls(image.url_list)) return true
        return [4, 5].includes(image.clip_type ?? 2) && !hasAddress(image.video?.play_addr_h264) && !hasAddress(image.video?.play_addr)
      })
    )
  }
  if (awemeType === undefined || ![0, 4, 55, 61].includes(awemeType)) return false
  const video = detail.video
  return !(
    video?.bit_rate?.some((rate) => hasAddress(rate.play_addr)) ||
    hasAddress(video?.play_addr) ||
    hasAddress(video?.play_addr_h264) ||
    hasAddress(video?.play_addr_265)
  )
}

/** 贴字降级以普通 Web 为主数据，失败原样抛出；不合并 App 字段、不换身份或再补媒体。 */
const fetchStickerWebWork = async (api: WorkApi, awemeId: string, source: DouyinWebAppSource): Promise<WorkResult> => {
  const params = { aweme_id: awemeId, preserve_identity: true as const }
  const response = source === 'web-guest' ? await api.web.guest.work(params) : await api.web.work(params)
  return withPublication(workResult(requireDouyinWebAppResult(response), awemeId), 'web')
}

/** 只认可明确 HTTP200 空响应；风控/挑战及未知异常不成为账号降级理由。 */
const canFallbackStickerAccountEmpty = (error: unknown): boolean =>
  error instanceof AmagiError &&
  error.amagiCode === 'EMPTY_RESPONSE' &&
  error.httpStatus === 200 &&
  error.kind === 'parse' &&
  error.rawError.challenge == null

/** 贴字降级与可选媒体补充互斥；限时日常始终保留 Web-App 主源。 */
const fetchWebAppWork = async (
  api: WorkApi,
  awemeId: string,
  source: DouyinWebAppSource,
  webMediaSupplement: boolean,
  profile?: 'default' | 'story38',
  guestWebFallback = false,
  stickerWebFallback = false
): Promise<WorkResult> => {
  if (profile === 'story38' && source !== 'web-cookie') throw new TypeError('历史日常直调合同只允许已选登录 WebCK 来源')
  const params = { aweme_id: awemeId, ...(profile ? { detail_source: 'app' as const, detail_profile: profile } : {}) }
  let response: AmagiSuccess<unknown>
  try {
    response = await requireDouyinWebAppWorkResult(
      source === 'web-guest'
        ? api.web.guest.webCookieWork({
            aweme_id: awemeId,
            ...(profile === 'default' ? { detail_source: 'app' as const, detail_profile: 'default' as const } : {}),
            ...(guestWebFallback ? { fallback_to_web: true } : {})
          })
        : api.app.webCookieWork(params),
      awemeId
    )
  } catch (error) {
    if (stickerWebFallback && source === 'web-cookie' && profile !== 'story38' && canFallbackStickerAccountEmpty(error)) {
      return fetchStickerWebWork(api, awemeId, source)
    }
    throw error
  }
  const primary = workResult(response, awemeId)
  const returnedSource = source === 'web-guest' ? getDouyinGuestResponseSource(response) : undefined
  if (returnedSource === 'web') return withPublication(primary, 'web')
  const detail = primary.data.aweme_detail
  const raw = response.data as { aweme_detail?: { aweme_type?: number }; aweme?: { aweme_type?: number } }
  const awemeType = (raw.aweme_detail ?? raw.aweme)?.aweme_type
  const requiresWebAppFields = profile === 'story38' || detail.is_story === 1 || detail.is_25_story === 1
  if (!requiresWebAppFields && stickerWebFallback && detail.images?.length) {
    // 延迟载入，避免 work -> image -> Networks 的宿主初始化边；只执行纯贴字提取。
    const { getDouyinImageStickerOverlays } = await import('./image')
    const hasSticker = detail.images.some(
      (image, index) => getDouyinImageStickerOverlays(detail.interaction_stickers, image.interaction_stickers, index).length > 0
    )
    if (!hasSticker) return fetchStickerWebWork(api, awemeId, source)
  }
  if (requiresWebAppFields || !webMediaSupplement || !needsWebAppMediaSupplement(detail, awemeType))
    return withPublication(primary, 'web-app')
  try {
    const desktop = workResult(
      source === 'web-guest'
        ? requireDouyinWebAppResult(await api.web.guest.work({ aweme_id: awemeId, preserve_identity: true }))
        : await api.web.work({ aweme_id: awemeId, preserve_identity: true }),
      awemeId
    )
    return withPublication(mergeWebAppMedia(primary, desktop), 'web-app')
  } catch {
    // 可选媒体失败不改发布地、不换身份、不重试；游客管理器保留停止状态。
    return withPublication(primary, 'web-app')
  }
}

/** 移动网页不是独立 Web-App 来源；复用函数仅作为游客／账号原始信封守卫。 */
const fetchWebMobileWork = async (api: WorkApi, awemeId: string, source: DouyinWebMobileSource): Promise<WorkResult> => {
  const params = { aweme_id: awemeId, request_mode: 'web-mobile' as const, preserve_identity: true as const }
  const response = source === 'web-guest' ? await api.web.guest.work(params) : await api.web.work(params)
  return withPublication(workResult(requireDouyinWebAppResult(response), awemeId), 'web-mobile')
}

const supplementImageStickers = async (
  api: WorkApi,
  result: WorkResult,
  awemeId: string,
  options: DouyinWorkOptions
): Promise<WorkResult> => {
  const detail = result.data.aweme_detail
  const images = detail.images
  if ((!options.appFallback && !options.webCookieFallback) || !images?.length) return result
  const { getDouyinImageStickerOverlays, getDouyinImageStickers } = await import('./image')
  if (images.some((image, index) => getDouyinImageStickerOverlays(detail.interaction_stickers, image.interaction_stickers, index).length)) {
    return result
  }

  try {
    const response = options.appFallback ? await api.app.work({ aweme_id: awemeId }) : await api.app.webCookieWork({ aweme_id: awemeId })
    const extra = workResult(response, awemeId).data.aweme_detail
    const extraImages = extra.images
    if (!extraImages?.length) return result

    const supplemented = images.map((image) => {
      if (!image.uri || images.filter((candidate) => candidate.uri === image.uri).length !== 1) return image
      const matches = extraImages.flatMap((candidate, index) => (candidate.uri === image.uri ? [index] : []))
      const [index] = matches
      if (index === undefined || matches.length !== 1) return image

      const stickers = getDouyinImageStickers(extra.interaction_stickers, extraImages[index]?.interaction_stickers, index)
      return stickers.length ? { ...image, interaction_stickers: [...(image.interaction_stickers ?? []), ...stickers] } : image
    })
    return { ...result, data: { ...result.data, aweme_detail: { ...detail, images: supplemented } } }
  } catch {
    return result
  }
}

/** 正常移动网页仅请求一次；普通 Web 路径可按配置补充媒体和贴字。 */
export const fetchDouyinWork = async (api: WorkApi, awemeId: string, options: DouyinWorkOptions = {}): Promise<WorkResult> => {
  if (options.webMobileSource) return fetchWebMobileWork(api, awemeId, options.webMobileSource)
  if (options.webAppSource)
    return fetchWebAppWork(
      api,
      awemeId,
      options.webAppSource,
      options.webMediaSupplement === true,
      options.webAppDetailProfile,
      options.guestWebFallback === true,
      options.stickerWebFallback === true
    )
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
    if (!canFallbackDouyinApi(error)) {
      if (mobile && hasRequiredDouyinWorkData(mobile.data.aweme_detail)) return withPublication(mobile)
      throw error
    }
    failure = error
  }
  const web = options.preferMobile ? (mobile && desktop ? mergeWebWork(mobile, desktop) : (mobile ?? desktop)) : desktop
  if (web) {
    const supplemented = await supplementSlides(api, web, awemeId)
    if (hasRequiredDouyinWorkData(supplemented.data.aweme_detail)) {
      const allowStickerSupplement = options.supplementImageStickers && (failure === undefined || canFallbackDouyinApi(failure))
      return withPublication(allowStickerSupplement ? await supplementImageStickers(api, supplemented, awemeId, options) : supplemented)
    }
    failure = unavailableDouyinWork()
  }

  if (options.webCookieFallback) {
    try {
      return withPublication(workResult(await api.app.webCookieWork({ aweme_id: awemeId, detail_source: 'app' }), awemeId))
    } catch (error) {
      if (!canFallbackDouyinApi(error)) throw error
      failure = error
    }
  }
  if (options.appFallback) return withPublication(workResult(await api.app.work({ aweme_id: awemeId }), awemeId))
  throw failure
}
