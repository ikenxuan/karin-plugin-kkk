import type { KuaishouVideoWorkResponse } from '@ikenxuan/amagi'
import { format } from 'date-fns'
import { common, type Message, segment } from 'node-karin'

import type { ParseWorkType } from '@/module/db/statistics'
import { Base, downloadVideo } from '@/module/utils/common/Base'
import { Config } from '@/module/utils/config/Config'
import { processImageUrls } from '@/module/utils/media/ImageHelper'
import { extractTotalBytesFromHeaders, Networks } from '@/module/utils/Network'
import { Render } from '@/module/utils/Render'
import { logger } from '@/module/utils/runtime/logger'
import type { ExtendedKuaishouOptionsType, KuaishouDataTypes } from '@/types'

import { kuaishouComments } from './comments'
import { isKuaishouImageUrl, pickKuaishouImages } from './gallery'
import type { KuaishouDataResult, KuaishouOneWorkPayload } from './getdata'

/**
 * 从作品详情里挑一条视频直链。
 *
 * PC GraphQL 那条有现成的 `photo.photoUrl`，H5 `photo/info` **没有这个字段**，
 * 只能按 amagi 类型里写明的分发规则自己挑：优先 `manifest.adaptationSet` 的档位
 * （`defaultSelect` 是平台自己标的默认清晰度），没有 `manifest` 再回落到单档的
 * `mainMvUrls`。
 *
 * 图集 / 单图作品先从 `atlas` / `photo.coverUrls` 取原图，这里只处理视频。
 * 取不到时返回空串，交给调用方走原有的「不支持解析」分支，而不是拿空串去发请求。
 * @param work - `kuaishouApi.work` 的响应体
 * @returns 视频直链；取不到时为空串
 */
const pickVideoUrl = (work: KuaishouVideoWorkResponse): string => {
  const representations = work.photo?.manifest?.adaptationSet?.flatMap((set) => set.representation ?? []) ?? []
  const preferred = representations.find((item) => item.defaultSelect) ?? representations[0]
  return preferred?.url ?? work.photo?.mainMvUrls?.[0]?.url ?? ''
}

export class Kuaishou extends Base {
  e: Message
  type: KuaishouDataTypes[keyof KuaishouDataTypes]
  /**
   * 本次解析的内容形态，供统计埋点读取。
   * 图集和单图都记为 gallery，解析失败时保持 undefined。
   */
  workType?: ParseWorkType
  constructor(e: Message, iddata: ExtendedKuaishouOptionsType) {
    super(e)
    this.e = e
    this.type = iddata?.type
  }

  async KuaishouHandler(data: KuaishouDataResult) {
    // 入参是 fetchKuaishouData 的联合返回，作品解析先收窄到 one_work 那一支：
    // H5 换形状后所有取值都得靠 tsc 检查，不能再裸读 any
    const payload = data as KuaishouOneWorkPayload
    const work = payload.VideoData

    // H5 这条响应没有 `data.visionVideoDetail.status`（那是 PC GraphQL 的字段），
    // 顶层 `result` 才是接口状态位（1 = 成功）。图片作品没有可用原图时，
    // 仍给出原来的失败提示，不下载平台合成的视频版。
    const images = work.result === 1 ? pickKuaishouImages(work) : undefined
    const video_url = work.result === 1 && !images ? pickVideoUrl(work) : ''
    if (!images?.length && !video_url) {
      await this.e.reply('不支持解析的视频')
      return true
    }
    this.workType = images ? 'gallery' : 'video'
    if (Config.app.parseTip) {
      this.e.reply('检测到快手链接，开始解析')
    }
    if (images) {
      const { photo } = work
      try {
        const { timestamp, photoId } = photo
        const poster = await Render(this.e, 'kuaishou/image-work', {
          images,
          userName: photo.userName,
          headUrl: isKuaishouImageUrl(photo.headUrl) ? photo.headUrl : photo.headUrls?.find(({ url }) => isKuaishouImageUrl(url))?.url,
          kwaiId: photo.kwaiId,
          caption: photo.caption,
          createTime:
            Number.isSafeInteger(timestamp) && timestamp > 0
              ? format(timestamp < 1e11 ? timestamp * 1000 : timestamp, 'yyyy-MM-dd HH:mm')
              : undefined,
          shareUrl: photoId ? `https://www.kuaishou.com/short-video/${encodeURIComponent(photoId)}` : undefined,
          viewCount: photo.viewCount,
          likeCount: photo.likeCount,
          commentCount: photo.commentCount,
          shareCount: photo.shareCount
        })
        if (poster.length) await this.e.reply(poster)
      } catch {
        logger.warn('[快手] 图文海报发送失败，继续发送原图')
      }
      const paths = await processImageUrls(images, photo.caption)
      const messages = paths.map((path) => segment.image(path))
      if (messages.length === 1) {
        await this.e.reply(messages[0])
      } else {
        const { sender, bot, contact } = this.e
        const forward = common.makeForward(
          messages,
          Config.app.fakeForward ? sender.userId : bot.account.selfId,
          Config.app.fakeForward ? sender.nick : bot.account.name
        )
        await bot.sendForwardMsg(contact, forward, {
          source: '图片合集',
          summary: `查看${messages.length}张图片`,
          prompt: '快手图集解析结果',
          news: [{ text: '点击查看解析结果' }]
        })
      }
      return true
    }
    // 表情接口没换，还是 graphql 那条，`data.visionBaseEmoticons` 两层照旧
    const transformedData = Object.entries(payload.EmojiData.data.visionBaseEmoticons.iconUrls).map(([name, path]) => {
      return { name, url: `https:${path}` }
    })
    const CommentsData = await kuaishouComments(payload.CommentsData, transformedData)
    const fileHeaders = await new Networks({ url: video_url, headers: this.headers }).getHeaders()
    const fileSizeContent = extractTotalBytesFromHeaders(fileHeaders)
    const fileSizeInMB = (fileSizeContent / (1024 * 1024)).toFixed(2)
    const img = await Render(this.e, 'kuaishou/comment', {
      Type: '视频',
      // 这两个计数在 GraphQL 那条是字符串，H5 直接给数字，正好对上模板声明的 number
      viewCount: work.photo.viewCount,
      CommentsData,
      CommentLength: CommentsData?.length ?? 0,
      share_url: video_url,
      VideoSize: fileSizeInMB,
      likeCount: work.photo.likeCount,
      AuthorAvatar: work.photo.headUrl
    })
    await this.e.reply(img)
    await downloadVideo(this.e, {
      video_url,
      title: {
        timestampTitle: `tmp_${Date.now()}.mp4`,
        originTitle: `${work.photo.caption}.mp4`
      }
    })
    return true
  }
}
