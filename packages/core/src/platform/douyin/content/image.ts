import decode from 'heic-decode'
import jpeg from 'jpeg-js'

import { Networks } from '@/module/utils/Network'

import { isHeicImageUrl, pickChromiumImageUrl } from '../../../../ktr/utils/imageUrl'
import type { DouyinAwemeSticker, DouyinImageSticker, DouyinImageStickerOverlay, DouyinImageStickerStyle } from '../types'
import { getWorkCoverCandidates, getWorkCoverUrl, type DouyinWorkTypeInfo } from './workType'

export { isHeicImageUrl as isHeicDouyinImageUrl, pickChromiumImageUrl }

/** 抖音贴字字段在当前接口中的宽松视图：部分旧响应没有 track_info/sticker_config。 */
type DouyinStickerLike = {
  image_index?: number | null
  track_info?: string | null
  sticker_config?: string | null
  tag_interaction?: {
    title?: string | null
    custom_tag?: { name?: string | null } | null
    orientation?: number | null
    type?: number | null
  } | null
  type?: number | null
}

type JsonRecord = Record<string, unknown>

const isRecord = (value: unknown): value is JsonRecord => typeof value === 'object' && value !== null && !Array.isArray(value)

const readNumber = (value: unknown): number | undefined => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(parsed) ? parsed : undefined
}

const readString = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

const parseStructured = (value: unknown): unknown => {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (!text) return undefined

  const candidates = [text]
  try {
    candidates.push(decodeURIComponent(text))
  } catch {
    // 不是 URL 编码时保留原文
  }
  if (/^[A-Za-z0-9+/=]+$/.test(text)) {
    try {
      candidates.push(Buffer.from(text, 'base64').toString('utf8'))
    } catch {
      // 不是 base64 时忽略
    }
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate)
    } catch {
      // 尝试下一种编码
    }
  }
  return undefined
}

const parseTrackEntries = (trackInfo: unknown): JsonRecord[] => {
  const parsed = parseStructured(trackInfo)
  if (Array.isArray(parsed)) return parsed.filter(isRecord)
  return isRecord(parsed) ? [parsed] : []
}

const findStyleValue = (value: unknown, keys: readonly string[], depth = 0): unknown => {
  if (!isRecord(value) || depth > 3) return undefined
  for (const key of keys) {
    if (key in value) return value[key]
  }
  for (const child of Object.values(value)) {
    const found = findStyleValue(child, keys, depth + 1)
    if (found !== undefined) return found
  }
  return undefined
}

const parseStickerStyle = (stickerConfig: unknown): DouyinImageStickerStyle => {
  const parsed = parseStructured(stickerConfig)
  if (!parsed) return {}

  const color = readString(findStyleValue(parsed, ['textColor', 'text_color', 'fontColor', 'font_color', 'color']))
  const backgroundColor = readString(findStyleValue(parsed, ['backgroundColor', 'background_color', 'bgColor', 'bg_color', 'background']))
  const borderColor = readString(findStyleValue(parsed, ['borderColor', 'border_color', 'strokeColor', 'stroke_color']))
  const borderWidth = readNumber(findStyleValue(parsed, ['borderWidth', 'border_width', 'strokeWidth', 'stroke_width']))
  const borderRadius = readNumber(findStyleValue(parsed, ['borderRadius', 'border_radius', 'radius']))
  const opacity = readNumber(findStyleValue(parsed, ['opacity']))
  const fontWeight = readNumber(findStyleValue(parsed, ['fontWeight', 'font_weight']))
  const fontFamily = readString(findStyleValue(parsed, ['fontFamily', 'font_family']))
  const fontSize = readNumber(findStyleValue(parsed, ['fontSize', 'font_size']))
  const indicatorColor = readString(findStyleValue(parsed, ['indicatorColor', 'indicator_color', 'dotColor', 'dot_color']))

  return {
    ...(color ? { color } : {}),
    ...(backgroundColor ? { backgroundColor } : {}),
    ...(borderColor ? { borderColor } : {}),
    ...(borderWidth !== undefined ? { borderWidth } : {}),
    ...(borderRadius !== undefined ? { borderRadius } : {}),
    ...(opacity !== undefined ? { opacity: Math.min(1, Math.max(0, opacity)) } : {}),
    ...(fontWeight !== undefined ? { fontWeight } : {}),
    ...(fontFamily ? { fontFamily } : {}),
    ...(fontSize !== undefined ? { fontSize } : {}),
    ...(indicatorColor ? { indicatorColor } : {})
  }
}

const normalizeTrackValue = (value: number | undefined, canvasSize: number | undefined): number | undefined => {
  if (value === undefined) return undefined
  // 正常坐标是 0..1；仅把明显超过边界的大数值当作像素坐标换算，避免误伤轻微越界贴字。
  if (canvasSize && canvasSize > 0 && Math.abs(value) > 2) return value / canvasSize
  return value
}

const parseStickerOverlay = (sticker: DouyinStickerLike): DouyinImageStickerOverlay | undefined => {
  const tag = sticker.tag_interaction
  const text = readString(tag?.title) ?? readString(tag?.custom_tag?.name)
  if (!text) return undefined

  const track = parseTrackEntries(sticker.track_info)[0]
  if (!track) return undefined

  const canvasWidth = readNumber(track.global_width)
  const canvasHeight = readNumber(track.global_height)
  const x = normalizeTrackValue(readNumber(track.x) ?? readNumber(track.global_x), canvasWidth)
  const y = normalizeTrackValue(readNumber(track.y) ?? readNumber(track.global_y), canvasHeight)
  const width = normalizeTrackValue(readNumber(track.w) ?? readNumber(track.global_w), canvasWidth)
  const height = normalizeTrackValue(readNumber(track.h) ?? readNumber(track.global_h), canvasHeight)
  if (x === undefined || y === undefined || width === undefined || height === undefined || width <= 0 || height <= 0) return undefined

  const rawRotation = readNumber(track.r) ?? 0
  const rotation = Math.abs(rawRotation) <= Math.PI * 2 ? (rawRotation * 180) / Math.PI : rawRotation
  const scale = readNumber(track.s) ?? 1

  return {
    text,
    x,
    y,
    width,
    height,
    rotation,
    scale: scale > 0 ? scale : 1,
    orientation: readNumber(tag?.orientation) ?? 0,
    type: readNumber(sticker.type) ?? 19,
    style: parseStickerStyle(sticker.sticker_config)
  }
}

/**
 * 作品级 `image_index` 使用从 0 开始的图片序号；图片级贴字直接归属于当前图片。
 */
export const getDouyinImageStickers = (
  workStickers: DouyinAwemeSticker[] | null | undefined,
  imageStickers: DouyinImageSticker[] | null | undefined,
  imageIndex: number
): DouyinImageSticker[] => [
  ...(Array.isArray(imageStickers) ? imageStickers : []),
  ...(Array.isArray(workStickers) ? workStickers.filter((sticker) => sticker?.image_index === imageIndex) : [])
]

/** 解析指定图片上的 Web/App 悬浮贴字，并去除坐标和文案都相同的重复项。 */
export const getDouyinImageStickerOverlays = (
  workStickers: DouyinAwemeSticker[] | null | undefined,
  imageStickers: DouyinImageSticker[] | null | undefined,
  imageIndex: number
): DouyinImageStickerOverlay[] => {
  const overlays: DouyinImageStickerOverlay[] = []
  const seen = new Set<string>()

  for (const sticker of getDouyinImageStickers(workStickers, imageStickers, imageIndex)) {
    if (!sticker) continue
    const overlay = parseStickerOverlay(sticker as DouyinStickerLike)
    if (!overlay) continue
    const key = `${overlay.text}\u0000${overlay.x.toFixed(6)}\u0000${overlay.y.toFixed(6)}\u0000${overlay.width.toFixed(6)}\u0000${overlay.height.toFixed(6)}`
    if (seen.has(key)) continue
    seen.add(key)
    overlays.push(overlay)
  }

  return overlays
}

/** 将抖音返回的 HEIC 图转成 Chromium 可显示的 JPEG；其他图片格式沿用原 URL。 */
export const processDouyinImageUrl = async (imageUrl: string, options: { forceKnownHeic?: boolean } = {}): Promise<string> => {
  if (!/^https?:\/\//i.test(imageUrl)) return imageUrl

  const shouldForceHeic = options.forceKnownHeic === true && isHeicImageUrl(imageUrl)
  const headers = shouldForceHeic ? {} : await new Networks({ url: imageUrl, type: 'arraybuffer' }).getHeaders()
  const contentType = String(headers['content-type'] ?? '')
    .split(';', 1)[0]
    .trim()
    .toLowerCase()
  if (!shouldForceHeic && contentType !== 'image/heic' && contentType !== 'image/heif') return imageUrl

  const response = await new Networks({ url: imageUrl, type: 'arraybuffer' }).returnResult()
  const decoded = await decode({ buffer: response.data })
  const jpegBuffer = jpeg.encode(
    {
      data: Buffer.from(decoded.data),
      width: decoded.width,
      height: decoded.height
    },
    90
  ).data

  return `data:image/jpeg;base64,${Buffer.from(jpegBuffer).toString('base64')}`
}

/** 优先选择接口提供的 JPEG 静态图候选，避免 live 图首选 VVC/HEIC 容器。 */
export const getDouyinStaticImageUrl = (image: { url_list?: string[] | null }): string | undefined =>
  pickChromiumImageUrl(image.url_list?.[2], image.url_list?.[1], image.url_list?.[0])

/** 给 KTR 模板准备浏览器可显示的图片源：HEIC/HEIF 转 data URL，其余保留原 URL。 */
export const resolveDouyinImageTemplateUrl = async (imageUrl: string): Promise<string> => {
  if (!/^https?:\/\//i.test(imageUrl)) return imageUrl
  try {
    return await processDouyinImageUrl(imageUrl)
  } catch {
    return imageUrl
  }
}

/**
 * 解析抖音作品封面；仅当不存在 Chromium 可显示的 URL 时，尝试下载并转码 HEIC/HEIF 候选。
 * 单个候选转码失败时继续尝试后续候选，绝不把已知 HEIC 原图传入模板。
 */
export const resolveDouyinWorkCoverUrl = async (
  workTypeInfo: DouyinWorkTypeInfo,
  data: Parameters<typeof getWorkCoverCandidates>[1]
): Promise<string> => {
  const coverUrl = getWorkCoverUrl(workTypeInfo, data)
  if (coverUrl) return coverUrl

  const heicCandidates = [...new Set(getWorkCoverCandidates(workTypeInfo, data).filter(isHeicImageUrl))]
  for (const imageUrl of heicCandidates) {
    try {
      const convertedUrl = await processDouyinImageUrl(imageUrl, { forceKnownHeic: true })
      if (convertedUrl && convertedUrl !== imageUrl && !isHeicImageUrl(convertedUrl)) return convertedUrl
    } catch {
      // 继续尝试同一封面的其他候选；全部失败时由调用方按无封面处理。
    }
  }

  return ''
}
