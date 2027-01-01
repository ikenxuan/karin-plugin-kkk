import '@/module/server'
import '@/platform/bilibili/auth/riskControl'
import karin, { AdapterType, BOT_CONNECT, config, ImageElement, Message, mkdirSync, SendMessage } from 'node-karin'
import { karinPathBase } from 'node-karin/root'

import { Common, Render, Root } from '@/module'
import { initAllDatabases } from '@/module/db'
import { Config } from '@/module/utils/config/Config'
import { logger } from '@/module/utils/runtime/logger'
import { configureDouyinEmojiDataDirectory, syncDouyinCommentEmojiResources } from '@/platform/douyin/emoji-resources/store'
import { configurePublicationDataDirectory } from '@/platform/douyin/publication'
import { syncPublicationResources } from '@/platform/douyin/publication/update'
import { initializeDouyinShareCommandPatterns } from '@/platform/douyin/share/shareCommand'

import { isSemverGreater } from './module/utils/release/semver'

declare const __REQUIRE_KARIN_VERSION__: string

// ----------------- VERSION CHECK -----------------
const requireVersion = typeof __REQUIRE_KARIN_VERSION__ !== 'undefined' ? __REQUIRE_KARIN_VERSION__ : '1.1145.14'
// const requireVersion = '1.14514.1'
if (process.env.NODE_ENV !== 'development' && isSemverGreater(requireVersion, Root.karinVersion)) {
  const msg = `插件构建时的 karin 版本 (${requireVersion}) 高于当前运行版本 (${Root.karinVersion})，可能会出现兼容性问题！`
  logger.warn(msg)

  /** 已发送通知的 Bot ID 和主人 ID 组合，格式：`${botId}:${master}` */
  const notifiedSet = new Set<string>()

  karin.on(BOT_CONNECT, async (bot: AdapterType) => {
    const botId = bot.selfId

    // 跳过 console Bot
    if (botId === 'console') return

    // 增加延迟，确保 bot 完全初始化
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const masters = config.master()

    logger.info(`监测到 Bot 连接: ${botId}, 准备发送版本警告`)

    // 生成警告图片
    let warningImage: ImageElement[] | null = null

    for (const master of masters) {
      if (master === 'console') continue

      try {
        warningImage = await Render({ bot: karin.getBot(botId) } as Message, 'other/version_warning', {
          requireVersion,
          currentVersion: Root.karinVersion
        })
      } catch (error) {
        logger.error(`生成版本警告图片失败: ${error}`)
      }

      const key = `${botId}:${master}`
      if (notifiedSet.has(key)) continue

      try {
        const elements: SendMessage = []
        if (warningImage) {
          elements.push(...warningImage)
        }

        await karin.sendMaster(botId, master, elements)
        notifiedSet.add(key)
        logger.info(`已发送版本警告给主人: ${master} (via ${botId})`)
      } catch (error) {
        logger.error(`发送版本警告给主人 (${master}) 失败: ${error}`)
      }
    }
  })
}

// ----------------- DATABASE INIT -----------------
await initAllDatabases().catch((err) => {
  logger.error(`数据库初始化失败: ${err.message}`)
})

// ------------------- MAIN INIT -------------------
mkdirSync(`${karinPathBase}/${Root.pluginName}/data`)
mkdirSync(Common.tempDri.default)
mkdirSync(Common.tempDri.images)
mkdirSync(Common.tempDri.video)

if (Config.douyin.switch) {
  const emojiDataDirectory = `${karinPathBase}/${Root.pluginName}/data/douyin-emoji`
  configureDouyinEmojiDataDirectory(emojiDataDirectory)
  void syncDouyinCommentEmojiResources({ dataDirectory: emojiDataDirectory })
    .then(({ status, count }) => {
      if (status === 'updated') logger.info(`[抖音表情] 移动评论表情已下载到数据目录，共 ${count} 个名称`)
      if (status === 'fallback') logger.warn('[抖音表情] 更新失败，继续使用上次完整的磁盘资源')
    })
    .catch(() => logger.warn('[抖音表情] 资源暂未补齐，缺失表情保留原文；下次启动重试'))
  void syncPublicationResources({ dataDirectory: `${karinPathBase}/${Root.pluginName}/data/douyin-publication` })
    .then(({ activeDirectory, status }) => {
      configurePublicationDataDirectory(activeDirectory)
      if (status === 'updated') logger.info('[抖音属地] 地名数据已补齐')
      if (status === 'fallback') logger.warn('[抖音属地] 更新失败，继续使用上次完整的地名数据')
    })
    .catch((error) => logger.warn('[抖音属地] 暂时只显示作品原始属地，下次启动时重试', error))
}

if (Config.douyin.switch && Config.laboratory?.douyinApp?.commandParse) {
  void initializeDouyinShareCommandPatterns(Config.laboratory.douyinApp.signUrl)
    .then((patterns) => logger.info(`[实验室] 启动时已加载 ${patterns.length} 条抖音分享规则`))
    .catch((error) => {
      logger.warn(`[实验室] 启动时加载抖音分享规则失败：${error instanceof Error ? error.message : '未知错误'}`)
    })
}
