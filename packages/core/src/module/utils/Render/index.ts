import pathModule from 'node:path'
import { fileURLToPath } from 'node:url'

import { createTemplateRenderer, type DataOf, type LoadedRegistry } from '@karinjs/template-react'
import type { ImageElement, Message } from 'node-karin'
import { db, karinPathHtml, render, segment } from 'node-karin'

import { Config } from '@/module/utils/config/Config'
import { logger } from '@/module/utils/runtime/logger'
import { Root } from '@/root'
// 注册 Unicode emoji 图源解析器（emoji-datasource-apple，见 utils/media/emojiAssets.ts）
import '@/module/utils/media/emojiAssets'

import { templateFonts } from '../media/templateFonts'
import { parseReleaseChannel } from '../release/releaseChannel'
import { isSemverGreater } from '../release/semver'
import { resolveCoverTheme } from './coverTheme'

type ImageMetadata = {
  width?: number
  height?: number
}

// 开发态（tsx 跑 src/）捕获真实渲染数据到 template/<路由>/data/captured.json 供面板调试；
// 生产（lib/ 产物）显式关闭捕获，避免往已安装包里写文件。
const isDevRuntime = !fileURLToPath(import.meta.url)
  .replace(/\\/g, '/')
  .includes('/lib/')

// 字体包解析也发生在构建进程里（那时不能碰 Karin），缺失告警统一挪到运行时的这里输出
if (templateFonts.missing.length > 0) {
  logger.warn(`未找到字体包 ${templateFonts.missing.join('、')}，对应字体将回退到系统字体`)
}

// ktr 侧按约定装配（包根定位、karin.template.ts、.ktr 注册表、CSS 定位、捕获目录）；
// outputDir 与 htmlFileName 是 karin 领域的位置与命名，由插件显式指定。
const renderTemplate = createTemplateRenderer(import.meta.url, {
  bundledDir: 'lib',
  renderer: {
    outputDir: pathModule.join(karinPathHtml, Root.pluginName),
    htmlFileName: 'timestamp',
    extraStylePaths: templateFonts.map((font) => font.stylesheetPath),
    ...(isDevRuntime ? {} : { captureDir: undefined })
  }
})

/**
 * 渲染函数
 * 将指定路径的模板渲染为图片元素数组
 *
 * @param event 消息事件对象，用于按协议端能力决定是否分页截图
 * @template P 渲染路径，必须是有效的动态路径
 * @param path 渲染路径，格式为 "平台/组件ID" 或 "平台/分类/组件ID"
 * @param data 渲染数据，类型根据路径自动推断
 * @returns 渲染结果图片元素数组的 Promise
 */
export const Render = async <P extends keyof LoadedRegistry>(
  event: Message,
  path: P,
  data: DataOf<LoadedRegistry[P]>
): Promise<ImageElement[]> => {
  const templateType = path.split('/')[0]

  // 检查是否有可用更新（任一渠道已推送过提醒且其版本仍高于当前版本）
  let hasUpdate = false
  try {
    for (const channel of ['stable', 'beta', 'rc']) {
      const lockedVersion = await db.get(`kkk:update:lock:${channel}`)
      // 锁定版本必须严格大于当前版本才认为有可用更新
      if (typeof lockedVersion === 'string' && lockedVersion.length > 0 && isSemverGreater(lockedVersion, Root.pluginVersion)) {
        hasUpdate = true
        break
      }
    }
  } catch {
    // 忽略错误，默认无更新
  }

  // 智能主题（Theme=3）下指定模板按封面明暗决定深浅色，其余走 Common.useDarkTheme()
  const { useDarkTheme, coverColor } = await resolveCoverTheme(path, data)

  // kkk 的模板上下文字段（version）由 ktr 原样透传，
  // defineKkkTemplate 适配器再映射回组件 props。浅色不传 theme，与旧外壳输出保持一致。
  // scale 由 ktr 外壳消费：对 #container 统一施加 zoom，模板组件自身不再处理缩放。
  const ctx: Parameters<ReturnType<typeof createTemplateRenderer>>[2] = {
    scale: Math.min(2, Math.max(0.5, Number(Config.app.renderScale) / 100)),
    theme: { mode: useDarkTheme ? 'dark' : 'light' },
    ...(coverColor ? { coverColor } : {}),
    version: {
      plugin: 'karin-plugin',
      pluginName: 'kkk',
      pluginVersion: Root.pluginVersion,
      releaseType: parseReleaseChannel(Root.pluginVersion),
      poweredBy: 'Karin',
      frameworkVersion: Root.karinVersion,
      hasUpdate
    },
    // 封面氛围背景贡献度参数，模板里的 AmbientCover 读取；配置缺失时传 undefined，模板回退内置默认值
    ambientCover: {
      coverOpacity: Config.app.ambientCover?.coverOpacity,
      overlayEdgeOpacity: Config.app.ambientCover?.overlayEdgeOpacity,
      overlayMiddleOpacity: Config.app.ambientCover?.overlayMiddleOpacity
    }
  }

  // 调用 ktr SSR 渲染，生成 HTML 文件；data 保持业务数据原样，主题只走 ctx.theme.mode
  const result = await renderTemplate(path, data, ctx)
    .then((res) => {
      if (!res.success || !res.htmlPath) {
        throw new Error(res.error)
      }
      return res
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : '未知错误'
      throw new Error(`SSR渲染失败: ${message}`)
    })

  // 截图渲染
  const renderResult = await render.render({
    name: `${Root.pluginName}/${templateType}`,
    file: result.htmlPath,
    multiPage: Config.app.multiPageRender && event.bot.adapter.protocol !== 'qqbot' ? Config.app.multiPageHeight : false,
    selector: '#container',
    fullPage: false,
    type: 'png',
    pageGotoParams: {
      waitUntil: 'load',
      timeout: Config.app.RenderWaitTime * 1000
    },
    omitBackground: true
  })

  const ret: ImageElement[] = []
  const images = Array.isArray(renderResult) ? renderResult : [renderResult]
  const imageStats: Array<{ index: number; type: 'png'; sizeMb: string; dimensions: string }> = []

  for (const image of images) {
    const imageBuffer = Buffer.from(image, 'base64')
    const metadata = getImageMetadata(imageBuffer)
    const dimensions = metadata.width && metadata.height ? `${metadata.width}x${metadata.height}` : 'unknown'

    imageStats.push({
      index: ret.length,
      type: 'png',
      sizeMb: (imageBuffer.length / (1024 * 1024)).toFixed(3),
      dimensions
    })

    ret.push(segment.image('base64://' + image))
  }

  const statsText = imageStats
    .map((stat, i) => `  [${i + 1}] 类型: ${stat.type}, 大小: ${stat.sizeMb}MB, 尺寸: ${stat.dimensions}`)
    .join('\n')
  logger.debug(`[Render] 图片处理完成，准备入队发送:\n共 ${imageStats.length} 张图片:\n${statsText}`)
  return ret
}

/**
 * 从图片缓冲区中提取元数据
 * @param buffer 图片缓冲区
 * @returns 图片元数据对象
 */
const getImageMetadata = (buffer: Buffer): ImageMetadata => {
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20)
    }
  }

  return {}
}
