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

/** 空article_info、空正文JSON或仅fe_data占位不能把图文/视频变成文章。 */
export const hasDouyinArticleInfo = (articleInfo: unknown): boolean => {
  if (!articleInfo || typeof articleInfo !== 'object' || Array.isArray(articleInfo)) return false
  const info = articleInfo as Record<string, unknown>
  if (typeof info.article_title === 'string' && info.article_title.trim()) return true
  if (typeof info.article_content !== 'string') return false
  try {
    const content: unknown = JSON.parse(info.article_content)
    if (!content || typeof content !== 'object' || Array.isArray(content)) return false
    const article = content as Record<string, unknown>
    return [article.markdown, article.long_article_abstract].some((value) => typeof value === 'string' && value.trim().length > 0)
  } catch {
    return false
  }
}

/**
 * 从作品数据判断详细类型信息；限时日常标记不改变图文/视频媒体形态。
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

  // 平台显式文章枚举或有效长文章内容，不把图文的空占位节点当正文。
  if (data.aweme_type === 163 || hasDouyinArticleInfo(data.article_info)) {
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

  // 图文枚举或实际图片数组；68暂缺图片不能凭空变成视频。
  if (data.aweme_type === 68 || (data.images && data.images.length > 0)) {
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

/**
 * 获取作品封面候选 URL，顺序与各类作品的现有封面优先级一致。
 * 图文封面只从第一张图片取候选；后续图片是作品正文，不得被误选为主封面。
 */
export function getWorkCoverCandidates(
  workTypeInfo: DouyinWorkTypeInfo,
  data: {
    video?: {
      animated_cover?: { url_list?: string[] }
      cover_original_scale?: { url_list?: string[] }
      origin_cover?: { url_list?: string[] }
      cover?: { url_list?: string[] }
    }
    images?: Array<{ url_list?: string[] }> | null
    article_info?: {
      article_content?: string
      fe_data?: string
    }
  }
): string[] {
  // 静态原始封面优先，避免动态封面用视频帧截图盖过作者封面；每个字段内部再把低分辨率链接放后。
  if (workTypeInfo.isVideo && data.video) {
    return [data.video.origin_cover, data.video.cover_original_scale, data.video.cover, data.video.animated_cover].flatMap((field) => {
      const urls = field?.url_list ?? []
      return [...urls.filter((url) => !LOW_RES_COVER_PATTERN.test(url)), ...urls.filter((url) => LOW_RES_COVER_PATTERN.test(url))]
    })
  }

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
