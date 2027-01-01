import fs from 'node:fs/promises'

import { DouyinAppCommentsResponse, DouyinCommentRepliesResponse, DouyinCommentsResponse } from '@ikenxuan/amagi'
import {
  createEmojiNode,
  createLineBreakNode,
  createMentionNode,
  createRichTextDocument,
  createSearchKeywordNode,
  createTextNode,
  type RichTextDocument,
  type RichTextEmojiDefinition,
  type RichTextNode
} from '@kkk/richtext'
import type { DouyinCommentData } from '@template/template/douyin/comment/components/types'
import { common, segment, type Elements, type Message } from 'node-karin'

import { douyinAppApi, douyinWebApi } from '@/module/utils/amagi/client'
import { downloadFile } from '@/module/utils/common/Base'
import { Common } from '@/module/utils/common/Common'
import { Config } from '@/module/utils/config/Config'
import { processImageUrl } from '@/module/utils/media/ImageHelper'
import { buildGoogleMotionPhoto } from '@/module/utils/media/MotionPhoto'
import { logger } from '@/module/utils/runtime/logger'
import { completeDouyinCommentEmojis } from '@/platform/douyin/emoji-resources/store'

import { fetchDouyinCommentReplies, type DouyinCommentOptions } from './commentApi'
import { pickChromiumImageUrl, processDouyinImageUrl } from './image'

/** 一级评论（`douyin.comments` 的元素） */
type DyComment = NonNullable<DouyinCommentsResponse['comments']>[number]
/** `text_extra` 项：一级评论那支在生成树里有完整类型 */
type DyTextExtra = DyComment['text_extra'][number]
/** 回复评论（`douyin.commentReplies` 的元素） */
type DyReplyComment = NonNullable<DouyinCommentRepliesResponse['comments']>[number]

/**
 * 回复评论 + 图片列表。
 *
 * 生成树这份样本里回复都没带图，`commentReplies` 的 `image_list` 被记成 `null`；
 * 实际带图时形状与一级评论一致 —— 只在这一处借用 {@link DyComment} 的那一格，
 * 下游取图就按精确类型写。等 amagi 补上带图的回复样本后删掉本别名。
 */
type DyReplyWithImages = Omit<DyReplyComment, 'image_list'> & { image_list: DyComment['image_list'] }

/**
 * @description 提取评论里的 @ 用户 sec_uid 列表
 */
const extractMentionSecUids = (textExtra: DyTextExtra[] | undefined): string[] | null => {
  if (!Array.isArray(textExtra) || textExtra.length === 0) {
    return null
  }

  const secUids = textExtra.map((item) => item.sec_uid).filter((secUid): secUid is string => Boolean(secUid))

  return secUids.length > 0 ? secUids : null
}

/**
 * @description 解析评论中的搜索词信息
 */
const extractSearchText = (textExtra: DyTextExtra[] | undefined) => {
  if (!Array.isArray(textExtra) || textExtra.length === 0) {
    return null
  }

  const searchItems = textExtra
    .filter((item) => Boolean(item.search_text))
    .map((item) => ({
      search_text: item.search_text ?? '',
      search_query_id: item.search_query_id ?? ''
    }))

  return searchItems.length > 0 ? searchItems : null
}

type DouyinSearchToken = {
  start: number
  end: number
  text: string
  queryId: string
}

type DouyinMentionToken = {
  text: string
  userId: string
}

type DouyinCommentItem = DouyinCommentData['CommentsData'][number]
type DouyinReplyCommentItem = NonNullable<DouyinCommentItem['replyComment']>[number]

export interface DouyinCommentImageMedia {
  imageUrl: string
  liveVideoUrl?: string
  /** 原始逐图 AI 字段，仅明确 true 用于展示，未知类型保留。 */
  isAiImage?: unknown
  aiSourceType?: unknown
  aiUrl?: unknown
}

const asRecord = (value: unknown): Record<string, any> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : undefined

const firstUrl = (...values: unknown[]): string | undefined => {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value
    if (Array.isArray(value) && typeof value[0] === 'string' && value[0].length > 0) return value[0]
  }
  return undefined
}

/** 移动 Web 与 App 评论均可同时携带多张静态图和 Live Photo 视频。 */
const getCommentImageMedia = (imageList: unknown): DouyinCommentImageMedia[] => {
  if (!Array.isArray(imageList)) return []

  return imageList.flatMap((value) => {
    const image = asRecord(value)
    if (!image) return []

    const imageUrl = firstUrl(
      asRecord(image.origin_url)?.url_list,
      asRecord(image.download_url)?.url_list,
      asRecord(image.medium_url)?.url_list,
      asRecord(image.thumb_url)?.url_list
    )
    if (!imageUrl) return []

    const liveVideo = asRecord(image.live_video)
    const video = asRecord(image.video)
    const liveVideoUrl = firstUrl(liveVideo?.url_list, asRecord(liveVideo?.play_addr)?.url_list, asRecord(video?.play_addr_h264)?.url_list)
    return [
      {
        imageUrl,
        ...(liveVideoUrl ? { liveVideoUrl } : {}),
        isAiImage: image.is_ai_image,
        aiSourceType: image.ai_source_type,
        aiUrl: image.ai_url
      }
    ]
  })
}

const getStickerUrl = (sticker: unknown): string | undefined => {
  const stickerRecord = asRecord(sticker)
  return firstUrl(asRecord(stickerRecord?.animate_url)?.url_list)
}

/**
 * 提取评论正文中的搜索词范围。
 *
 * 抖音会把高亮搜索词单独放在 `text_extra` 里，但用户实际看到的是“正文里某一段文字高亮”。
 * 所以这里不能只把它单独透传给 template，而是要把范围信息重新合回正文解析流程里。
 */
const extractSearchTokens = (textExtra: DyTextExtra[] | undefined, text: string): DouyinSearchToken[] => {
  if (!Array.isArray(textExtra) || textExtra.length === 0 || !text) {
    return []
  }

  return textExtra
    .filter(
      (item) =>
        typeof item.start === 'number' &&
        typeof item.end === 'number' &&
        typeof item.search_text === 'string' &&
        item.search_text.length > 0 &&
        item.start >= 0 &&
        item.end > item.start &&
        item.end <= text.length
    )
    .map((item) => ({
      start: item.start,
      end: item.end,
      text: item.search_text ?? '',
      queryId: item.search_query_id ?? ''
    }))
    .filter((item) => text.slice(item.start, item.end) === item.text)
    .sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start))
}

/**
 * 根据抖音 `sec_uid` 反查当前昵称，生成文本中可匹配的 @ 标记。
 *
 * 抖音评论正文里通常只保留 `@昵称` 文本，稳定用户 ID 在 `text_extra` 里。
 * 这里先把 ID 转成 `@昵称 + userId`，后续解析时才能把普通文本切成 mention 节点。
 */
const resolveMentionTokens = async (userIds: string[] | null): Promise<DouyinMentionToken[]> => {
  if (!userIds || userIds.length === 0) {
    return []
  }

  const uniqueUserIds = [...new Set(userIds)]

  const mentionTokens = await Promise.all(
    uniqueUserIds.map(async (secUid) => {
      try {
        const userInfo = await douyinWebApi.userProfile({ sec_uid: secUid })
        const nickname = userInfo.data.user.nickname?.trim()

        if (!nickname || userInfo.data.user.sec_uid !== secUid) {
          return null
        }

        return {
          text: `@${nickname}`,
          userId: secUid
        }
      } catch {
        return null
      }
    })
  )

  return mentionTokens.filter((item): item is DouyinMentionToken => Boolean(item)).sort((a, b) => b.text.length - a.text.length)
}

/**
 * 把抖音评论原始文本解析成共享富文本 JSON。
 *
 * 这里刻意不拼 HTML：
 * - 普通文本原样放进 text 节点，由 React 渲染时自动转义。
 * - 换行符转成 lineBreak 节点，保留原来的视觉换行。
 * - 平台表情转成 emoji 节点，图片 URL 交给 template 侧渲染器再做协议白名单。
 * - @ 用户转成 mention 节点，template 侧只负责套样式。
 */
const buildDouyinRichText = async (
  text: string,
  emojiData: RichTextEmojiDefinition[],
  mentionUserIds: string[] | null,
  searchTokens: DouyinSearchToken[] = []
): Promise<RichTextDocument> => {
  const mentionTokens = await resolveMentionTokens(mentionUserIds)
  const emojiTokens = emojiData.filter((item) => Boolean(item?.name) && Boolean(item?.url)).sort((a, b) => b.name.length - a.name.length)

  const nodes: RichTextNode[] = []
  let buffer = ''
  let index = 0

  const pushBuffer = () => {
    if (buffer.length > 0) {
      nodes.push(createTextNode(buffer))
      buffer = ''
    }
  }

  let searchTokenIndex = 0

  while (index < text.length) {
    while (searchTokens[searchTokenIndex] && searchTokens[searchTokenIndex].start < index) {
      searchTokenIndex += 1
    }

    const currentSearchToken = searchTokens[searchTokenIndex]
    if (currentSearchToken && currentSearchToken.start === index) {
      pushBuffer()
      nodes.push(createSearchKeywordNode(currentSearchToken.text, currentSearchToken.queryId))
      index = currentSearchToken.end
      searchTokenIndex += 1
      continue
    }

    if (text[index] === '\r') {
      pushBuffer()
      if (text[index + 1] === '\n') {
        index += 2
      } else {
        index += 1
      }
      nodes.push(createLineBreakNode())
      continue
    }

    if (text[index] === '\n') {
      pushBuffer()
      nodes.push(createLineBreakNode())
      index += 1
      continue
    }

    const matchedMention = mentionTokens.find((item) => text.startsWith(item.text, index))
    if (matchedMention) {
      pushBuffer()
      nodes.push(createMentionNode(matchedMention.text, matchedMention.userId))
      index += matchedMention.text.length
      continue
    }

    const matchedEmoji = emojiTokens.find((item) => text.startsWith(item.name, index))
    if (matchedEmoji) {
      pushBuffer()
      nodes.push(createEmojiNode(matchedEmoji.name, matchedEmoji.url))
      index += matchedEmoji.name.length
      continue
    }

    buffer += text[index]
    index += 1
  }

  pushBuffer()

  return createRichTextDocument(nodes, { platform: 'douyin' })
}

/**
 * 处理单个评论图片的HEIC转JPG
 * @param imageUrl 图片URL
 * @returns 处理后的图片URL
 */
const processCommentImage = async (imageUrl: string | null): Promise<string | null> => {
  if (!imageUrl) return null
  return await processDouyinImageUrl(imageUrl)
}

type ProcessedDouyinCommentImage = DouyinCommentImageMedia & {
  isLivePhoto: boolean
}

const processCommentImageMedia = async (media: DouyinCommentImageMedia[]): Promise<ProcessedDouyinCommentImage[]> => {
  const processed = await Promise.all(media.map(async (item) => ({ ...item, imageUrl: await processCommentImage(item.imageUrl) })))

  return processed.flatMap((item) => (item.imageUrl ? [{ ...item, imageUrl: item.imageUrl, isLivePhoto: Boolean(item.liveVideoUrl) }] : []))
}

const downloadCommentImage = async (url: string, filepath: string, title: string): Promise<string> => {
  const dataUrl = /^data:image\/(?:jpeg|jpg);base64,(.+)$/i.exec(url)
  if (dataUrl) {
    await fs.writeFile(filepath, Buffer.from(dataUrl[1], 'base64'))
    return filepath
  }

  const downloaded = await downloadFile(url, { title, filepath })
  if (!downloaded.filepath) throw new Error(`评论图片下载失败: ${title}`)
  return downloaded.filepath
}

/** 将评论图片转为可发送图片；Live Photo 会封装成系统实况图。 */
const buildDouyinCommentImageElements = async (
  media: DouyinCommentImageMedia[],
  title: string
): Promise<{ elements: Elements[]; temporaryFiles: string[] }> => {
  const elements: Elements[] = []
  const temporaryFiles: string[] = []
  for (const [index, item] of media.entries()) {
    if (!item.liveVideoUrl) {
      elements.push(segment.image(await processImageUrl(item.imageUrl, title, index)))
      continue
    }

    const basename = `Douyin_comment_live_${Date.now()}_${index}`
    const imagePath = `${Common.tempDri.images}${basename}.jpg`
    const videoPath = `${Common.tempDri.video}${basename}.mp4`
    const motionPhotoPath = `${Common.tempDri.images}${basename}_motion.jpg`

    try {
      const localImagePath = await downloadCommentImage(item.imageUrl, imagePath, `${basename}.jpg`)
      const downloadedVideo = await downloadFile(item.liveVideoUrl, { title: `${basename}.mp4`, filepath: videoPath })
      if (!downloadedVideo.filepath) throw new Error('Live Photo 视频下载失败')

      const merged = await buildGoogleMotionPhoto({
        imagePath: localImagePath,
        videoPath: downloadedVideo.filepath,
        outputPath: motionPhotoPath
      })
      if (!merged) throw new Error('Live Photo 合成失败')
      elements.push(segment.image(motionPhotoPath))
      temporaryFiles.push(motionPhotoPath)
    } catch (error) {
      logger.warn(`[抖音评论] ${basename} 合成 Live Photo 失败，回退发送静态图片: ${error}`)
      elements.push(segment.image(await processImageUrl(item.imageUrl, title, index)))
    } finally {
      await Promise.all([imagePath, videoPath].map((filepath) => Common.removeFile(filepath, true)))
    }
  }
  return { elements, temporaryFiles }
}

/** 评论图片收集与评论解析共用上游响应和媒体转换逻辑。 */
export const sendDouyinCommentImages = async (event: Message, media: DouyinCommentImageMedia[], title: string): Promise<void> => {
  const { elements, temporaryFiles } = await buildDouyinCommentImageElements(media, title)
  try {
    if (event.bot.adapter.name === '@karinjs/console') {
      for (const image of elements) await event.reply(image)
      return
    }

    const forward = common.makeForward(
      elements,
      Config.app.fakeForward ? event.sender.userId : event.bot.account.selfId,
      Config.app.fakeForward ? event.sender.nick : event.bot.account.name
    )
    await event.bot.sendForwardMsg(event.contact, forward, {
      source: '评论图片收集',
      summary: `查看${elements.length}张图片`,
      prompt: '抖音评论解析结果',
      news: [{ text: '点击查看解析结果' }]
    })
  } finally {
    await Promise.all(temporaryFiles.map((filepath) => Common.removeFile(filepath, true)))
  }
}

/**
 *
 * @param {*} data 评论接口的响应体（`comments` 的 `data.data`）
 * @param {*} emojidata 处理过后的emoji列表
 * @returns obj
 */
export const douyinComments = async (
  data: DouyinCommentsResponse | DouyinAppCommentsResponse,
  emojidata: RichTextEmojiDefinition[],
  options: DouyinCommentOptions = {}
) => {
  const commentsData: DouyinCommentItem[] = []
  const imageUrls: string[] = []
  const imageMedia: DouyinCommentImageMedia[] = []
  if (!data.comments || data.comments.length === 0) return { CommentsData: [], image_url: [], image_media: [] }
  const emojiData = completeDouyinCommentEmojis(
    emojidata,
    data.comments.map((comment) => comment.text)
  )
  let id = 1
  for (const comment of data.comments) {
    const cid = comment.cid
    const aweme_id = comment.aweme_id
    const nickname = comment.user?.nickname ?? '未知用户'
    const userimageurl = pickChromiumImageUrl(comment.user?.avatar_thumb?.url_list) ?? ''
    const text = comment.text
    const ip = comment.ip_label ?? '未知'
    const label_type = comment.label_type ?? -1
    const sticker = getStickerUrl(comment.sticker) ?? null
    const digg_count = comment.digg_count
    const commentImageMedia = getCommentImageMedia(comment.image_list)
    const status_label = comment.label_list?.[0]?.text ?? null
    const textExtra = Array.isArray(comment.text_extra) ? (comment.text_extra as DyTextExtra[]) : undefined
    const userintextlongid = extractMentionSecUids(textExtra)
    const search_text = extractSearchText(textExtra)
    const searchTokens = extractSearchTokens(textExtra, text)
    const richText = await buildDouyinRichText(text, emojiData, userintextlongid, searchTokens)

    // 逐张处理图片，并保持 AI 字段、Live Photo 标记与成功处理的图片顺序一致。
    const processedCommentImageMedia = await processCommentImageMedia(commentImageMedia)
    const processedImageUrls = processedCommentImageMedia.map(({ imageUrl }) => imageUrl)
    const commentImageLivePhotos = processedCommentImageMedia.some(({ isLivePhoto }) => isLivePhoto)
      ? processedCommentImageMedia.map(({ isLivePhoto }) => isLivePhoto)
      : undefined
    const processedImageUrl = processedImageUrls[0] ?? null

    // 收集评论图片
    for (const { imageUrl, liveVideoUrl } of processedCommentImageMedia) {
      imageMedia.push({ imageUrl, ...(liveVideoUrl ? { liveVideoUrl } : {}) })
      imageUrls.push(
        imageUrl.startsWith('data:image/jpeg;base64,') ? `base64://${imageUrl.replace('data:image/jpeg;base64,', '')}` : imageUrl
      )
    }

    // 收集表情包图片
    if (sticker) {
      imageUrls.push(sticker)
      imageMedia.push({ imageUrl: sticker })
    }

    const replyComment = options.skipReplies
      ? undefined
      : await fetchDouyinCommentReplies(
          { web: douyinWebApi, app: douyinAppApi },
          { aweme_id, comment_id: cid, number: Config.douyin.subCommentLimit },
          options
        )

    const replyComments: DouyinReplyCommentItem[] = []

    if (replyComment?.data.comments && replyComment.data.comments.length > 0) {
      for (const reply of replyComment.data.comments as unknown as DyReplyComment[]) {
        // 生成树里回复的 image_list 是 null（样本没录到带图的回复），见 DyReplyWithImages
        const replyItem = reply as unknown as DyReplyWithImages
        const replyUserintextlongid = extractMentionSecUids(replyItem.text_extra)
        const replySearchTokens = extractSearchTokens(replyItem.text_extra, replyItem.text)
        const replyEmojiData = completeDouyinCommentEmojis(emojiData, [replyItem.text])
        const replyRichText = await buildDouyinRichText(replyItem.text, replyEmojiData, replyUserintextlongid, replySearchTokens)

        // 处理回复评论的图片列表
        const replyImageMedia = getCommentImageMedia(replyItem.image_list)
        const replyStickerUrl = getStickerUrl(replyItem.sticker)

        let replyImageList: string[] | null = null
        let replyImageLivePhotos: boolean[] | undefined
        let replyImageAiMetadata: Pick<DouyinReplyCommentItem, 'isAiImage' | 'imageAiFlags' | 'imageAiSourceTypes' | 'imageAiUrls'> = {}
        if (replyImageMedia.length > 0) {
          const processedReplyImageMedia = await processCommentImageMedia(replyImageMedia)
          replyImageList = processedReplyImageMedia.map(({ imageUrl }) => imageUrl)
          if (processedReplyImageMedia.length > 0) {
            replyImageAiMetadata = {
              isAiImage: asRecord(replyItem)?.is_ai_image,
              imageAiFlags: processedReplyImageMedia.map(({ isAiImage }) => isAiImage),
              imageAiSourceTypes: processedReplyImageMedia.map(({ aiSourceType }) => aiSourceType),
              imageAiUrls: processedReplyImageMedia.map(({ aiUrl }) => aiUrl)
            }
          }
          if (processedReplyImageMedia.some(({ isLivePhoto }) => isLivePhoto)) {
            replyImageLivePhotos = processedReplyImageMedia.map(({ isLivePhoto }) => isLivePhoto)
          }
          for (const { imageUrl, liveVideoUrl } of processedReplyImageMedia) {
            imageMedia.push({ imageUrl, ...(liveVideoUrl ? { liveVideoUrl } : {}) })
            imageUrls.push(
              imageUrl.startsWith('data:image/jpeg;base64,') ? `base64://${imageUrl.replace('data:image/jpeg;base64,', '')}` : imageUrl
            )
          }
        } else if (replyStickerUrl) {
          replyImageList = [replyStickerUrl]
          imageUrls.push(replyStickerUrl)
          imageMedia.push({ imageUrl: replyStickerUrl })
        }

        replyComments.push({
          create_time: replyItem.create_time,
          nickname: replyItem.user?.nickname ?? '未知用户',
          userimageurl: pickChromiumImageUrl(replyItem.user?.avatar_thumb?.url_list) ?? '',
          text: replyRichText,
          digg_count: replyItem.digg_count,
          ip_label: replyItem.ip_label,
          text_extra: replyItem.text_extra,
          label_text: replyItem.label_text,
          image_list: replyImageList,
          ...(replyImageLivePhotos ? { imageLivePhotos: replyImageLivePhotos } : {}),
          ...replyImageAiMetadata,
          cid: replyItem.cid,
          reply_to_reply_id: replyItem.reply_to_reply_id,
          reply_to_username: replyItem.reply_to_username
        })
      }
    }

    const commentObj: DouyinCommentData['CommentsData'][number] = {
      id: id++,
      replyComment: replyComments.length > 0 ? replyComments : undefined,
      cid,
      aweme_id,
      nickname,
      userimageurl,
      text: richText,
      digg_count,
      ip_label: ip,
      create_time: comment.create_time,
      commentimage: processedImageUrl ?? undefined,
      commentimages: processedImageUrls.length > 0 ? processedImageUrls : undefined,
      ...(commentImageLivePhotos ? { commentImageLivePhotos } : {}),
      ...(processedCommentImageMedia.length > 0
        ? {
            commentIsAiImage: asRecord(comment)?.is_ai_image,
            commentImageAiFlags: processedCommentImageMedia.map(({ isAiImage }) => isAiImage),
            commentImageAiSourceTypes: processedCommentImageMedia.map(({ aiSourceType }) => aiSourceType),
            commentImageAiUrls: processedCommentImageMedia.map(({ aiUrl }) => aiUrl)
          }
        : {}),
      label_type,
      sticker: sticker ?? undefined,
      status_label: status_label ?? undefined,
      is_At_user_id: userintextlongid,
      search_text,
      is_author_digged: comment.is_author_digged ?? false
    }
    commentsData.push(commentObj)
  }

  commentsData.sort((a, b) => b.digg_count - a.digg_count)

  const indexLabelTypeOne = commentsData.findIndex((comment) => comment.label_type === 1)

  if (indexLabelTypeOne !== -1) {
    const authorComment = commentsData.splice(indexLabelTypeOne, 1)[0]
    commentsData.unshift(authorComment)
  }

  return {
    CommentsData: commentsData,
    image_url: imageUrls,
    image_media: imageMedia
  }
}
