import karin, { hooks, type Message } from 'node-karin'

import { Common, downloadVideo } from '@/module'
import { getStatisticsDB, type ParsePlatform, type ParseWorkType } from '@/module/db'
import {
  buildEpisodeSelectionReply,
  buildEpisodeTargetUrl,
  canRecallEpisodeSelectionMessage,
  consumeParseStatSkip,
  endEpisodeSelection,
  getEpisodePage,
  getEpisodeSelection,
  getEpisodeSelectionPoster,
  getEpisodeSelectionScope,
  isButtonSelectionScene,
  isEpisodeSelectionOwner,
  markBilibiliEpisodeAutoSelect,
  parseEpisodeSelectionAction,
  resolveEpisodeTarget,
  setEpisodeSelectionMessage,
  touchEpisodeSelection
} from '@/module/utils/common/EpisodeSelection'
import { Config } from '@/module/utils/config/Config'
import { wrapWithErrorHandler } from '@/module/utils/ErrorHandler'
import { logger } from '@/module/utils/runtime/logger'
import { Bilibili, getBilibiliID } from '@/platform/bilibili'
import { DouYin, getDouyinID } from '@/platform/douyin'
import {
  extractDouyinShareCommand,
  getDouyinShareCommandPatterns,
  getDouyinShareCommandAid,
  shouldPreserveDouyinShareFragment,
  resolveDouyinShareCommandResult
} from '@/platform/douyin/share/shareCommand'
import { fetchKuaishouData, getKuaishouID, Kuaishou } from '@/platform/kuaishou'
import { getXiaohongshuID, Xiaohongshu } from '@/platform/xiaohongshu'

const reg = {
  douyin: /(https?:\/\/)?(www|v|jx|m|jingxuan)\.(douyin|iesdouyin)\.com/i,
  bilibili: /(bilibili\.com|b23\.tv|t\.bilibili\.com|bili2233\.cn|\bBV[1-9a-zA-Z]{10}\b|\bav\d+\b)/i,
  kuaishou: /(快手.*快手|v\.kuaishou\.com|kuaishou\.com)/,
  xiaohongshu: /(xiaohongshu\.com|rednote\.com|xhslink\.(?:com|cn))/
}

// 管理类命令本身内嵌平台链接（如 #kkk推送全局忽略{url}），需放行给对应命令处理，
// 否则会被「默认解析」(videoTool 开启时优先级为 -Infinity) 的解析器抢先消费
const passthroughCommandReg = /^#kkk推送全局忽略/

// 口令 hook 只补充消息文本，解析仍走 Karin 的命令分发、权限检查和现有错误处理。
const douyinCommandResults = new WeakMap<Message, { url: string; awemeId: string; targetCommentId?: string; startedAt: number }>()

/**
 * 从消息中提取并校验抖音 CDN 播放直链。
 *
 * 旧实现用非锚定正则 test 整条消息、再把整条消息当 URL 交给下载器：只要消息里混入
 * `https://aweme.snssdk.com/aweme/v1/play` 子串（例如放在片段里），就能让 bot 从任意
 * URL 拉取内容。这里改为逐个解析候选 URL，严格校验主机与路径后再放行。
 * @param msg 消息文本
 * @returns 校验通过的规范 URL；不匹配返回 null
 */
const parseDouyinPlayUrl = (msg: string): string | null => {
  for (const urlMatch of msg.matchAll(/https?:\/\/[^\s]+/gi)) {
    try {
      const parsed = new URL(urlMatch[0])
      if (parsed.hostname === 'aweme.snssdk.com' && parsed.pathname.toLowerCase().startsWith('/aweme/v1/play')) {
        return parsed.href
      }
    } catch {
      // 无法解析的候选 URL 直接跳过
    }
  }
  return null
}

/**
 * 记录一次解析统计。
 *
 * 只统计群聊（私聊没有 groupId），且统计写失败不能影响解析结果投递，所以整体兜住只记日志。
 *
 * **`durationMs` 的口径**：从「链接解析开始」到「handler 返回」的整段墙钟时间，
 * 也就是用户感知的「发链接到收到回复」。它包含接口请求、下载、渲染、发送 —— 不是单纯的接口延迟。
 * 另外它只统计**成功**的解析：handler 抛错时走不到这里（失败率是另一个维度，本次没做）。
 * @param e 消息事件
 * @param platform 平台
 * @param stats 本次解析采到的统计维度；取不到的留空，对应维度不计数，总量照常累计
 */
const recordParseStat = async (
  e: Message,
  platform: ParsePlatform,
  stats: { workType?: ParseWorkType; durationMs?: number } = {}
): Promise<void> => {
  const groupId = e.isGroup ? e.contact?.peer || '' : ''
  const userId = e.userId || ''
  if (!groupId || !userId) return

  try {
    const statisticsDB = await getStatisticsDB()
    await statisticsDB.recordParse(groupId, userId, platform, stats)
  } catch (error) {
    logger.debug(`[统计] 记录${platform}解析统计失败:`, error)
  }
}

// 包装抖音处理函数
const handleDouyin = wrapWithErrorHandler(
  async (e, next) => {
    if (e.msg.startsWith('#测试') || passthroughCommandReg.test(e.msg)) {
      return next()
    }

    // 判断是否为弹幕解析（通过 #弹幕解析 命令触发）
    const forceBurnDanmaku = /^#?弹幕解析/.test(e.msg)
    // 只有明确命令从起点选择历史WebCK合同；标题文字或全局dailyWork不抢普通作品来源。
    const useStoryContract = /^#?日常解析(?:\s|(?=https?:\/\/))/.test(e.msg)

    const urlMatch = e.msg.match(/(https?:\/\/[^\s]*\.(douyin|iesdouyin)\.com[^\s]*)/gi)
    if (!urlMatch) {
      logger.warn(`未能在消息中找到有效的抖音链接: ${e.msg}`)
      return next()
    }
    const url = String(urlMatch[0])
    const commandResult = douyinCommandResults.get(e)
    douyinCommandResults.delete(e)
    const resolvedCommand = commandResult?.url === url ? commandResult : undefined
    if (useStoryContract && !Config.amagi.cookies?.douyin?.trim()) {
      await e.reply('限时日常直调需要配置有效的网页 Cookie；本次未发起请求')
      return false
    }
    const startedAt = resolvedCommand?.startedAt ?? Date.now()
    const iddata = resolvedCommand ? { type: 'one_work' as const, aweme_id: resolvedCommand.awemeId } : await getDouyinID(e, url)
    if (useStoryContract && (iddata?.type !== 'one_work' || typeof iddata.aweme_id !== 'string' || !/^\d+$/.test(iddata.aweme_id))) {
      await e.reply('限时日常直调仅支持单个作品链接')
      return false
    }
    const douyin = new DouYin(e, iddata, {
      forceBurnDanmaku,
      ...(useStoryContract ? { workDetailProfile: 'story38' as const } : {}),
      ...(resolvedCommand?.targetCommentId ? { targetCommentId: resolvedCommand.targetCommentId } : {})
    })
    await douyin.DouyinHandler(iddata)

    // 记录解析统计
    if (!consumeParseStatSkip(e)) {
      await recordParseStat(e, 'douyin', { workType: douyin.workType, durationMs: Date.now() - startedAt })
    }

    return
  },
  {
    businessName: '抖音视频解析'
  }
)

// 包装B站处理函数
const handleBilibili = wrapWithErrorHandler(
  async (e, next) => {
    // 管理类命令内嵌B站链接（如 #kkk推送全局忽略{url}），放行给对应命令，避免被自动解析抢占
    if (passthroughCommandReg.test(e.msg)) {
      return next()
    }

    e.msg = e.msg.replace(/\\/g, '') // 移除消息中的反斜杠

    // 判断是否为弹幕解析（通过 #弹幕解析 命令触发）
    const forceBurnDanmaku = /^#?弹幕解析/.test(e.msg)

    const urlRegex = /(https?:\/\/(?:(?:www\.|m\.|t\.)?bilibili\.com|b23\.tv|bili2233\.cn)\/[a-zA-Z0-9_\-.~:/?#[\]@!$&'()*+,;=]+)/
    const bvRegex = /^BV[1-9a-zA-Z]{10}$/
    const avRegex = /^av\d+$/i
    let url: string | null = null
    const urlMatch = e.msg.match(urlRegex)

    if (urlMatch) {
      url = urlMatch[0]
    } else if (bvRegex.test(e.msg)) {
      url = `https://www.bilibili.com/video/${e.msg}`
    } else if (avRegex.test(e.msg)) {
      url = `https://www.bilibili.com/video/${e.msg}`
    }
    if (!url) {
      logger.warn(`未能在消息中找到有效的B站分享链接、BV号或AV号: ${e.msg}`)
      return next()
    }
    const startedAt = Date.now()
    const iddata = await getBilibiliID(url)
    const bilibili = new Bilibili(e, iddata, { forceBurnDanmaku })
    await bilibili.BilibiliHandler(iddata)

    // 记录解析统计
    if (!consumeParseStatSkip(e)) {
      await recordParseStat(e, 'bilibili', { workType: bilibili.workType, durationMs: Date.now() - startedAt })
    }

    return
  },
  {
    businessName: 'B站视频解析'
  }
)

// 包装快手处理函数
const handleKuaishou = wrapWithErrorHandler(
  async (e) => {
    const kuaishouUrl = e.msg.replaceAll('\\', '').match(/(https:\/\/v\.kuaishou\.com\/\w+|https:\/\/www\.kuaishou\.com\/f\/[a-zA-Z0-9]+)/g)
    const startedAt = Date.now()
    const iddata = await getKuaishouID(String(kuaishouUrl))
    const WorkData = await fetchKuaishouData(iddata.type, iddata)
    const kuaishou = new Kuaishou(e, iddata)
    await kuaishou.KuaishouHandler(WorkData)

    // 记录解析统计
    await recordParseStat(e, 'kuaishou', { workType: kuaishou.workType, durationMs: Date.now() - startedAt })
  },
  {
    businessName: '快手视频解析'
  }
)

// 包装小红书处理函数
const handleXiaohongshu = wrapWithErrorHandler(
  async (e, next) => {
    const cleaned = e.msg.replaceAll('\\', '')
    const m = cleaned.match(/https?:\/\/[^\s"'<>]+/)
    const url = m?.[0]
    if (!url) {
      logger.warn(`未能在消息中找到有效链接: ${e.msg}`)
      return next()
    }
    const startedAt = Date.now()
    const iddata = await getXiaohongshuID(url)
    const xiaohongshu = new Xiaohongshu(e, iddata)
    await xiaohongshu.XiaohongshuHandler(iddata)

    // 记录解析统计
    await recordParseStat(e, 'xiaohongshu', { workType: xiaohongshu.workType, durationMs: Date.now() - startedAt })

    return
  },
  {
    businessName: '小红书视频解析'
  }
)

// 包装引用解析函数（支持 #解析 和 #弹幕解析）
const handlePrefix = wrapWithErrorHandler(
  async (e, next) => {
    const originalMsg = e.msg
    const replyMsg = await Common.getReplyMessage(e)

    // 优先使用引用消息内容；无引用时回退到命令本身去掉前缀后的内容
    e.msg = replyMsg || originalMsg.replace(/^#?(解析|kkk解析|弹幕解析)\s*/, '')

    // 保留原始命令前缀，用于判断是否为弹幕解析
    if (/^#?弹幕解析/.test(originalMsg)) {
      e.msg = '#弹幕解析 ' + e.msg
    }

    // 检查是否是抖音 CDN 下载链接（推送配置中渲染的二维码）
    const cdnPlayUrl = parseDouyinPlayUrl(e.msg)
    if (cdnPlayUrl) {
      // 这是一个 CDN 下载链接，需要直接下载而不是解析
      logger.debug('检测到抖音 CDN 下载链接，直接下载视频')
      const videoIdMatch = cdnPlayUrl.match(/video_id=([^&]+)/)
      const videoId = videoIdMatch ? videoIdMatch[1] : Date.now().toString()

      await downloadVideo(e, {
        video_url: cdnPlayUrl,
        title: {
          timestampTitle: `tmp_${Date.now()}.mp4`,
          originTitle: `抖音视频_${videoId}.mp4`
        }
      })
      return true
    } else if (reg.douyin.test(e.msg)) {
      // 正常的抖音分享链接
      return await handleDouyin(e, next)
    } else if (reg.bilibili.test(e.msg)) {
      return await handleBilibili(e, next)
    } else if (reg.kuaishou.test(e.msg)) {
      return await handleKuaishou(e, next)
    } else if (reg.xiaohongshu.test(e.msg)) {
      return await handleXiaohongshu(e, next)
    }
  },
  {
    businessName: '引用解析'
  }
)

// 注册命令
const douyin = karin.command(reg.douyin, handleDouyin, {
  name: 'kkk-视频功能-抖音',
  priority: Config.app.videoTool ? -Infinity : 800
})

const bilibili = karin.command(reg.bilibili, handleBilibili, {
  name: 'kkk-视频功能-B站',
  priority: Config.app.videoTool ? -Infinity : 800
})

const kuaishou = karin.command(reg.kuaishou, handleKuaishou, {
  name: 'kkk-视频功能-快手',
  priority: Config.app.videoTool ? -Infinity : 800
})

const xiaohongshu = karin.command(reg.xiaohongshu, handleXiaohongshu, {
  name: 'kkk-视频功能-小红书',
  priority: Config.app.videoTool ? -Infinity : 800
})

export const prefix = karin.command(/^#?(解析|kkk解析|弹幕解析)/, handlePrefix, {
  name: 'kkk-视频功能-引用解析'
})

const handleEpisodeSelection = wrapWithErrorHandler(
  async (e, next) => {
    if (!isButtonSelectionScene(e)) return next()

    const match = /^#选集\s+([A-Za-z0-9_-]+)(?:\s+(.+?))?\s*$/.exec(e.msg)
    if (!match) return next()

    const [, token, actionText] = match
    const session = getEpisodeSelection(token, getEpisodeSelectionScope(e))
    if (!session) {
      await e.reply('本次选集已结束，请重新发送原链接', { at: true })
      return true
    }

    // 只有发起人能操作：QQBot 按钮已用原生权限挡住，这里再挡一次手输的 #选集 命令
    if (!isEpisodeSelectionOwner(session, e.userId)) {
      await e.reply('这次选集只对发起人生效，请自己发送原链接', { at: true })
      return true
    }

    if (!actionText) {
      await e.reply('请点击下方按钮，或点击「跳转到第x页」输入页码')
      return true
    }

    const action = parseEpisodeSelectionAction(actionText)
    if (!action) {
      await e.reply('集数或页码格式不正确，请重新选择')
      return true
    }

    if (action.type === 'page') {
      if (!getEpisodePage(session, action.page)) {
        await e.reply('页码超出范围，请重新选择')
        return true
      }
      const poster = await getEpisodeSelectionPoster(session, action.page)
      const previousMessageId = session.currentMessageId
      const sentAt = Date.now()
      const result = await e.reply(buildEpisodeSelectionReply(session, action.page, poster))
      const shouldRecall = canRecallEpisodeSelectionMessage(session)
      setEpisodeSelectionMessage(session, result.messageId, sentAt)
      if (previousMessageId && shouldRecall) {
        await e.bot.recallMsg(e.contact, previousMessageId).catch((error) => {
          logger.debug('[选集] 撤回上一页失败:', error)
        })
      }
      touchEpisodeSelection(token, session.scope)
      return true
    }

    const target = resolveEpisodeTarget(session, action.episode)
    if (!target) {
      await e.reply(`第${action.episode}集不在可解析的剧集里，请重新选择`)
      return true
    }
    if (target.platform === 'douyin' && !Config.douyin.switch) {
      endEpisodeSelection(token, session.scope)
      await e.reply('抖音解析未开启')
      return true
    }
    if (target.platform === 'bilibili' && !Config.bilibili.switch) {
      endEpisodeSelection(token, session.scope)
      await e.reply('B站解析未开启')
      return true
    }

    // 先原子关闭会话再解析：连点两个集数按钮时只有第一个生效，避免重复下载
    if (!endEpisodeSelection(token, session.scope)) {
      await e.reply('本次选集已结束，请重新发送原链接')
      return true
    }

    const originalMsg = e.msg
    e.msg = `${session.forceBurnDanmaku ? '#弹幕解析 ' : '#解析'}${buildEpisodeTargetUrl(target)}`
    try {
      if (target.platform === 'douyin') {
        await handleDouyin(e, () => {})
      } else {
        markBilibiliEpisodeAutoSelect(e)
        await handleBilibili(e, () => {})
      }
    } finally {
      e.msg = originalMsg
    }
    return true
  },
  {
    businessName: 'KKK选集'
  }
)

export const episodeSelection = karin.command(/^#选集\s+/, handleEpisodeSelection, {
  name: 'kkk-视频功能-选集'
})

export const douyinAPP = Config.douyin.switch && douyin
export const bilibiliAPP = Config.bilibili.switch && bilibili
export const kuaishouAPP = Config.kuaishou.switch && kuaishou
export const xiaohongshuAPP = Config.xiaohongshu.switch && xiaohongshu

/** 实验室消息 hook：抖音 App 分享口令转作品链接，交回正常命令流程解析。 */
export const douyinMessageHook = hooks.message(
  async (e, next) => {
    const douyinApp = Config.laboratory?.douyinApp
    if (
      !douyinApp?.commandParse ||
      !Config.douyin.switch ||
      reg.douyin.test(e.msg) ||
      e.msg.startsWith('#测试') ||
      passthroughCommandReg.test(e.msg)
    ) {
      next()
      return
    }
    let commandPatterns: readonly string[]
    try {
      commandPatterns = await getDouyinShareCommandPatterns(douyinApp.signUrl)
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      logger.warn(`[实验室] 抖音分享规则加载失败：${message}`)
      next()
      return
    }

    const command = extractDouyinShareCommand(e.msg, commandPatterns, shouldPreserveDouyinShareFragment(e.msg))
    if (!command) {
      next()
      return
    }

    const startedAt = Date.now()
    try {
      const capturedBody = extractDouyinShareCommand(e.msg, commandPatterns)
      const aid = getDouyinShareCommandAid(e.msg)
      const result = await resolveDouyinShareCommandResult(command, capturedBody, aid ? { aid } : {})
      const url = `https://www.douyin.com/video/${result.awemeId}`
      douyinCommandResults.set(e, { url, ...result, startedAt })
      e.msg = `${e.msg}\n${url}`
    } catch (error) {
      const message = error instanceof Error ? error.message : '未知错误'
      logger.warn(`[实验室] 抖音口令解析失败：${message}`)
      try {
        await e.reply(`抖音口令解析失败：${message}`, { at: true })
      } catch {
        logger.debug('[实验室] 无法发送抖音口令解析失败提示')
      }
    } finally {
      next()
    }
  },
  { priority: 100 }
)
