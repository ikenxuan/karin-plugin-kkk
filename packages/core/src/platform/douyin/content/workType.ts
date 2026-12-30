import { pickChromiumImageUrl } from '../../../../ktr/utils/imageUrl'
import type { DouyinWorkDetailData } from '../types'

/**
 * 抖音作品类型工具模块
 * 提供统一的作品类型判断和处理逻辑
 */

/**
 * 抖音作品主类型
 */
export enum DouyinWorkMainType {
  /** 视频作品 */
  VIDEO = 'video',
  /** 图文作品（包含图集和合辑） */
  IMAGE = 'image',
  /** 文章作品 */
  ARTICLE = 'article',
  /** 直播 */
  LIVE = 'live',
  /** 音乐 */
  MUSIC = 'music',
  /** 未知类型 */
  UNKNOWN = 'unknown'
}

/**
 * 图文作品子类型
 */
export enum DouyinImageSubType {
  /** 图集（纯静态图片或包含 live 图） */
  GALLERY = 'gallery',
  /** 合辑（图片+视频混合） */
  COLLECTION = 'collection'
}

/**
 * 作品类型详细信息
 */
export interface DouyinWorkTypeInfo {
  /** 主类型 */
  mainType: DouyinWorkMainType
  /** 子类型（仅图文作品有） */
  subType?: DouyinImageSubType
  /** 是否为视频 */
  isVideo: boolean
  /** 是否为图文 */
  isImage: boolean
  /** 是否为文章 */
  isArticle: boolean
  /** 是否为直播 */
  isLive: boolean
  /** 是否为图集 */
  isGallery: boolean
  /** 是否为合辑 */
  isCollection: boolean
  /** 模板路径 */
  templatePath: 'douyin/video-work' | 'douyin/image-work' | 'douyin/article-work' | 'douyin/live'
}

export type DouyinLivePhotoMode = 'video_and_livephoto' | 'video_only' | 'livephoto_only'

export interface DouyinLiveImageSendPolicy {
  shouldGenerateVideo: boolean
  shouldGenerateLivePhoto: boolean
}

/**
 * 从 URL 路径判断作品类型
 */
export function getWorkTypeFromUrl(url: string): DouyinWorkMainType {
  if (/\/video\//.test(url)) return DouyinWorkMainType.VIDEO
  if (/\/note\//.test(url)) return DouyinWorkMainType.IMAGE
  if (/\/article\//.test(url)) return DouyinWorkMainType.ARTICLE
  if (/live\.douyin\.com/.test(url) || /webcast\.amemv\.com/.test(url)) return DouyinWorkMainType.LIVE
  if (/\/music\//.test(url)) return DouyinWorkMainType.MUSIC
  return DouyinWorkMainType.UNKNOWN
}

/**
 * 从作品数据判断详细类型信息
 */
export function getWorkTypeInfo(data: {
  aweme_type?: number
  media_type?: number
  images?: DouyinWorkDetailData['images']
  video?: DouyinWorkDetailData['video']
  is_slides?: boolean
  article_info?: DouyinWorkDetailData['article_info']
  /** 直播推送的详情数据（只有无值判断，形状由上游合流后再读） */
  live_data?: unknown
}): DouyinWorkTypeInfo {
  // 直播类型（有 live_data 对象）
  if (data.live_data) {
    return {
      mainType: DouyinWorkMainType.LIVE,
      isVideo: false,
      isImage: false,
      isArticle: false,
      isLive: true,
      isGallery: false,
      isCollection: false,
      templatePath: 'douyin/live'
    }
  }

  // 文章类型（aweme_type === 163）
  if (data.aweme_type === 163 || data.article_info) {
    return {
      mainType: DouyinWorkMainType.ARTICLE,
      isVideo: false,
      isImage: false,
      isArticle: true,
      isLive: false,
      isGallery: false,
      isCollection: false,
      templatePath: 'douyin/article-work'
    }
  }

  // 图文类型（有 images 数组）
  if (data.images && data.images.length > 0) {
    const subType = data.is_slides === true ? DouyinImageSubType.COLLECTION : DouyinImageSubType.GALLERY

    return {
      mainType: DouyinWorkMainType.IMAGE,
      subType,
      isVideo: false,
      isImage: true,
      isArticle: false,
      isLive: false,
      isGallery: subType === DouyinImageSubType.GALLERY,
      isCollection: subType === DouyinImageSubType.COLLECTION,
      templatePath: 'douyin/image-work'
    }
  }

  // 视频类型（默认）
  return {
    mainType: DouyinWorkMainType.VIDEO,
    isVideo: true,
    isImage: false,
    isArticle: false,
    isLive: false,
    isGallery: false,
    isCollection: false,
    templatePath: 'douyin/video-work'
  }
}

/** 抖音图床低分辨率处理模板（如 ~tplv-dy-360p.jpeg），命中说明该封面 URL 被 CDN 降质 */
const LOW_RES_COVER_PATTERN = /~tplv-[^/?]*(?:270p|360p|480p|540p)/i

type VideoCover = { uri?: string; url_list?: string[] }

type VideoCoverFields = {
  cover_original_scale?: VideoCover
  raw_cover?: VideoCover
  dynamic_cover?: VideoCover
  cover?: VideoCover
  origin_cover?: VideoCover
  animated_cover?: VideoCover
}

function getVideoCoverCandidates(video?: VideoCoverFields): string[] {
  if (!video) return []

  const dynamic = video.dynamic_cover
  const isUploadedImage = dynamic?.uri?.startsWith('tos-cn-i-')
  const fields = [
    video.cover_original_scale,
    video.raw_cover,
    isUploadedImage ? dynamic : undefined,
    video.cover,
    video.origin_cover,
    isUploadedImage ? undefined : dynamic,
    video.animated_cover
  ]

  const byImage = new Map<string | VideoCover, string[]>()
  for (const field of fields) {
    if (!field?.url_list?.length) continue
    const key = field.uri || field
    byImage.set(key, [...(byImage.get(key) ?? []), ...field.url_list])
  }

  return [...byImage.values()].flatMap((urls) => [
    ...urls.filter((url) => !LOW_RES_COVER_PATTERN.test(url)),
    ...urls.filter((url) => LOW_RES_COVER_PATTERN.test(url))
  ])
}

export function getVideoCoverUrl(video?: VideoCoverFields): string {
  return pickChromiumImageUrl(getVideoCoverCandidates(video)) ?? ''
}

/**
 * 视频优先作者封面，origin_cover 可能是视频首帧；只在同一图片 URI 内优先高清链接。
 * 图文封面只从第一张图片取候选；后续图片是作品正文，不得被误选为主封面。
 */
export function getWorkCoverCandidates(
  workTypeInfo: DouyinWorkTypeInfo,
  data: {
    video?: VideoCoverFields
    images?: Array<{ url_list?: string[] }> | null
    article_info?: {
      article_content?: string
      fe_data?: string
    }
  }
): string[] {
  if (workTypeInfo.isVideo) return getVideoCoverCandidates(data.video)

  if (workTypeInfo.isImage && data.images?.[0]) {
    return data.images[0].url_list ?? []
  }

  if (workTypeInfo.isArticle && data.article_info) {
    const parseHeadPosterUrls = (value?: string): string[] => {
      try {
        const parsed = JSON.parse(value ?? '{}')
        const urls: unknown = parsed?.head_poster_list?.url_list
        return Array.isArray(urls) ? urls.filter((url): url is string => typeof url === 'string') : []
      } catch {
        return []
      }
    }

    // Web/App 返回位置不同时逐个收集，某一方 JSON 损坏不影响另一方候选。
    return [...parseHeadPosterUrls(data.article_info.fe_data), ...parseHeadPosterUrls(data.article_info.article_content)]
  }

  return []
}

/**
 * 获取首个 Chromium 可显示的作品封面 URL；全部 HEIC/HEIF 时交给下载转码兜底。
 */
export function getWorkCoverUrl(workTypeInfo: DouyinWorkTypeInfo, data: Parameters<typeof getWorkCoverCandidates>[1]): string {
  return pickChromiumImageUrl(getWorkCoverCandidates(workTypeInfo, data)) ?? ''
}

/**
 * 获取作品类型的显示名称
 */
export function getWorkTypeDisplayName(workTypeInfo: DouyinWorkTypeInfo): string {
  if (workTypeInfo.isVideo) return '视频'
  if (workTypeInfo.isGallery) return '图集'
  if (workTypeInfo.isCollection) return '合辑'
  if (workTypeInfo.isArticle) return '文章'
  if (workTypeInfo.isLive) return '直播'
  return '未知'
}

/**
 * 判断是否需要特殊处理（如 live 图）
 */
export function needsSpecialImageProcessing(workTypeInfo: DouyinWorkTypeInfo, images?: Array<{ clip_type?: number }>): boolean {
  if (!workTypeInfo.isImage || !images) return false

  // 检查是否包含 live 图（clip_type !== 2）
  return images.some((item) => item.clip_type !== 2 && item.clip_type !== undefined)
}

/**
 * 抖音图文里的 clip_type=5 才能生成系统实况图；clip_type=4 是短片。
 * 用户选择仅发送实况图时，短片仍需兜底成视频节点，避免生成空合并转发。
 */
export function getDouyinLiveImageSendPolicy(
  clipType: number | undefined,
  livePhotoMode: DouyinLivePhotoMode = 'video_and_livephoto'
): DouyinLiveImageSendPolicy {
  const isStaticImage = clipType === 2 || clipType === undefined
  const canGenerateLivePhoto = clipType === 5
  const shouldFallbackToVideo = livePhotoMode === 'livephoto_only' && !isStaticImage && !canGenerateLivePhoto

  return {
    shouldGenerateVideo: livePhotoMode === 'video_and_livephoto' || livePhotoMode === 'video_only' || shouldFallbackToVideo,
    shouldGenerateLivePhoto: canGenerateLivePhoto && (livePhotoMode === 'video_and_livephoto' || livePhotoMode === 'livephoto_only')
  }
}
