import fs from 'node:fs'

import { type DouyinEmojiListResponse, type DouyinMixAwemeResponse, type DouyinUserVideoListResponse } from '@ikenxuan/amagi'
import type { RichTextEmojiDefinition } from '@kkk/richtext'
import type { DouyinUserVideoListData } from '@template/template/douyin/user_profile/components/types'
import { format } from 'date-fns'
import karin, { type Elements, type ImageElement, common, Message, mkdirSync, segment, SendMessage } from 'node-karin'

import type { ParseWorkType } from '@/module/db/statistics'
import { Base, downloadFile, downloadVideo, fileInfo, uploadFile } from '@/module/utils/common/Base'
import { Common, Count } from '@/module/utils/common/Common'
import { createEmojiReactionFlow, type EmojiReactionFlow, settleEmojiReaction } from '@/module/utils/common/EmojiReaction'
import {
  EPISODE_SELECTION_PAGE_SIZE,
  EPISODE_SELECTION_TTL_SECONDS,
  buildEpisodeSelectionReply,
  canRecallEpisodeMessage,
  createEpisodeSelection,
  getEpisodeSelectionScope,
  isButtonSelectionScene,
  markParseStatSkipped,
  parseEpisodeNumber,
  parseEpisodePosterPageAction,
  notifyEpisodeSelectionTimeout,
  setEpisodeSelectionMessage
} from '@/module/utils/common/EpisodeSelection'
import { Config } from '@/module/utils/config/Config'
import { loopVideoWithTransition, type LiveImageMergeOptions } from '@/module/utils/media/FFmpeg'
import { processLocalImageFile, processImageUrl } from '@/module/utils/media/ImageHelper'
import { buildGoogleMotionPhoto } from '@/module/utils/media/MotionPhoto'
import { baseHeaders, Networks } from '@/module/utils/Network'
import { Render } from '@/module/utils/Render'
import { logger } from '@/module/utils/runtime/logger'
import { fetchDouyinComments } from '@/platform/douyin/content/commentApi'
import { douyinComments, sendDouyinCommentImages } from '@/platform/douyin/content/comments'
import { burnDouyinDanmaku, type DouyinDanmakuElem } from '@/platform/douyin/content/danmaku'
import {
  getDouyinImageStickerOverlays,
  getDouyinStaticImageUrl,
  pickChromiumImageUrl,
  resolveDouyinImageTemplateUrl
} from '@/platform/douyin/content/image'
import { fetchDouyinMusic } from '@/platform/douyin/content/music'
import { selectDouyinVideoSource, type dyVideo, buildDouyinPlayUrl } from '@/platform/douyin/content/videoQuality'
import { fetchDouyinWork } from '@/platform/douyin/content/work'
import { getDouyinLiveImageSendPolicy, getWorkTypeInfo, getWorkCoverUrl } from '@/platform/douyin/content/workType'
import { formatDouyinPublishLocation, resolveDouyinWorkPublication } from '@/platform/douyin/publication'
import { renderWorkImage } from '@/platform/douyin/push/render'
import { toDouyinShortUrl } from '@/platform/douyin/share/shortUrl'
import { buildDouyinWorkDetail, type DouyinAwemeImage, type DouyinWorkVideo } from '@/platform/douyin/types'
import { DouyinDataTypes, DouyinIdData } from '@/types'

let mp4size = ''
let img

/** 把 KTR 返回的 base64 图片落盘，供实况图封面/视频过渡复用。 */
const saveRenderedImageToFile = (element: ImageElement | undefined, filePath: string): string | undefined => {
  const file = String(element?.file ?? '')
  const base64 = file.startsWith('base64://')
    ? file.slice('base64://'.length)
    : file.startsWith('data:image/')
      ? file.slice(file.indexOf(',') + 1)
      : ''
  if (!base64) return undefined
  try {
    fs.writeFileSync(filePath, Buffer.from(base64, 'base64'))
    return filePath
  } catch (error) {
    logger.warn(`保存贴字合成图失败: ${error instanceof Error ? error.message : '未知错误'}`)
    return undefined
  }
}

const sendDouyinForward = async (event: Message, elements: Elements[][], options: { source: string; prompt: string; summary: string }) => {
  if (event.bot.adapter?.name === '@karinjs/console') {
    for (const element of elements) await event.reply(element)
    return
  }

  const forward = common.makeForward(
    elements,
    Config.app.fakeForward ? event.sender.userId : event.bot.account.selfId,
    Config.app.fakeForward ? event.sender.nick : event.bot.account.name
  )
  await event.bot.sendForwardMsg(event.contact, forward, {
    ...options,
    summary: options.summary.replace('{count}', String(forward.length)),
    news: [{ text: '点击查看解析结果' }]
  })
}

export class DouYin extends Base {
  e: Message
  type: DouyinDataTypes[keyof DouyinDataTypes]
  is_slides: boolean
  /** 强制烧录弹幕（用于 #弹幕解析 命令） */
  forceBurnDanmaku: boolean
  /** 标记是否已处理 live 图（用于判断是否需要发送音频） */
  hasProcessedLiveImage: boolean
  /** 仅当前口令生成的one_work作品可使用，切换作品不继承目标CID。 */
  private readonly targetComment?: { awemeId: string; commentId: string }
  /** 请求开始前明确选定的历史日常合同；不从全局开关或其他作品继承。 */
  private readonly storyWorkId?: string
  /**
   * 本次解析的内容形态，供统计埋点读取。
   * 取不到时只是不记「内容形态」这个维度，解析总次数照常累计。
   */
  workType?: ParseWorkType
  get botadapter(): string {
    return this.e.bot?.adapter?.name
  }

  constructor(
    e: Message,
    iddata: DouyinIdData,
    options?: { forceBurnDanmaku?: boolean; targetCommentId?: string; workDetailProfile?: 'story38' }
  ) {
    super(e)
    this.e = e
    this.type = iddata?.type
    this.is_slides = false
    this.forceBurnDanmaku = options?.forceBurnDanmaku ?? false
    this.hasProcessedLiveImage = false
    if (
      options?.workDetailProfile === 'story38' &&
      iddata?.type === 'one_work' &&
      typeof iddata.aweme_id === 'string' &&
      /^\d+$/.test(iddata.aweme_id)
    )
      this.storyWorkId = iddata.aweme_id
    if (
      iddata?.type === 'one_work' &&
      typeof iddata.aweme_id === 'string' &&
      /^\d+$/.test(iddata.aweme_id) &&
      typeof options?.targetCommentId === 'string' &&
      /^\d+$/.test(options.targetCommentId)
    )
      this.targetComment = { awemeId: iddata.aweme_id, commentId: options.targetCommentId }
  }

  async DouyinHandler(data: DouyinIdData) {
    if (Config.app.parseTip) {
      this.e.reply('检测到抖音链接，开始解析')
    }
    switch (this.type) {
      case 'one_work': {
        const douyinApp = Config.laboratory?.douyinApp
        const preferMobileWork = Boolean(douyinApp?.dailyWork)
        // 贴字只认Web-App主响应；允许降为普通图文，但不能把缺贴字的网页回退冒合成成功。
        const useStickerOverlay = preferMobileWork && (douyinApp?.imageStickerOverlay ?? false)
        const hasWebCookie = Boolean(Config.amagi.cookies?.douyin?.trim())
        const appFallback = Boolean(douyinApp?.signUrl?.trim())
        // 账号使用App详情；游客Web-App缺数据才同身份普通Web一次回退。验证/登录拒绝不换身份。
        const webAppSource = hasWebCookie ? 'web-cookie' : 'web-guest'
        const useStoryContract = this.storyWorkId !== undefined && this.storyWorkId === data.aweme_id
        if (useStoryContract && !hasWebCookie) {
          await this.e.reply('限时日常直调需要配置有效的网页 Cookie；本次未发起请求')
          return false
        }
        const workData = await fetchDouyinWork(
          this.amagi.douyin,
          data.aweme_id,
          useStoryContract
            ? { webAppSource: 'web-cookie', webAppDetailProfile: 'story38' }
            : hasWebCookie
              ? {
                  webAppSource: 'web-cookie',
                  webAppDetailProfile: 'default',
                  webMediaSupplement: true,
                  stickerWebFallback: useStickerOverlay
                }
              : {
                  webAppSource: 'web-guest',
                  webAppDetailProfile: 'default',
                  guestWebFallback: true,
                  stickerWebFallback: useStickerOverlay
                }
        )

        // 复用信息卡的API字段判定：有效文章正文/图文枚举/图片数组优先，不能只按0猜视频。
        const workTypeInfo = getWorkTypeInfo(workData.data.aweme_detail)
        const isArticle = workTypeInfo.isArticle
        const isVideo = workTypeInfo.isVideo && [0, 4, 55, 61].includes(workData.data.aweme_detail.aweme_type)
        if (!isArticle && !isVideo && !workTypeInfo.isImage) {
          await this.e.reply('已取得作品详情，暂不支持该作品类型')
          return true
        }
        // 日常是独立生命周期标记，不把图文改成文章或视频，不靠分享URL猜测。
        const isTimeLimitedDaily = workData.data.aweme_detail.is_25_story === 1 || workData.data.aweme_detail.is_story === 1

        /** 只消费当前作品Web-App主响应中的贴字，失败不把网页图片说成贴字合成成功。 */
        const renderStickerImage = async (
          imageUrl: string,
          image: DouyinAwemeImage,
          index: number
        ): Promise<ImageElement[] | undefined> => {
          if (!useStickerOverlay || workData.data.aweme_detail.publication_source !== 'web-app') return undefined
          const stickers = getDouyinImageStickerOverlays(workData.data.aweme_detail.interaction_stickers, image.interaction_stickers, index)
          if (!stickers.length) return undefined

          try {
            return await Render(this.e, 'douyin/image-sticker', {
              image: await resolveDouyinImageTemplateUrl(imageUrl),
              width: image.width && image.width > 0 ? image.width : 1440,
              height: image.height && image.height > 0 ? image.height : 1920,
              stickers
            })
          } catch (error) {
            logger.warn(
              `抖音图文贴字合成失败，回退原图 (aweme_id=${workData.data.aweme_detail.aweme_id}, image=${index + 1}): ${
                error instanceof Error ? error.message : '未知错误'
              }`
            )
            return undefined
          }
        }

        const targetComment = this.targetComment
        const targetCommentId = targetComment && targetComment.awemeId === data.aweme_id ? targetComment.commentId : undefined
        const preferMobileComments = douyinApp?.appComments ?? false
        const CommentsData =
          isTimeLimitedDaily || !Config.douyin.sendContent.includes('comment')
            ? undefined
            : await fetchDouyinComments(
                this.amagi.douyin,
                { aweme_id: data.aweme_id, number: Config.douyin.numcomment },
                preferMobileComments,
                appFallback,
                webAppSource
              )
                .then((page) => {
                  if (!targetCommentId) return page
                  const target = page.result.data.comments?.find(
                    (comment) =>
                      typeof comment.cid === 'string' &&
                      /^\d+$/.test(comment.cid) &&
                      comment.cid === targetCommentId &&
                      typeof comment.aweme_id === 'string' &&
                      /^\d+$/.test(comment.aweme_id) &&
                      comment.aweme_id === data.aweme_id
                  )
                  if (!target) return undefined
                  return {
                    ...page,
                    // 只缩减原页的同类型评论数组，不改变各响应成员自己的字段与必填关系。
                    result: { ...page.result, data: { ...page.result.data, comments: [target] } as typeof page.result.data },
                    options: { ...page.options, skipReplies: true }
                  }
                })
                .catch((error: unknown) => {
                  if (!targetCommentId) throw error
                  logger.warn(`[抖音评论] 未取到口令指定评论 (aweme_id=${data.aweme_id}, cid=${targetCommentId})`)
                  return undefined
                })
        this.is_slides = workData.data.aweme_detail.is_slides === true
        // 统计用的内容形态，与下面渲染 `Type` 用的是同一套判定，保证统计口径和用户看到的一致
        this.workType = isArticle ? 'article' : isVideo ? 'video' : this.is_slides ? 'collection' : 'gallery'
        let g_video_url = ''
        let g_title

        /** 图集 */
        let imagenum = 0
        let incompleteImageMedia = false
        const usableLiveImageAddress = (image: DouyinAwemeImage) =>
          [image.video?.play_addr_h264, image.video?.play_addr].find((address) =>
            address?.url_list?.some((url: unknown) => typeof url === 'string' && url.trim())
          )
        if (workTypeInfo.isImage) {
          const images = workData.data.aweme_detail.images
          incompleteImageMedia =
            !images?.length ||
            images.some(
              (image) => !getDouyinStaticImageUrl(image) || ([4, 5].includes(image.clip_type ?? 2) && !usableLiveImageAddress(image))
            )
        }
        if (!isVideo && !isArticle) {
          switch (true) {
            // 图集
            case this.is_slides === false && workData.data.aweme_detail.images !== null: {
              const imageres: Elements[][] = []
              let image_url = ''
              // 使用可选链和空值合并操作符确保安全访问
              const images = workData.data.aweme_detail.images ?? []

              // 检查是否包含 live 图（clip_type !== 2）
              const hasLiveImage = images.some((item: DouyinAwemeImage) => (item.clip_type ?? 2) !== 2)

              if (hasLiveImage) {
                // 包含 live 图，需要特殊处理
                const processedImages: Elements[][] = []
                const temp: fileInfo[] = []
                let hasGeneratedLivePhoto = false // 标记是否生成了实况图

                // 设置标题
                const title = workData.data.aweme_detail.preview_title.substring(0, 50).replace(/[\\/:*?"<>|\r\n]/g, ' ')
                g_title = title

                /** 下载 BGM（如果存在） */
                let liveimgbgm: fileInfo | null = null
                let bgmContext: LiveImageMergeOptions['context'] | null = null
                const mergeMode = Config.douyin.liveImageMergeMode ?? 'independent'

                if (workData.data.aweme_detail.music) {
                  let mp3Path = ''
                  if (workData.data.aweme_detail.music.play_url.uri === '') {
                    const extraData = JSON.parse(workData.data.aweme_detail.music.extra)
                    mp3Path = extraData.original_song_url
                  } else {
                    mp3Path = workData.data.aweme_detail.music.play_url.uri
                  }

                  liveimgbgm = await downloadFile(mp3Path, {
                    title: `Douyin_tmp_A_${Date.now()}.mp3`,
                    headers: this.headers
                  })
                  temp.push(liveimgbgm)
                }

                for (const [index, imageItem] of images.entries()) {
                  imagenum++

                  // 静态图片，clip_type为2或undefined
                  if (imageItem.clip_type === 2 || imageItem.clip_type === undefined) {
                    image_url = getDouyinStaticImageUrl(imageItem) ?? ''
                    if (!image_url) {
                      imagenum--
                      continue
                    }
                    const stickerImages = await renderStickerImage(image_url, imageItem, index)
                    processedImages.push(stickerImages ?? [segment.image(await processImageUrl(image_url, g_title, index))])

                    if (Config.app.removeCache === false) {
                      mkdirSync(`${Common.tempDri.images}${g_title}`)
                      const path = `${Common.tempDri.images}${g_title}/${index + 1}.png`
                      await new Networks({ url: image_url, type: 'arraybuffer' })
                        .getData()
                        .then((data) => fs.promises.writeFile(path, Buffer.from(data)))
                    }
                    continue
                  }

                  /**
                   * live 图。
                   * 生成类型里 `video` 是可选的（静态图不带它），静态图上面已经 `continue` 掉了；
                   * 这里再兜一层，遇到标着 clip_type 却没有视频源的脏数据就跳过，别拿 undefined 去拼 URL。
                   */
                  const liveAddress = usableLiveImageAddress(imageItem)
                  const staticImageUrl = getDouyinStaticImageUrl(imageItem)
                  if (!liveAddress) {
                    incompleteImageMedia = true
                    if (staticImageUrl) {
                      const overlay = await renderStickerImage(staticImageUrl, imageItem, index)
                      processedImages.push(overlay ?? [segment.image(await processImageUrl(staticImageUrl, g_title, index))])
                    }
                    continue
                  }
                  const liveimg = await downloadFile(buildDouyinPlayUrl(liveAddress), {
                    title: `Douyin_tmp_V_${Date.now()}.mp4`,
                    headers: this.headers
                  })

                  if (liveimg.filepath) {
                    const outputPath = Common.tempDri.video + `Douyin_Result_${Date.now()}.mp4`
                    const loopCount = imageItem.clip_type === 4 ? 1 : 3
                    let staticImgPath = ''
                    if (staticImageUrl) {
                      const staticImg = await downloadFile(staticImageUrl, {
                        title: `Douyin_static_${Date.now()}_${index}.jpg`,
                        headers: this.headers,
                        filepath: Common.tempDri.images + `Douyin_static_${Date.now()}_${index}.jpg`
                      })
                      temp.push({ filepath: staticImg.filepath, totalBytes: 0 })
                      staticImgPath = staticImg.filepath ?? ''
                    }

                    const overlayElements = staticImageUrl ? await renderStickerImage(staticImageUrl, imageItem, index) : undefined
                    if (overlayElements?.[0] && staticImgPath) {
                      const overlayPath = Common.tempDri.images + `Douyin_sticker_${Date.now()}_${index}.png`
                      const savedOverlay = saveRenderedImageToFile(overlayElements[0], overlayPath)
                      if (savedOverlay) {
                        temp.push({ filepath: savedOverlay, totalBytes: 0 })
                        staticImgPath = savedOverlay
                      }
                    }

                    const { shouldGenerateVideo, shouldGenerateLivePhoto } = getDouyinLiveImageSendPolicy(
                      imageItem.clip_type,
                      Config.app.livePhotoMode ?? 'video_and_livephoto'
                    )

                    // 生成视频
                    if (shouldGenerateVideo) {
                      const transitionEnabled = loopCount > 1 && Boolean(staticImgPath)
                      const safeStaticPath = staticImgPath || liveimg.filepath
                      const result = await loopVideoWithTransition({
                        inputPath: liveimg.filepath,
                        outputPath,
                        loopCount,
                        staticImagePath: safeStaticPath,
                        transitionEnabled,
                        bgmPath: liveimgbgm?.filepath,
                        mergeMode,
                        context: bgmContext ?? undefined
                      })
                      const success = result.success
                      if (mergeMode === 'continuous' && result.context) {
                        bgmContext = result.context
                      }

                      if (success) {
                        const filePath = Common.tempDri.video + `tmp_${Date.now()}.mp4`
                        fs.renameSync(outputPath, filePath)
                        logger.mark(`视频文件重命名完成: ${outputPath.split('/').pop()} -> ${filePath.split('/').pop()}`)
                        temp.push({ filepath: filePath, totalBytes: 0 })
                        const videoPath =
                          Config.app.videoSendMode === 'base64'
                            ? `base64://${fs.readFileSync(filePath).toString('base64')}`
                            : `file://${filePath}`
                        processedImages.push([segment.video(videoPath)])
                      }
                    }

                    // 生成实况图（clip_type === 5 是 livePhoto）
                    if (shouldGenerateLivePhoto && imageItem.clip_type === 5 && staticImageUrl) {
                      let hasPushedMotionPhotoCover = false
                      if (staticImgPath) {
                        const motionPhotoCoverPath =
                          Common.tempDri.images + `MVIMG_${format(new Date(), 'yyyyMMdd_HHmmss_SSS')}_${index}.jpg`
                        const motionPhotoCreated = await buildGoogleMotionPhoto({
                          imagePath: staticImgPath,
                          videoPath: liveimg.filepath,
                          outputPath: motionPhotoCoverPath
                        })
                        if (motionPhotoCreated) {
                          temp.push({ filepath: motionPhotoCoverPath, totalBytes: 0 })
                          const motionPhotoCover = processLocalImageFile(motionPhotoCoverPath)
                          processedImages.push([segment.image(motionPhotoCover)])
                          hasPushedMotionPhotoCover = true
                        }
                      }
                      if (!hasPushedMotionPhotoCover) {
                        processedImages.push(overlayElements ?? [segment.image(await processImageUrl(staticImageUrl, g_title, index))])
                      } else {
                        hasGeneratedLivePhoto = true // 标记已生成实况图
                      }
                    }

                    logger.mark('正在尝试删除缓存文件')
                    await Common.removeFile(liveimg.filepath, true)
                  }
                }

                // 如果生成了实况图，添加提示图片
                if (hasGeneratedLivePhoto) {
                  const tipImg = await Render(this.e, 'other/live-photo-tip', {
                    title: '实况照片已生成',
                    description: '保存原图到相册即可识别为实况图'
                  })
                  processedImages.push(tipImg)
                }

                try {
                  if (processedImages.length === 0) {
                    logger.warn(`抖音图集解析未生成可发送内容，aweme_id=${workData.data.aweme_detail.aweme_id}`)
                  } else {
                    await sendDouyinForward(this.e, processedImages, {
                      source: '图集内容',
                      summary: '查看{count}张图片/视频消息',
                      prompt: '抖音图集解析结果'
                    })
                  }
                } finally {
                  for (const item of temp) {
                    await Common.removeFile(item.filepath, true)
                  }
                }

                // 标记已处理 live 图，不需要单独发送音频
                this.hasProcessedLiveImage = true
              } else {
                // 纯静态图集，每张图片按自身贴字合成后再发送
                for (const [index, imageItem] of images.entries()) {
                  // 获取图片地址，优先使用第三个URL，其次使用第二个URL
                  image_url = getDouyinStaticImageUrl(imageItem) ?? ''

                  // 处理标题，去除特殊字符
                  const title = workData.data.aweme_detail.preview_title.substring(0, 50).replace(/[\\/:*?"<>|\r\n]/g, ' ')
                  g_title = title

                  if (!image_url) continue
                  const stickerImages = await renderStickerImage(image_url, imageItem, index)
                  imageres.push(stickerImages ?? [segment.image(await processImageUrl(image_url, g_title, index))])
                  imagenum++

                  if (Config.app.removeCache === false) {
                    mkdirSync(`${Common.tempDri.images}${g_title}`)
                    const path = `${Common.tempDri.images}${g_title}/${index + 1}.png`
                    await new Networks({ url: image_url, type: 'arraybuffer' })
                      .getData()
                      .then((data) => fs.promises.writeFile(path, Buffer.from(data)))
                  }
                }
                if (imageres.length === 0) {
                  logger.warn(`抖音图集没有 Chromium 可显示的图片候选，aweme_id=${workData.data.aweme_detail.aweme_id}`)
                  break
                }
                if (imageres.length === 1) {
                  await this.e.reply(imageres[0]!)
                } else {
                  await sendDouyinForward(this.e, imageres, {
                    source: '图片合集',
                    summary: '查看{count}张图片消息',
                    prompt: '抖音图集解析结果'
                  })
                }
              }
              break
            }
            // 合辑
            case workData.data.aweme_detail.is_slides === true && workData.data.aweme_detail.images !== null: {
              const images: Elements[][] = []
              const temp: fileInfo[] = []
              let hasGeneratedLivePhoto = false // 标记是否生成了实况图

              /** 下载 BGM（如果存在） */
              let liveimgbgm: fileInfo | null = null
              let bgmContext: LiveImageMergeOptions['context'] | null = null
              const mergeMode = Config.douyin.liveImageMergeMode ?? 'independent'

              if (workData.data.aweme_detail.music) {
                let mp3Path = ''
                // 该声音由于版权原因在当前地区不可用
                if (workData.data.aweme_detail.music.play_url.uri === '') {
                  const extraData = JSON.parse(workData.data.aweme_detail.music.extra)
                  mp3Path = extraData.original_song_url
                } else {
                  mp3Path = workData.data.aweme_detail.music.play_url.uri
                }

                liveimgbgm = await downloadFile(mp3Path, {
                  title: `Douyin_tmp_A_${Date.now()}.mp3`,
                  headers: this.headers
                })
                temp.push(liveimgbgm)
              }

              const images1 = workData.data.aweme_detail.images ?? []
              if (!images1.length) {
                logger.debug('未获取到合辑的图片数据')
              }

              for (const [index, item] of images1.entries()) {
                imagenum++
                // 静态图片，clip_type为2或undefined
                if (item.clip_type === 2 || item.clip_type === undefined) {
                  const staticImageUrl = getDouyinStaticImageUrl(item)
                  if (!staticImageUrl) {
                    imagenum--
                    continue
                  }
                  const stickerImages = await renderStickerImage(staticImageUrl, item, index)
                  images.push(stickerImages ?? [segment.image(await processImageUrl(staticImageUrl, g_title, index))])
                  continue
                }
                /** 动图/短片（同图集分支：`video` 在生成类型里是可选的，没有就跳过这一项） */
                const liveAddress = usableLiveImageAddress(item)
                const staticImageUrl = getDouyinStaticImageUrl(item)
                if (!liveAddress) {
                  incompleteImageMedia = true
                  if (staticImageUrl) {
                    const overlay = await renderStickerImage(staticImageUrl, item, index)
                    images.push(overlay ?? [segment.image(await processImageUrl(staticImageUrl, g_title, index))])
                  }
                  continue
                }
                const livePhoto = await downloadFile(buildDouyinPlayUrl(liveAddress), {
                  title: `Douyin_tmp_V_${Date.now()}.mp4`,
                  headers: this.headers
                })

                if (livePhoto.filepath) {
                  const outputPath = Common.tempDri.video + `Douyin_Result_${Date.now()}.mp4`
                  const loopCount = item.clip_type === 4 ? 1 : 3
                  let staticImgPath = ''
                  if (staticImageUrl) {
                    const staticImg = await downloadFile(staticImageUrl, {
                      title: `Douyin_static_${Date.now()}_${index}.jpg`,
                      headers: this.headers,
                      filepath: Common.tempDri.images + `Douyin_static_${Date.now()}_${index}.jpg`
                    })
                    temp.push({ filepath: staticImg.filepath, totalBytes: 0 })
                    staticImgPath = staticImg.filepath ?? ''
                  }

                  const overlayElements = staticImageUrl ? await renderStickerImage(staticImageUrl, item, index) : undefined
                  if (overlayElements?.[0] && staticImgPath) {
                    const overlayPath = Common.tempDri.images + `Douyin_sticker_${Date.now()}_${index}.png`
                    const savedOverlay = saveRenderedImageToFile(overlayElements[0], overlayPath)
                    if (savedOverlay) {
                      temp.push({ filepath: savedOverlay, totalBytes: 0 })
                      staticImgPath = savedOverlay
                    }
                  }

                  const { shouldGenerateVideo, shouldGenerateLivePhoto } = getDouyinLiveImageSendPolicy(
                    item.clip_type,
                    Config.app.livePhotoMode ?? 'video_and_livephoto'
                  )

                  // 生成视频
                  if (shouldGenerateVideo) {
                    const transitionEnabled = loopCount > 1 && Boolean(staticImgPath)
                    const safeStaticPath = staticImgPath || livePhoto.filepath
                    const result = await loopVideoWithTransition({
                      inputPath: livePhoto.filepath,
                      outputPath,
                      loopCount,
                      staticImagePath: safeStaticPath,
                      transitionEnabled,
                      bgmPath: liveimgbgm?.filepath,
                      mergeMode,
                      context: bgmContext ?? undefined
                    })
                    const success = result.success
                    if (mergeMode === 'continuous' && result.context) {
                      bgmContext = result.context
                    }

                    if (success) {
                      const filePath = Common.tempDri.video + `tmp_${Date.now()}.mp4`
                      fs.renameSync(outputPath, filePath)
                      logger.mark(`视频文件重命名完成: ${outputPath.split('/').pop()} -> ${filePath.split('/').pop()}`)
                      temp.push({ filepath: filePath, totalBytes: 0 })
                      const videoPath =
                        Config.app.videoSendMode === 'base64'
                          ? `base64://${fs.readFileSync(filePath).toString('base64')}`
                          : `file://${filePath}`
                      images.push([segment.video(videoPath)])
                    }
                  }

                  // 生成实况图（clip_type === 5 是 livePhoto，clip_type === 4 短片按视频发送）
                  if (shouldGenerateLivePhoto && item.clip_type === 5 && staticImageUrl) {
                    let hasPushedMotionPhotoCover = false
                    if (staticImgPath) {
                      const motionPhotoCoverPath = Common.tempDri.images + `MVIMG_${format(new Date(), 'yyyyMMdd_HHmmss_SSS')}_${index}.jpg`
                      const motionPhotoCreated = await buildGoogleMotionPhoto({
                        imagePath: staticImgPath,
                        videoPath: livePhoto.filepath,
                        outputPath: motionPhotoCoverPath
                      })
                      if (motionPhotoCreated) {
                        temp.push({ filepath: motionPhotoCoverPath, totalBytes: 0 })
                        const motionPhotoCover = processLocalImageFile(motionPhotoCoverPath)
                        images.push([segment.image(motionPhotoCover)])
                        hasPushedMotionPhotoCover = true
                      }
                    }
                    if (!hasPushedMotionPhotoCover) {
                      images.push(overlayElements ?? [segment.image(await processImageUrl(staticImageUrl, g_title, index))])
                    } else {
                      hasGeneratedLivePhoto = true // 标记已生成实况图
                    }
                  }

                  logger.mark('正在尝试删除缓存文件')
                  await Common.removeFile(livePhoto.filepath, true)
                }
              }

              // 如果生成了实况图，添加提示图片
              if (hasGeneratedLivePhoto) {
                const tipImg = await Render(this.e, 'other/live-photo-tip', {
                  title: '实况照片已生成',
                  description: '保存原图到相册即可识别为实况图'
                })
                images.push(tipImg)
              }

              try {
                if (images.length === 0) {
                  logger.warn(`抖音合辑解析未生成可发送内容，aweme_id=${workData.data.aweme_detail.aweme_id}`)
                } else {
                  await sendDouyinForward(this.e, images, {
                    source: '合辑内容',
                    summary: '查看{count}张图片/视频消息',
                    prompt: '抖音合辑解析结果'
                  })
                }
              } finally {
                for (const item of temp) {
                  await Common.removeFile(item.filepath, true)
                }
              }
              break
            }
          }
        }

        if (incompleteImageMedia) await this.e.reply('部分图文媒体未取得，已保留可用内容')

        /** 背景音乐 */
        if (workData.data.aweme_detail.music) {
          const music = workData.data.aweme_detail.music
          let music_url = ''
          // 该声音由于版权原因在当前地区不可用
          if (music.play_url.uri === '') {
            const extraData = JSON.parse(music.extra)
            music_url = extraData.original_song_url
          } else {
            music_url = music.play_url.uri
          }
          if (!isVideo && Config.app.removeCache === false && music_url !== undefined) {
            try {
              const title = g_title ?? workData.data.aweme_detail.preview_title.substring(0, 50).replace(/[\\/:*?"<>|\r\n]/g, ' ')
              const path = Common.tempDri.images + `${title}.mp3`
              await downloadFile(music_url, { title, filepath: path })
            } catch (error) {
              logger.debug('BGM 下载失败:', error)
            }
          }
          // 图集、合辑、文章都发送BGM
          const haspath = music_url && !isVideo && music_url !== undefined && !this.hasProcessedLiveImage
          if (haspath) {
            const audioFile = await downloadFile(music_url, {
              title: `Douyin_BGM_${Date.now()}.mp3`,
              headers: this.headers
            })
            if (audioFile.filepath) {
              const audioBase64 = `base64://${fs.readFileSync(audioFile.filepath).toString('base64')}`
              await this.e.reply(segment.record(audioBase64, false))
              await Common.removeFile(audioFile.filepath, true)
            }
          }
        }

        /** 视频 */
        let FPS
        const sendvideofile = true
        type VideoType = DouyinWorkVideo
        /**
         * 图文/文章作品的 video 字段不含 bit_rate，不能无条件初始化，
         * 否则会在这里直接抛 TypeError；仅在视频分支内赋值，其余场景保持 null。
         */
        let video: VideoType | null = null
        /** 按画质偏好选中、即将下载发送的那一路视频源 */
        let selectedVideo: dyVideo | null = null
        if (isVideo) {
          // 视频地址特殊判断：play_addr_h264、play_addr、
          video = workData.data.aweme_detail.video as VideoType
          FPS = video?.bit_rate?.[0]?.FPS ?? '获取失败' // FPS

          logger.debug(`开始排除不符合条件的视频分辨率；\n
              共拥有${logger.yellow(video?.bit_rate?.length ?? 0)}个视频源\n
              视频ID：${logger.green(workData.data.aweme_detail.aweme_id)}\n
              分享链接：${logger.green(workData.data.aweme_detail.share_url)}
              `)
          // 只把选中项取到局部变量，不再原地覆盖 video.bit_rate：
          // video 是 aweme_detail.video 的同一个引用，覆盖它会把整个作品详情的视频源列表截断成一项，
          // 污染后面所有拿 Detail_Data 的下游（渲染、推送复用）。
          selectedVideo = video ? selectDouyinVideoSource(video, Config.douyin.videoQuality, Config.douyin.maxAutoVideoSize) : null
          if (!selectedVideo) {
            throw new Error(`未找到可用的视频源，aweme_id=${workData.data.aweme_detail.aweme_id}`)
          }
          // url_list[2] 是 www.douyin.com/aweme/v1/play 的包装 URL，会按 Douyin 负载均衡 302
          // 到任意 CDN，部分 CDN（如 cjjd14.com、n98-v-ncdnon）返回非 MP4 乱码字节。
          // 直接用 url_list[0] 的签名直链规避包装跳转。
          g_video_url = selectedVideo.play_addr.url_list[0] ?? selectedVideo.play_addr.url_list[1] ?? selectedVideo.play_addr.url_list[2]
          const title = workData.data.aweme_detail.preview_title.substring(0, 80).replace(/[\\/:*?"<>|\r\n]/g, ' ') // video title
          g_title = title
          mp4size = (selectedVideo.play_addr.data_size / (1024 * 1024)).toFixed(2)
        }
        const isByteVC1Video = selectedVideo?.is_bytevc1 === 1
        if (isByteVC1Video) {
          logger.debug('[抖音] 检测到 ByteVC1 视频源，发送前会转码为 H.264/AAC')
        }

        if (Config.douyin.sendContent.includes('info')) {
          if (Config.douyin.videoInfoMode === 'text') {
            // 构建回复内容数组
            const replyContent: SendMessage = []
            const { digg_count, share_count, collect_count, comment_count, recommend_count } = workData.data.aweme_detail.statistics
            const detail = workData.data.aweme_detail
            const publishLocation = isVideo ? formatDouyinPublishLocation(resolveDouyinWorkPublication(detail)) : undefined
            const coverImageUrl = isVideo
              ? getWorkCoverUrl(getWorkTypeInfo(detail), detail)
              : pickChromiumImageUrl(
                  isArticle ? detail.video?.origin_cover?.url_list : undefined,
                  !isArticle ? detail.images?.flatMap((image: DouyinAwemeImage) => image.url_list) : undefined
                )
            const coverUrl = coverImageUrl ? await processImageUrl(coverImageUrl, detail.desc) : ''
            const contentMap = {
              cover: coverUrl ? segment.image(coverUrl) : undefined,
              title: segment.text(`\n📺 标题: ${detail.desc}\n${publishLocation ? `发布地: ${publishLocation}\n` : ''}`),
              author: segment.text(`\n👤 作者: ${workData.data.aweme_detail.author.nickname}\n`),
              stats: segment.text(formatVideoStats(digg_count, share_count, collect_count, comment_count, recommend_count))
            }
            // 重新排序
            const fixedOrder: (keyof typeof contentMap)[] = ['cover', 'title', 'author', 'stats']
            fixedOrder.forEach((item) => {
              if (Config.douyin.displayContent.includes(item) && contentMap[item]) {
                replyContent.push(contentMap[item])
              }
            })
            if (replyContent.length > 0) {
              this.e.reply(replyContent)
            }
          } else {
            const aweme = workData.data.aweme_detail
            const userProfile = await this.amagi.douyin.web.userProfile({
              sec_uid: aweme.author.sec_uid
            })
            // 作品详情二维码统一用抖音签发的短链：视频作品用选档后的下载直链、
            // 图文/文章用规范网页链接，先签发短链再交给 ktr 渲染；签发失败回退原链接。
            const shareLink = await toDouyinShortUrl(
              isVideo && selectedVideo
                ? buildDouyinPlayUrl(selectedVideo.play_addr)
                : `https://www.douyin.com/${isArticle ? 'article' : 'note'}/${aweme.aweme_id}`
            )
            const workInfoImg = await renderWorkImage({
              e: this.e,
              // 不再向 Detail_Data 里覆盖 video.bit_rate 塞入选档结果：
              // 那会篡改原始 aweme 结构（还会给图文/文章作品注入伪造的 video 字段），
              // 清晰度展示信息改由 videoSource 显式传递。
              Detail_Data: buildDouyinWorkDetail(aweme, { user_info: userProfile.data }),
              videoSource: selectedVideo,
              create_time: aweme.create_time,
              shareLink,
              dynamicTypeLabel: isArticle ? '文章作品' : isVideo ? '视频作品' : this.is_slides ? '合辑作品' : '图文作品'
            })
            await this.e.reply(workInfoImg)
          }
        }

        if (Config.douyin.sendContent.includes('comment') && !isTimeLimitedDaily && targetCommentId && !CommentsData) {
          await this.e.reply('已定位评论 ID，未取到目标评论')
        }
        if (Config.douyin.sendContent.includes('comment') && !isTimeLimitedDaily && CommentsData) {
          let list: RichTextEmojiDefinition[] = []
          try {
            const EmojiData = await this.amagi.douyin.web.emojis()
            list = Emoji(EmojiData.data)
          } catch {
            // 移动评论表情资源从数据目录补缺；接口失败不阻断评论图片/原文渲染。
            logger.warn('[抖音表情] 网页表情表未取得，使用已下载资源补全；缺图保留原文')
          }
          const douyinCommentsRes = await douyinComments(CommentsData.result.data, list, CommentsData.options)
          if (!douyinCommentsRes.CommentsData.length) {
            await this.e.reply(targetCommentId ? '已定位评论 ID，未取到目标评论' : '这个作品没有评论 ~')
          } else {
            const suggest: string[] = []
            if (workData.data.aweme_detail?.suggest_words?.suggest_words) {
              for (const item of workData.data.aweme_detail.suggest_words.suggest_words) {
                if (item.words && item.scene === 'comment_top_rec') {
                  for (const v of item.words) {
                    if (v.word) {
                      suggest.push(v.word)
                    }
                  }
                }
              }
            }
            const aweme = workData.data.aweme_detail
            const img = await Render(this.e, 'douyin/comment', {
              Type: isArticle ? '文章' : isVideo ? '视频' : this.is_slides ? '合辑' : '图集',
              CommentsData: douyinCommentsRes.CommentsData,
              CommentLength: douyinCommentsRes.CommentsData.length ?? 0,
              // 评论图二维码同样用抖音签发的短链：视频用选档后的下载直链、
              // 图文/文章用规范网页链接；签发失败回退原链接。
              share_url: await toDouyinShortUrl(
                isVideo && selectedVideo
                  ? buildDouyinPlayUrl(selectedVideo.play_addr)
                  : `https://www.douyin.com/${isArticle ? 'article' : 'note'}/${aweme.aweme_id}`
              ),
              VideoSize: mp4size,
              VideoFPS: FPS,
              ImageLength: imagenum,
              Region: aweme.region ?? '未知',
              suggestWrod: suggest,
              Resolution: selectedVideo ? `${selectedVideo.play_addr.width} x ${selectedVideo.play_addr.height}` : null,
              maxDepth: 6,
              Author: aweme.author.nickname,
              AuthorAvatar: pickChromiumImageUrl(aweme.author.avatar_thumb.url_list) ?? '',
              Statistics: {
                digg_count: aweme.statistics.digg_count,
                comment_count: aweme.statistics.comment_count,
                share_count: aweme.statistics.share_count,
                collect_count: aweme.statistics.collect_count
              },
              CreateTime: aweme.create_time
            })
            if (Config.douyin.commentImageCollection && douyinCommentsRes.image_media.length > 0) {
              await sendDouyinCommentImages(this.e, douyinCommentsRes.image_media, workData.data.aweme_detail.desc ?? '')
            }
            await this.e.reply(img)
          }
        }

        /** 发送视频 */
        if (sendvideofile && isVideo && !isArticle && Config.douyin.sendContent.includes('video')) {
          // 获取弹幕数据（如果开启弹幕烧录）
          let danmakuList: DouyinDanmakuElem[] = []
          if ((this.forceBurnDanmaku || Config.douyin.burnDanmaku) && video) {
            try {
              const duration = video.duration // 视频时长（毫秒）
              logger.debug(`[抖音] 视频时长: ${duration}ms, 开始获取弹幕数据`)
              const danmakuData = await this.amagi.douyin.web.danmaku({
                aweme_id: data.aweme_id,
                duration
              })
              if (danmakuData.data?.danmaku_list) {
                danmakuList = danmakuData.data.danmaku_list
                logger.debug(`[抖音] 获取到 ${danmakuList.length} 条弹幕`)
              }
            } catch (err) {
              logger.warn('[抖音] 获取弹幕失败，将不烧录弹幕', err)
            }
          }

          // 如果需要烧录弹幕，先下载视频再烧录
          if ((this.forceBurnDanmaku || Config.douyin.burnDanmaku) && danmakuList.length > 0) {
            const videoFile = await downloadFile(g_video_url, {
              title: `Douyin_V_tmp_${Date.now()}.mp4`,
              headers: { ...baseHeaders, Referer: 'https://www.douyin.com' }
            })
            if (videoFile.filepath) {
              const resultPath = Common.tempDri.video + `Douyin_Result_${Date.now()}.mp4`
              logger.mark(`[抖音] 开始烧录 ${danmakuList.length} 条弹幕...`)
              let success = false
              try {
                success = await burnDouyinDanmaku(videoFile.filepath, danmakuList, resultPath, {
                  danmakuArea: Config.douyin.danmakuArea,
                  verticalMode: Config.douyin.verticalMode,
                  videoCodec: isByteVC1Video ? 'h264' : Config.douyin.videoCodec,
                  ...(isByteVC1Video ? { audioCodec: 'aac-lc' as const } : {}),
                  danmakuFontSize: Config.douyin.danmakuFontSize,
                  danmakuOpacity: Config.douyin.danmakuOpacity
                })
              } catch (error) {
                if (!isByteVC1Video) throw error
                logger.warn('[抖音] ByteVC1 弹幕烧录异常，将回退到原视频并执行兼容性转码', error)
              }
              if (success) {
                const filePath = Common.tempDri.video + `${Config.app.removeCache ? 'tmp_' + Date.now() : g_title}.mp4`
                fs.renameSync(resultPath, filePath)
                await Common.removeFile(videoFile.filepath, true)
                const stats = fs.statSync(filePath)
                const fileSizeInMB = Number((stats.size / (1024 * 1024)).toFixed(2))
                if (fileSizeInMB > Config.app.groupfilevalue) {
                  await uploadFile(this.e, { filepath: filePath, totalBytes: fileSizeInMB, originTitle: g_title || '' }, '', {
                    useGroupFile: true
                  })
                } else {
                  await uploadFile(this.e, { filepath: filePath, totalBytes: fileSizeInMB, originTitle: g_title || '' }, '')
                }
              } else if (isByteVC1Video) {
                await Common.removeFile(resultPath, true)
                const fileSizeInMB = Number((videoFile.totalBytes / (1024 * 1024)).toFixed(2))
                await uploadFile(this.e, { filepath: videoFile.filepath, totalBytes: fileSizeInMB, originTitle: g_title || '' }, '', {
                  forceH264: true
                })
              } else {
                await Common.removeFile(videoFile.filepath, true)
              }
            }
          } else {
            // 不烧录弹幕，直接下载发送
            await downloadVideo(
              this.e,
              {
                video_url: g_video_url,
                title: {
                  timestampTitle: `tmp_${Date.now()}.mp4`,
                  originTitle: `${g_title}.mp4`
                },
                headers: {
                  ...baseHeaders,
                  Referer: 'https://www.douyin.com'
                }
              },
              {
                message_id: this.e.messageId,
                ...(isByteVC1Video ? { forceH264: true } : {})
              }
            )
          }
        }
        return true
      }

      case 'user_dynamic': {
        this.workType = 'dynamic'
        const rawData = await this.amagi.douyin.web.userWorks({
          sec_uid: data.sec_uid
        })
        const userProfileData = await this.amagi.douyin.web.userProfile({
          sec_uid: data.sec_uid
        })

        const user = userProfileData.data.user

        // 转换视频列表数据
        const videos: DouyinUserVideoListData['videos'] = rawData.data.aweme_list.map(
          (aweme: DouyinUserVideoListResponse['aweme_list'][number], index: number) => {
            const isVideo = aweme.aweme_type === 0 || aweme.media_type === 0

            return {
              aweme_id: aweme.aweme_id,
              is_top: aweme.is_top === 1,
              title: aweme.desc || aweme.item_title || '无标题',
              cover: pickChromiumImageUrl(aweme.video.cover.url_list) ?? '',
              duration: aweme.video?.duration || 0,
              create_time: aweme.create_time,
              statistics: {
                like_count: aweme.statistics.digg_count,
                comment_count: aweme.statistics.comment_count,
                share_count: aweme.statistics.share_count,
                collect_count: aweme.statistics.collect_count
              },
              is_video: isVideo,
              index: index + 1,
              music: aweme.music
                ? {
                    title: aweme.music.title || '',
                    author: aweme.music.author || ''
                  }
                : undefined
            }
          }
        )

        const displayVideos = videos.slice(0, 16)
        const timeoutSeconds = 120

        // 渲染视频列表页面
        const img = await Render(this.e, 'douyin/user_profile', {
          user: {
            head_image:
              user.cover_and_head_image_info.profile_cover_list.length > 0
                ? (pickChromiumImageUrl(user.cover_and_head_image_info.profile_cover_list[0].cover_url?.url_list) ?? null)
                : null,
            nickname: user.nickname ?? '',
            short_id: user.unique_id === '' ? user.short_id : user.unique_id,
            avatar: pickChromiumImageUrl(user.avatar_larger?.url_list, user.avatar_thumb?.url_list) ?? '',
            signature: user.signature,
            follower_count: user.follower_count,
            following_count: user.following_count,
            total_favorited: user.total_favorited,
            verified: !!user.custom_verify || !!user.enterprise_verify_reason,
            ip_location: user.ip_location ?? ''
          },
          videos: displayVideos,
          timeoutSeconds
        })

        await this.e.reply(img)

        logger.debug(`等待用户选择视频，开始计时，${timeoutSeconds}秒后终止等待...`)
        const context = await karin.ctx(this.e, {
          throwOnTimeout: false,
          time: timeoutSeconds
        })
        if (!context) {
          await this.e.reply(`${timeoutSeconds} 秒内没收到作品序号，已取消后续操作`)
          return true
        }
        if (context) {
          const num = parseInt(context.msg.trim())
          if (!isNaN(num) && num >= 1 && num <= displayVideos.length) {
            const emojiFlow = createEmojiReactionFlow(context)
            await emojiFlow.begin()

            try {
              const target = displayVideos[num - 1]
              const targetData: DouyinIdData = {
                type: 'one_work',
                aweme_id: target.aweme_id
              }
              const dy = new DouYin(context, targetData)
              await dy.DouyinHandler(targetData)
              await emojiFlow.succeed()
            } catch (error) {
              await emojiFlow.fail()
              throw error
            }
          }
        }
        return true
      }
      case 'mix_work': {
        // 合集和 B站番剧是同一种「先选集再解析」的形态，统计口径沿用番剧
        this.workType = 'bangumi'
        /** 单次最多拉取的集数，超出部分不展示 */
        const episodeLimit = 200
        const timeoutSeconds = EPISODE_SELECTION_TTL_SECONDS
        const MixData = await this.amagi.douyin.web.mixWorks({ mix_id: data.mix_id, number: episodeLimit })
        const awemeList = MixData.data.aweme_list
        const first = awemeList[0]
        if (!first) {
          throw new Error('获取合集作品列表失败，可能是因为该合集已被删除或设置为私密。')
        }
        const mixInfo = first.mix_info
        const author = first.author
        // 只有短剧带计划总集数 total_episode，普通合集只有 updated_to_episode
        const isPlaylet = typeof mixInfo.statis.total_episode === 'number'
        const totalEpisode = isPlaylet ? mixInfo.statis.total_episode : mixInfo.statis.updated_to_episode
        const episodes = awemeList.map((aweme: DouyinMixAwemeResponse['aweme_list'][number]) => ({
          episode: aweme.mix_info.statis.current_episode,
          aweme_id: aweme.aweme_id,
          // 末尾的话题标签对选集没用
          title: aweme.desc.replace(/#\S+/g, '').trim(),
          duration: aweme.video.duration,
          cover: pickChromiumImageUrl(aweme.video.cover?.url_list) ?? '',
          originCover: pickChromiumImageUrl(aweme.video.origin_cover?.url_list) ?? ''
        }))
        // 最新一集在前，和 B 站番剧一致；翻页时上一页往更新的方向翻
        const displayEpisodes = [...episodes].sort((a, b) => b.episode - a.episode)

        const buttonSelection = isButtonSelectionScene(this.e)
        const selectionMode: 'text' | 'button' = buttonSelection ? 'button' : 'text'

        /** 按海报页码渲染：15 集一页，长合集不会撑爆单张 PNG */
        const renderPoster = (posterPage: number) =>
          Render(this.e, 'douyin/mix', {
            kind: isPlaylet ? 'playlet' : 'collection',
            mix_name: mixInfo.mix_name,
            image_url: pickChromiumImageUrl(mixInfo.cover_url.url_list) ?? '',
            // 短剧每集文案都是同一段剧情简介；普通合集每集文案就是各自的标题，没有合集级简介
            desc: isPlaylet ? (displayEpisodes[0]?.title ?? '') : '',
            total_episode: totalEpisode,
            updated_to_episode: mixInfo.statis.updated_to_episode,
            author: {
              nickname: author.nickname,
              avatar: pickChromiumImageUrl(author.avatar_thumb.url_list) ?? '',
              short_id: author.unique_id === '' ? author.short_id : author.unique_id,
              follower_count: author.follower_count,
              verified: !!author.custom_verify || !!author.enterprise_verify_reason
            },
            statistics: {
              play_count: awemeList.reduce(
                (sum: number, aweme: DouyinMixAwemeResponse['aweme_list'][number]) => sum + aweme.statistics.play_count,
                0
              ),
              digg_count: awemeList.reduce(
                (sum: number, aweme: DouyinMixAwemeResponse['aweme_list'][number]) => sum + aweme.statistics.digg_count,
                0
              ),
              collect_count: awemeList.reduce(
                (sum: number, aweme: DouyinMixAwemeResponse['aweme_list'][number]) => sum + aweme.statistics.collect_count,
                0
              )
            },
            episodes: displayEpisodes,
            timeoutSeconds,
            selectionMode,
            posterPage,
            posterPageSize: EPISODE_SELECTION_PAGE_SIZE
          })

        if (buttonSelection) {
          // 海报和按钮共用 15 集一页的页码，第 1 页是最新一集
          const initialPage = 1
          const poster = await renderPoster(initialPage)
          const session = createEpisodeSelection(getEpisodeSelectionScope(this.e), {
            title: mixInfo.mix_name,
            platform: 'douyin',
            scene: this.e.isFriend ? 'friend' : 'group',
            ownerId: this.e.userId,
            poster,
            posterPage: initialPage,
            renderPoster,
            onTimeout: (expiredSession) => notifyEpisodeSelectionTimeout(this.e, expiredSession.currentMessageId),
            episodes: displayEpisodes.map((item) => ({
              episode: item.episode,
              target: { platform: 'douyin' as const, awemeId: String(item.aweme_id) }
            })),
            forceBurnDanmaku: this.forceBurnDanmaku
          })
          markParseStatSkipped(this.e)
          const sentAt = Date.now()
          const result = await this.e.reply(buildEpisodeSelectionReply(session, initialPage, poster))
          setEpisodeSelectionMessage(session, result.messageId, sentAt)
          return true
        }

        const posterPageCount = Math.ceil(displayEpisodes.length / EPISODE_SELECTION_PAGE_SIZE)
        let posterPage = 1
        /** 上一页海报消息，翻页发送成功后撤回，避免聊天里堆一串过期海报 */
        let posterMessageId = ''
        let posterMessageSentAt = 0
        /** 子上下文消息的表情反馈流程：翻页时留到新海报发出后再算成功 */
        let emojiFlow: EmojiReactionFlow | null = null

        try {
          for (;;) {
            const poster = await renderPoster(posterPage)
            const start = (posterPage - 1) * EPISODE_SELECTION_PAGE_SIZE
            const pageEpisodes = displayEpisodes.slice(start, start + EPISODE_SELECTION_PAGE_SIZE)
            const firstEpisode = pageEpisodes[0]?.episode ?? 0
            const lastEpisode = pageEpisodes[pageEpisodes.length - 1]?.episode ?? 0
            const range = firstEpisode === lastEpisode ? `第 ${firstEpisode} 集` : `第 ${firstEpisode}–${lastEpisode} 集`

            const sentAt = Date.now()
            const result = await this.e.reply([
              ...poster,
              segment.text(
                `《${mixInfo.mix_name}》\n${range}（共 ${totalEpisode} 集，已列出 ${displayEpisodes.length} 集）\n第 ${posterPage}/${posterPageCount} 页\n` +
                  `发送 第?集 选集${posterPageCount > 1 ? '，发送 上一页 / 下一页 / 第?页 翻页' : ''}（${timeoutSeconds} 秒内有效）`
              )
            ])

            // 上一轮翻页的新海报已经发出，那条消息才算处理完成
            if (emojiFlow) {
              await emojiFlow.succeed()
              // 这一轮子上下文处理完了，父消息（原链接）的 ⏳ 也收尾
              void settleEmojiReaction(this.e)
              emojiFlow = null
            }

            const previousMessageId = posterMessageId
            const previousMessageSentAt = posterMessageSentAt
            posterMessageId = result.messageId
            posterMessageSentAt = result.messageId ? sentAt : 0
            if (previousMessageId && canRecallEpisodeMessage(previousMessageId, previousMessageSentAt)) {
              try {
                await this.e.bot.recallMsg(this.e.contact, previousMessageId)
              } catch (error) {
                logger.debug('[选集] 撤回上一页失败:', error)
              }
            }

            // karin.ctx 按联系人 + 用户 ID 绑定监听，只有发起人的回复会唤醒
            const context = await karin.ctx(this.e, { throwOnTimeout: false, time: timeoutSeconds })
            if (!context) {
              await notifyEpisodeSelectionTimeout(this.e, posterMessageId)
              return true
            }

            // 用户发了新链接/新命令：结束本轮选集，交给对应处理器，避免两个等待上下文抢同一条消息
            const replyText = context.msg.trim()
            if (/^[#/]/.test(replyText) || /(https?:\/\/|b23\.tv|bilibili\.com|douyin\.com|iesdouyin\.com)/i.test(replyText)) {
              return true
            }

            // 子上下文消息不经过错误处理器，单独接一套表情反馈：👀 → ⏳ → ✅/❌
            emojiFlow = createEmojiReactionFlow(context)
            await emojiFlow.begin()

            const pageAction = parseEpisodePosterPageAction(context.msg)
            if (pageAction) {
              const nextPage = pageAction.type === 'prev' ? posterPage - 1 : pageAction.type === 'next' ? posterPage + 1 : pageAction.page
              if (nextPage < 1 || nextPage > posterPageCount) {
                await this.e.reply(`页码超出范围，请发送 1-${posterPageCount} 之间的页码`)
                await emojiFlow.fail()
                void settleEmojiReaction(this.e)
                emojiFlow = null
                continue
              }
              // 新海报在下一轮发出后再把这条消息算成功
              posterPage = nextPage
              continue
            }

            const episode = parseEpisodeNumber(context.msg)
            // 按集号找，不按下标：接口会漏掉个别集，下标和集号对不上
            const target = episode === null ? undefined : displayEpisodes.find((item) => item.episode === episode)
            if (!target) {
              await this.e.reply(
                episode === null
                  ? '匹配内容失败，请发送 第?集 选择集数，或发送 上一页 / 下一页 / 第?页 翻页'
                  : `第${episode}集不在可解析的剧集里，请重新选择`
              )
              await emojiFlow.fail()
              void settleEmojiReaction(this.e)
              emojiFlow = null
              continue
            }
            // 普通合集每集是独立作品，回复选中的视频标题；短剧每集文案都是同一段简介，用合集名更合适
            const episodeTitle = (isPlaylet ? mixInfo.mix_name : target.title || mixInfo.mix_name).replace(/\s+/g, ' ').trim()
            await this.e.reply(`收到请求，第${episode}集\n${episodeTitle}\n正在解析中`)

            const targetData: DouyinIdData = { type: 'one_work', aweme_id: target.aweme_id }
            await new DouYin(context, targetData, { forceBurnDanmaku: this.forceBurnDanmaku }).DouyinHandler(targetData)
            await emojiFlow.succeed()
            // 这一轮子上下文处理完了，父消息（原链接）的 ⏳ 也收尾
            void settleEmojiReaction(this.e)
            emojiFlow = null
            return true
          }
        } catch (error) {
          // 子上下文消息不经过错误处理器，异常路径也要给它一个结果表情
          if (emojiFlow) await emojiFlow.fail()
          throw error
        }
      }
      case 'music_work': {
        this.workType = 'music'
        const musicResult = await fetchDouyinMusic(this.amagi.douyin.web, data.music_id)
        // 同ID详情原件保留统计/作者，成功缺音频地址时仅从一页作品列表取地址。
        const musicInfo = musicResult.musicInfo
        if (!musicInfo) {
          await this.e.reply('解析错误！未获取到音乐信息，无法下载', { reply: true })
          return true
        }
        // PGC 音乐可能没有对应用户账号，主页数据只作为海报的可选补充。
        const sec_uid = musicInfo.sec_uid?.trim()
        const UserData = sec_uid ? await this.amagi.douyin.web.userProfile({ sec_uid }) : undefined
        const user = UserData?.data.user
        // if (UserData.data.status_code === 2) {
        //   const new_UserData.data = await getDouyinData('搜索数据', Config.cookies.douyin, { query: data.music_info.author })
        //   if (new_UserData.data.data[0].type === 4 && new_UserData.data.data[0].card_unique_name === 'user') {
        //     UserData.data = { user: new_UserData.data.data[0].user_list[0].user_info }
        //   }
        //   const search_data = new_UserData.data
        // }
        const audioUrl = musicResult.audioUrl
        const musicAuthor =
          [musicInfo.original_musician_display_name, musicInfo.owner_nickname, musicInfo.author]
            .map((author) => author?.trim())
            .find(Boolean) ?? ''
        const composerMessage = musicAuthor ? [`作曲: ${musicAuthor}\n`] : []
        const avatarUrl = pickChromiumImageUrl(
          !musicInfo.is_pgc ? musicInfo.avatar_large?.url_list : undefined,
          !musicInfo.is_pgc ? musicInfo.avatar_medium?.url_list : undefined,
          !musicInfo.is_pgc ? musicInfo.avatar_thumb?.url_list : undefined,
          user?.avatar_larger?.url_list,
          user?.avatar_thumb?.url_list
        )
        const hasAuthorProfile = Boolean(user || (!musicInfo.is_pgc && avatarUrl))
        img = await Render(this.e, 'douyin/musicinfo', {
          image_url:
            pickChromiumImageUrl(
              musicInfo.cover_hd?.url_list,
              musicInfo.cover_large?.url_list,
              musicInfo.cover_medium?.url_list,
              musicInfo.cover_thumb?.url_list
            ) ?? '',
          desc: musicInfo.title,
          music_id: musicResult.musicId,
          create_time: Time(0),
          user_count: Number.isFinite(musicInfo.user_count) ? Count(musicInfo.user_count) : '',
          material_use_count: Number.isFinite(musicInfo.material_use_count) ? Count(musicInfo.material_use_count) : '',
          duration: musicInfo.duration,
          is_pgc: musicInfo.is_pgc,
          cover_color_hsv: musicInfo.cover_color_hsv,
          has_author_profile: hasAuthorProfile,
          avater_url: avatarUrl ?? '',
          fans: user ? (user.mplatform_followers_count ?? user.follower_count) : undefined,
          following_count: user?.following_count,
          total_favorited: user?.total_favorited,
          user_shortid: user ? (user.unique_id === '' ? user.short_id : user.unique_id) : '',
          share_url: audioUrl ?? `https://www.douyin.com/music/${musicResult.musicId}`,
          username: musicAuthor
        })
        await this.e.reply([
          ...img,
          audioUrl ? `\n正在上传 ${musicInfo.title}\n` : `\n${musicInfo.title}\n`,
          ...composerMessage,
          `music_id: ${musicResult.musicId}`
        ])
        if (!audioUrl) {
          await this.e.reply('该原声抖音未提供可下载的音频，已发送原声信息', { reply: true })
          return true
        }
        const musicFile = await downloadFile(audioUrl, {
          title: `Douyin_Music_${Date.now()}.mp3`,
          headers: this.headers
        })
        if (musicFile.filepath) {
          const musicBase64 = `base64://${fs.readFileSync(musicFile.filepath).toString('base64')}`
          await this.e.reply(segment.record(musicBase64, false))
          await Common.removeFile(musicFile.filepath, true)
        }
        return true
      }
      case 'live_room_detail': {
        this.workType = 'live'
        const UserInfoData = await this.amagi.douyin.web.userProfile({
          sec_uid: data.sec_uid
        })
        if (UserInfoData.data.user.live_status === 1) {
          // 直播中
          if (!UserInfoData.data.user?.live_status || UserInfoData.data.user.live_status !== 1) {
            logger.error((UserInfoData?.data?.user?.nickname ?? '用户') + '当前未在直播')
          }
          // 生成类型里 `room_data` 是可选的：拿不到直播间数据就没法继续，原来只打日志会一路
          // 走到 JSON.parse(undefined) 抛 TypeError
          const roomDataRaw = UserInfoData.data.user.room_data
          if (!roomDataRaw) {
            logger.error('未获取到直播间信息！')
            return true
          }

          const room_data = JSON.parse(roomDataRaw)
          // room_id 在 amagi 里是 internalParam（不在公开参数类型里）：用变量承载，
          // 保住原来的 `room_id_str` 查询参数，也不与公开契约的类型检查打架
          const liveParams = { room_id: UserInfoData.data.user.room_id_str, web_rid: room_data.owner.web_rid }
          const live_data = await this.amagi.douyin.web.liveRoom(liveParams)
          const liveItem = live_data.data.data.data[0]
          const user = UserInfoData.data.user
          const streamExtra = liveItem.stream_url?.extra
          const resolution = streamExtra ? `${streamExtra.width}x${streamExtra.height}` : liveItem.stream_url?.default_resolution || ''

          const img = await Render(this.e, 'douyin/live', {
            image_url: pickChromiumImageUrl(liveItem.cover?.url_list) ?? '',
            text: liveItem.title,
            partition_title: live_data.data.data.partition_road_map?.partition?.title || '未知分区',
            room_id: room_data.owner.web_rid,
            online_viewers: Count(Number(liveItem.room_view_stats?.display_value)),
            total_viewers: liveItem.stats?.total_user_str || '刚开播无法获取',
            username: user.nickname,
            avater_url: pickChromiumImageUrl(user.avatar_larger.url_list, user.avatar_thumb?.url_list) ?? '',
            fans: Count(user.follower_count),
            share_url: 'https://live.douyin.com/' + room_data.owner.web_rid,
            dynamicTYPE: '直播间信息',
            like_count: Count(Number(liveItem.like_count || 0)),
            user_count_str: liveItem.user_count_str || '',
            resolution,
            signature: user.signature || '',
            city: user.city || '',
            aweme_count: Count(Number(user.aweme_count || 0)),
            following_count: Count(Number(user.following_count || 0)),
            total_favorited: Count(Number(user.total_favorited || 0)),
            has_commerce_goods: liveItem.has_commerce_goods || false
          })
          await this.e.reply(img)
        } else {
          this.e.reply(`「${UserInfoData.data.user.nickname}」\n未开播，正在休息中~`)
        }
        return true
      }
      default:
        break
    }
  }
}

/**
 * 传递整数，返回x小时后的时间
 * @param {number} delay
 * @returns
 */
export const Time = (delay: number): string => {
  const currentDate = new Date()
  currentDate.setHours(currentDate.getHours() + delay)

  const year = currentDate.getFullYear().toString()
  const month = (currentDate.getMonth() + 1).toString()
  const day = String(currentDate.getDate()).padStart(2, '0')
  const hours = String(currentDate.getHours()).padStart(2, '0')
  const minutes = String(currentDate.getMinutes()).padStart(2, '0')
  const seconds = String(currentDate.getSeconds()).padStart(2, '0')

  return `${year}/${month}/${day} ${hours}:${minutes}:${seconds}`
}

/** 表情列表 → 富文本渲染器的表情定义（`name` 是 `[表情名]`，`url` 已在模板侧过协议白名单） */
export const Emoji = (data: DouyinEmojiListResponse): RichTextEmojiDefinition[] => {
  const list: RichTextEmojiDefinition[] = []

  for (const i of data.emoji_list) {
    list.push({
      name: i.display_name,
      url: pickChromiumImageUrl(i.emoji_url.url_list) ?? ''
    })
  }

  return list
}

/**
 * 格式化视频统计信息为三行，每行两个数据项，并保持对齐
 */
const formatVideoStats = (
  digg_count: number,
  share_count: number,
  collect_count: number,
  comment_count: number,
  recommend_count: number
): string => {
  // 计算每个数据项的文本
  const diggText = `❤ 点赞: ${Count(digg_count)}`
  const shareText = `🔄 转发: ${Count(share_count)}`
  const collectText = `⭐ 收藏: ${Count(collect_count)}`
  const commentText = `💬 评论: ${Count(comment_count)}`
  const recommendText = `👍 推荐: ${Count(recommend_count)}`

  // 找出第一列中最长的项的长度
  const firstColItems = [diggText, shareText]
  const maxFirstColLength = Math.max(...firstColItems.map((item) => getStringDisplayWidth(item)))

  // 构建三行文本，确保第二列对齐
  const line1 = alignTwoColumns(diggText, shareText, maxFirstColLength)
  const line2 = alignTwoColumns(collectText, commentText, maxFirstColLength)
  const line3 = alignTwoColumns(recommendText, '', maxFirstColLength)

  return `${line1}\n${line2}\n${line3}`
}

/**
 * 对齐两列文本
 */
const alignTwoColumns = (col1: string, col2: string, targetLength: number): string => {
  // 计算需要添加的空格数量
  const col1Width = getStringDisplayWidth(col1)
  const spacesNeeded = targetLength - col1Width + 5 // 5是两列之间的固定间距

  // 添加空格使两列对齐
  return col1 + ' '.repeat(spacesNeeded) + col2
}

/**
 * 获取字符串在显示时的实际宽度
 * 考虑到不同字符的显示宽度不同（如中文、emoji等）
 */
const getStringDisplayWidth = (str: string): number => {
  let width = 0
  for (let i = 0; i < str.length; i++) {
    const code = str.codePointAt(i)
    if (!code) continue

    // 处理emoji和特殊Unicode字符
    if (code > 0xffff) {
      width += 2 // emoji通常占用2个字符宽度
      i++ // 跳过代理对的后半部分
    } else if (
      // 处理中文字符和其他全角字符
      (code >= 0x3000 && code <= 0x9fff) || // 中文字符范围
      (code >= 0xff00 && code <= 0xffef) || // 全角ASCII、全角标点
      code === 0x2026 || // 省略号
      code === 0x2014 || // 破折号
      (code >= 0x2e80 && code <= 0x2eff) || // CJK部首补充
      (code >= 0x3000 && code <= 0x303f) || // CJK符号和标点
      (code >= 0x31c0 && code <= 0x31ef) || // CJK笔画
      (code >= 0x3200 && code <= 0x32ff) || // 封闭式CJK字母和月份
      (code >= 0x3300 && code <= 0x33ff) || // CJK兼容
      (code >= 0xac00 && code <= 0xd7af) || // 朝鲜文音节
      (code >= 0xf900 && code <= 0xfaff) || // CJK兼容表意文字
      (code >= 0xfe30 && code <= 0xfe4f) // CJK兼容形式
    ) {
      width += 2
    } else if (code === 0x200d || (code >= 0xfe00 && code <= 0xfe0f) || (code >= 0x1f3fb && code <= 0x1f3ff)) {
      // emoji修饰符和连接符
      width += 0 // 这些字符不增加宽度，它们是修饰符
    } else {
      // 普通ASCII字符
      width += 1
    }
  }
  return width
}
