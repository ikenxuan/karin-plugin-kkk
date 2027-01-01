import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { scanSync } from '@ikenxuan/qrcode'
import type { Message } from 'node-karin'
import axios from 'node-karin/axios'
import { karinPathTemp } from 'node-karin/root'

import { Config } from '@/module/utils/config/Config'
import { logger } from '@/module/utils/runtime/logger'
import { kuaishouLink } from '@/platform/kuaishou/link'
import { Root } from '@/root'

/** 过万整除 */
export const Count = (count: number): string => {
  if (count >= 100000000) {
    return (count / 100000000).toFixed(1) + '亿'
  } else if (count >= 10000) {
    return (count / 10000).toFixed(1) + '万'
  } else {
    return count?.toString() ?? '无法获取'
  }
}

type VideoPreviewInfo = {
  /** 对外访问令牌：预览页 / 视频流 / SSE 都用它寻址，不暴露磁盘文件名 */
  token: string
  filename: string
  filePath: string
  createdAt: number
  expireAt?: number
  removeCache: boolean
  removedAt?: number
  cleanupAt?: number
}

/**
 * 判断 URL 是否可安全拉取：仅允许 http(s)，且主机不是本机/内网地址。
 * 用于拦截引用消息里伪装成图片地址的内网探测（localhost、私网 IP 字面量等）。
 * @remarks 不校验域名解析结果 —— 攻击者若控制 DNS 直接用自己的服务器即可，此处只挡内网字面量。
 */
const isSafePublicHttpUrl = (url: string): boolean => {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false

  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return false
  }

  // IPv4 字面量：拒绝未分配、回环、私网、链路本地、CGNAT 段
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (ipv4) {
    const octets = ipv4.slice(1).map(Number)
    if (octets.some((value) => value > 255)) return false
    const [first, second] = octets
    if (first === 0 || first === 10 || first === 127) return false
    if (first === 169 && second === 254) return false
    if (first === 172 && second >= 16 && second <= 31) return false
    if (first === 192 && second === 168) return false
    if (first === 100 && second >= 64 && second <= 127) return false
    return true
  }

  // IPv6 字面量（URL.hostname 保留方括号）：拒绝回环与链路本地/唯一本地段
  if (host.startsWith('[') && host.endsWith(']')) {
    const value = host.slice(1, -1)
    if (value === '::' || value === '::1') return false
    const firstGroup = value.split(':')[0] ?? ''
    if (/^fe[89ab]/i.test(firstGroup)) return false
    if (/^f[cd]/i.test(firstGroup)) return false
  }

  return true
}

const readQqbotCachedImage = async (file: string): Promise<Buffer | null> => {
  const filename = path.basename(file)
  if (!path.isAbsolute(file) || !/^[a-f0-9]{20}\.[a-z0-9]{1,15}$/.test(filename)) return null

  const relative = path.join('@karinjs-adapter-qqbot', 'message-media', 'image', filename)
  const expected = path.join(karinPathTemp, relative)
  if (path.normalize(file) !== expected) return null

  const realTemp = await fs.promises.realpath(karinPathTemp)
  const realFile = await fs.promises.realpath(expected)
  if (realFile !== path.join(realTemp, relative)) return null

  const stats = await fs.promises.lstat(realFile)
  if (!stats.isFile() || stats.size > 30 * 1024 * 1024) return null
  return fs.promises.readFile(realFile)
}

/** 常用工具合集 */
class Tools {
  private static readonly VIDEO_PREVIEW_REMOVED_RETENTION_MS = 5 * 60 * 1000
  private static readonly VIDEO_PREVIEW_SWEEP_INTERVAL_MS = 10 * 60 * 1000
  /**
   * 插件缓存目录
   */
  tempDri: {
    /** 插件缓存目录 */
    default: string
    /** 视频缓存文件 */
    video: string
    /** 图片缓存文件 */
    images: string
  }
  private videoPreviewState: Map<string, VideoPreviewInfo>

  /**
   * 初始化工具实例并启动预览状态的后台清理任务。
   */
  constructor() {
    this.tempDri = {
      /** 插件缓存目录 */
      default: `${karinPathTemp}/${Root.pluginName}/`.replace(/\\/g, '/'),
      /** 视频缓存文件 */
      video: `${karinPathTemp}/${Root.pluginName}/kkkdownload/video/`.replace(/\\/g, '/'),
      /** 图片缓存文件 */
      images: `${karinPathTemp}/${Root.pluginName}/kkkdownload/images/`.replace(/\\/g, '/')
    }
    this.videoPreviewState = new Map()
    const cleanupTimer = setInterval(() => {
      this.pruneVideoPreviewState()
    }, Tools.VIDEO_PREVIEW_SWEEP_INTERVAL_MS)
    cleanupTimer.unref?.()
  }

  private async tryScanImageQrCode(file: string, source: string, protocol?: string): Promise<string | null> {
    try {
      let buffer: Buffer | null = null
      if (isSafePublicHttpUrl(file)) {
        const response = await axios.get(file, { responseType: 'arraybuffer' })
        buffer = Buffer.from(response.data)
      } else if (protocol === 'qqbot') {
        buffer = await readQqbotCachedImage(file)
      }
      if (!buffer) {
        logger.warn(`${source}图片来源不受支持，跳过二维码识别`)
        return null
      }
      logger.debug(`检测到${source}为图片，尝试识别二维码...`)
      const qrContents = scanSync(buffer)
      const patterns = [
        /(https?:\/\/)?(www|v|jx|m|jingxuan)\.(douyin|iesdouyin)\.com/i, // 抖音分享链接
        /https:\/\/aweme\.snssdk\.com\/aweme\/v1\/play/i, // 抖音 CDN 下载链接
        /(bilibili\.com|b23\.tv|t\.bilibili\.com|bili2233\.cn|\bBV[1-9a-zA-Z]{10}\b|\bav\d+\b)/i, // B站
        kuaishouLink, // 快手
        /(xiaohongshu\.com|rednote\.com|xhslink\.(?:com|cn))/ // 小红书
      ]
      const qrContent = qrContents.find((content) => patterns.some((pattern) => pattern.test(content)))
      if (qrContent) {
        logger.debug(`从${source}二维码中识别到支持的平台链接: ${qrContent}`)
        return qrContent
      } else if (qrContents.length > 0) {
        logger.debug(`识别到二维码内容但不是支持的平台: ${qrContents.join(', ')}`)
      }
    } catch (error) {
      logger.error(`识别${source}二维码时发生错误:`, error)
    }
    return null
  }

  /**
   * 获取引用消息
   * @param e event 消息事件
   * @returns 被引用的消息
   */
  async getReplyMessage(e: Message): Promise<string> {
    if (e.replyId) {
      const reply = await e.bot.getMsg(e.contact, e.replyId)
      for (const v of reply.elements) {
        if (v.type === 'text') {
          try {
            const parsed = JSON.parse(v.text)
            if (parsed.type === 'markdown' && parsed.data?.content) {
              const content = parsed.data.content
              // 尝试从 markdown 中提取图片链接并识别二维码
              const imageRegex = /!\[.*?\]\((.*?)\)/g
              let match: RegExpExecArray | null
              while ((match = imageRegex.exec(content)) !== null) {
                const qrResult = await this.tryScanImageQrCode(match[1], '引用消息中的 markdown 图片')
                if (qrResult) return qrResult
              }
              return content
            }
          } catch {
            // 不是 JSON 格式，按普通文本处理
          }
          return v.text
        } else if (v.type === 'json') {
          return v.data
        } else if (v.type === 'image') {
          const qrResult = await this.tryScanImageQrCode(v.file, '引用消息', e.bot.adapter.protocol)
          if (qrResult) return qrResult
        }
      }
    }
    return ''
  }

  /**
   * 将中文数字转换为阿拉伯数字的函数
   * @param chineseNumber 数字的中文
   * @returns 中文数字对应的阿拉伯数字映射
   */
  chineseToArabic(chineseNumber: string): number {
    // 映射表，定义基础的中文数字
    const chineseToArabicMap: Record<string, number> = {
      零: 0,
      一: 1,
      二: 2,
      三: 3,
      四: 4,
      五: 5,
      六: 6,
      七: 7,
      八: 8,
      九: 9
    }
    // 对应中文单位映射
    const units: Record<string, number> = {
      十: 10,
      百: 100,
      千: 1000,
      万: 10000,
      亿: 100000000
    }
    let result = 0
    let temp = 0 // 存储每一段的临时结果
    let unit = 1 // 当前处理的单位，初始为1

    for (let i = chineseNumber.length - 1; i >= 0; i--) {
      const char = chineseNumber[i]

      // 如果是单位字符
      if (units[char] !== undefined) {
        unit = units[char]
        if (unit === 10000 || unit === 100000000) {
          result += temp * unit
          temp = 0
        }
      } else {
        // 如果是数字字符
        const num = chineseToArabicMap[char]
        if (unit > 1) {
          temp += num * unit
        } else {
          temp += num
        }
        unit = 1 // 重置单位
      }
    }
    // 打头的单位前面没有数字（「十二」「十」），口语里省掉的是「一」，补回一个单位值
    if (unit > 1) temp += unit
    return result + temp
  }

  /**
   * 格式化cookie字符串
   * @param cookies cookie数组
   * @returns 格式化后的cookie字符串
   */
  formatCookies(cookies: any[]): string {
    return cookies
      .map((cookie) => {
        // 分割每个cookie字符串以获取名称和值
        const [nameValue] = cookie.split(';').map((part: string) => part.trim())
        const [name, value] = nameValue.split('=')

        // 重新组合名称和值，忽略其他属性
        return `${name}=${value}`
      })
      .join('; ')
  }

  /**
   * 计算目标视频平均码率（单位：Kbps）
   * @param targetSizeMB 目标视频大小（MB）
   * @param duration 视频时长（秒）
   * @returns
   */
  calculateBitrate(targetSizeMB: number, duration: number): number {
    // 将目标大小转换为字节
    const targetSizeBytes = targetSizeMB * 1024 * 1024 // 转换为字节
    // 计算比特率并返回单位 Mbps
    return (targetSizeBytes * 8) / duration / 1024 // Kbps
  }

  /**
   * 获取视频文件大小（单位MB）
   * @param filePath 视频文件绝对路径
   * @returns
   */
  async getVideoFileSize(filePath: string): Promise<number> {
    try {
      const stats = await fs.promises.stat(filePath) // 获取文件信息
      const fileSizeInBytes = stats.size // 文件大小（字节）
      const fileSizeInMB = fileSizeInBytes / (1024 * 1024) // 转换为MB
      return fileSizeInMB
    } catch (error) {
      logger.error('获取文件大小时发生错误:', error)
      throw error
    }
  }

  /**
   * 根据配置文件的配置项，删除缓存文件
   * @param path 文件的绝对路径
   * @param force 是否强制删除，默认 `false`
   * @returns
   */
  async removeFile(path: string, force = false): Promise<boolean> {
    path = path.replace(/\\/g, '/')
    if (Config.app.removeCache) {
      try {
        await fs.promises.unlink(path)
        logger.mark('缓存文件: ', path + ' 删除成功！')
        return true
      } catch (err) {
        logger.error('缓存文件: ', path + ' 删除失败！', err)
        return false
      }
    } else if (force) {
      try {
        await fs.promises.unlink(path)
        logger.mark('缓存文件: ', path + ' 删除成功！')
        return true
      } catch (err) {
        logger.error('缓存文件: ', path + ' 删除失败！', err)
        return false
      }
    }
    return true
  }

  /**
   * 注册一个视频预览状态，供预览页面和 SSE 状态流读取。
   * @param filePath 视频文件绝对路径。
   * @param removeCache 预览文件是否会在 TTL 到期后自动删除。
   * @param ttlMs 预览状态的生存时间，单位为毫秒。
   * @returns 当前注册后的预览状态对象（`token` 为对外寻址句柄）。
   */
  registerVideoPreview(filePath: string, removeCache: boolean, ttlMs: number): VideoPreviewInfo {
    this.pruneVideoPreviewState()
    const filename = path.basename(filePath)
    const createdAt = Date.now()
    const expireAt = removeCache ? createdAt + ttlMs : undefined
    // 同名文件重复注册时复用原令牌，只刷新生存期，避免同一文件出现多个访问入口
    const existing = this.findPreviewByFilename(filename)
    const token = existing?.token ?? crypto.randomBytes(8).toString('hex')
    const info: VideoPreviewInfo = {
      token,
      filename,
      filePath,
      createdAt,
      expireAt,
      removeCache
    }
    this.videoPreviewState.set(token, info)
    return info
  }

  /**
   * 按访问令牌获取视频预览状态。
   * @param token 预览令牌。
   * @returns 命中的预览状态；未命中时返回 `null`。
   */
  getVideoPreview(token: string): VideoPreviewInfo | null {
    this.pruneVideoPreviewState()
    return this.videoPreviewState.get(token) ?? null
  }

  /** 按磁盘文件名查找预览状态（仅内部标记/复用用途，不作为对外寻址句柄）。 */
  private findPreviewByFilename(filename: string): VideoPreviewInfo | null {
    for (const info of this.videoPreviewState.values()) {
      if (info.filename === filename) return info
    }
    return null
  }

  /**
   * 将视频预览状态标记为已移除，并安排延迟回收。
   * @param filePathOrToken 视频绝对路径或预览令牌。
   * @returns 更新后的预览状态；若不存在则返回 `null`。
   */
  markVideoPreviewRemoved(filePathOrToken: string): VideoPreviewInfo | null {
    this.pruneVideoPreviewState()
    const info =
      filePathOrToken.includes('/') || filePathOrToken.includes('\\')
        ? this.findPreviewByFilename(path.basename(filePathOrToken))
        : (this.videoPreviewState.get(filePathOrToken) ?? null)
    if (!info) {
      return null
    }
    const updated: VideoPreviewInfo = {
      ...info,
      removedAt: Date.now(),
      cleanupAt: Date.now() + Tools.VIDEO_PREVIEW_REMOVED_RETENTION_MS
    }
    this.videoPreviewState.set(info.token, updated)
    return updated
  }

  /**
   * 清理过期或已删除的视频预览状态，避免全局缓存持续增长。
   * @param now 当前时间戳，默认使用 `Date.now()`。
   */
  private pruneVideoPreviewState(now = Date.now()) {
    for (const [token, info] of this.videoPreviewState) {
      const fileMissing = !fs.existsSync(info.filePath)
      const shouldMarkRemoved =
        !info.removedAt &&
        ((info.removeCache && typeof info.expireAt === 'number' && now >= info.expireAt && fileMissing) ||
          (!info.removeCache && fileMissing))

      if (shouldMarkRemoved) {
        const removedAt = now
        this.videoPreviewState.set(token, {
          ...info,
          removedAt,
          cleanupAt: removedAt + Tools.VIDEO_PREVIEW_REMOVED_RETENTION_MS
        })
        continue
      }

      if (info.cleanupAt && now >= info.cleanupAt) {
        this.videoPreviewState.delete(token)
      }
    }
  }

  /**
   * 评论图、推送图是否使用深色模式
   * @returns
   */
  useDarkTheme(): boolean {
    let dark = true
    const configTheme = Config.app.Theme
    if (configTheme === 0 || configTheme === 3) {
      // 自动 / 智能场景的兜底自动
      const currentHour = new Date().getHours()
      if (currentHour >= 6 && currentHour < 18) {
        dark = false
      }
    } else if (configTheme === 1) {
      dark = false
    } else if (configTheme === 2) {
      dark = true
    }
    return dark
  }

  /**
   * 格式化数字
   * @param num 数字
   * @returns 格式化后的字符串
   */
  count(num: number) {
    return Count(num)
  }

  /**
   * 格式化文件大小
   * @param sizeInMB 文件大小（MB）
   * @returns 格式化后的文件大小字符串（带单位）
   */
  formatFileSize(sizeInMB: number | string): string {
    const size = typeof sizeInMB === 'string' ? parseFloat(sizeInMB) : sizeInMB

    if (size < 1024) {
      return `${size.toFixed(2)}MB`
    } else if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(2)}GB`
    } else {
      return `${(size / (1024 * 1024)).toFixed(2)}TB`
    }
  }
}

/** 常用工具合集 */
export const Common = new Tools()
