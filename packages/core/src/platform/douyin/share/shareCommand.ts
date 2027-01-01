import fs from 'node:fs/promises'
import path from 'node:path'

import { extractDouyinWorkId } from '@ikenxuan/amagi'

import { AmagiError, douyinAppApi } from '@/module/utils/amagi/client'
import { getDouyinAppSignerBaseUrl, prepareDouyinShareDataFile } from '@/module/utils/amagi/douyinShare'
import { logger } from '@/module/utils/runtime/logger'

const SHARE_PATTERNS_CACHE_TTL_MS = 60 * 60 * 1000
const SHARE_PATTERNS_RETRY_BACKOFF_MS = 30 * 1000

type SharePatternsCacheEntry = {
  patterns: readonly string[]
  expiresAt: number
}

type PersistedSharePatterns = SharePatternsCacheEntry & {
  signUrl: string
}

const sharePatternsCache = new Map<string, SharePatternsCacheEntry>()
const pendingSharePatterns = new Map<string, Promise<readonly string[]>>()
const sharePatternsRetryAt = new Map<string, number>()
const loadedSharePatterns = new Set<string>()
const pendingSharePatternReads = new Map<string, Promise<void>>()

const sharePatternsFilename = 'douyin-share-command-patterns.json'

const compileDouyinShareCommandPattern = (source: string): RegExp => {
  const pattern = source.replace(/\\x\{([0-9a-fA-F]+)\}/g, '\\u{$1}').replace(/\\U([0-9a-fA-F]{8})/g, '\\u{$1}')
  return new RegExp(pattern, 'u')
}

/** 默认保持第一捕获正文；消息入口可原样提交官方匹配片段，保留它的外围分隔符。 */
export const extractDouyinShareCommand = (message: string, patterns: readonly string[], preserveFragment = false): string | undefined => {
  for (const source of patterns) {
    try {
      const match = compileDouyinShareCommandPattern(source).exec(message)
      if (match?.[1]) return preserveFragment ? match[0] : match[1]
    } catch {
      // 跳过当前运行时无法编译的规则，继续尝试后续规则。
    }
  }

  return undefined
}

/** 场景文字只用于选择请求形式，作品 ID 仍只相信平台兑换结果；普通／裸口令保持旧正文优先。 */
export const shouldPreserveDouyinShareFragment = (message: string): boolean =>
  /发布作品的评论|multi_appid_comment_share|comment_long_press|"code_info"\s*:/u.test(message) ||
  /^[➝ǚ※^︽Š][0-9A-Za-z]{11,16}[➝ǚ※^︽Š]$/u.test(message.trim())

/** 只从分享应用文案预选极速版参数；无明确信息时保持原1128，不在失败后切换。 */
export const getDouyinShareCommandAid = (message: string): '2329' | undefined =>
  /复制打开抖音极速[\s:：/]*版/u.test(message) ? '2329' : undefined

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const resolveSignAddress = (signUrl: string): string => {
  const cacheKey = signUrl?.trim() ?? ''
  if (!cacheKey) return ''
  try {
    return getDouyinAppSignerBaseUrl(cacheKey)
  } catch (error) {
    sharePatternsRetryAt.set(cacheKey, Date.now() + SHARE_PATTERNS_RETRY_BACKOFF_MS)
    throw error
  }
}

const fetchDouyinShareCommandPatterns = async (): Promise<string[]> => {
  const payload = asRecord((await douyinAppApi.shareSettings()).data)
  if (!payload) throw new Error('抖音分享规则接口未返回有效的 JSON 对象')
  if (payload.status_code !== 0 && payload.status_code !== '0') {
    throw new Error(`抖音分享规则请求失败（状态码 ${String(payload.status_code ?? '未知')}）`)
  }

  const patterns = payload.command_patterns
  if (patterns === undefined || patterns === null) return []
  if (!Array.isArray(patterns) || !patterns.every((pattern) => typeof pattern === 'string')) {
    throw new Error('抖音分享规则接口未返回有效的 command_patterns')
  }
  return patterns
}

const loadPersistedShareCommandPatterns = async (signAddress: string): Promise<void> => {
  if (loadedSharePatterns.has(signAddress)) return

  const pending = pendingSharePatternReads.get(signAddress)
  if (pending) return pending

  let request: Promise<void>
  request = fs
    .readFile(prepareDouyinShareDataFile(sharePatternsFilename), 'utf8')
    .then((content) => {
      const persisted = asRecord(JSON.parse(content))
      const patterns = persisted?.patterns
      const expiresAt = persisted?.expiresAt
      if (typeof persisted?.signUrl !== 'string') return
      let persistedBaseUrl: string
      try {
        persistedBaseUrl = persisted.signUrl ? getDouyinAppSignerBaseUrl(persisted.signUrl) : ''
      } catch {
        // 不沿用以完整接口地址或非法地址为键的旧缓存，等待正常刷新。
        return
      }
      if (
        persistedBaseUrl === signAddress &&
        Array.isArray(patterns) &&
        patterns.every((pattern) => typeof pattern === 'string') &&
        typeof expiresAt === 'number' &&
        Number.isFinite(expiresAt)
      ) {
        sharePatternsCache.set(signAddress, { patterns: Object.freeze([...patterns]), expiresAt })
      }
    })
    .catch((error: unknown) => {
      if (asRecord(error)?.code !== 'ENOENT')
        logger.warn(`[实验室] 读取抖音分享规则缓存失败：${error instanceof Error ? error.message : '未知错误'}`)
    })
    .finally(() => {
      loadedSharePatterns.add(signAddress)
      if (pendingSharePatternReads.get(signAddress) === request) pendingSharePatternReads.delete(signAddress)
    })
  pendingSharePatternReads.set(signAddress, request)
  return request
}

const persistShareCommandPatterns = async (signAddress: string, entry: SharePatternsCacheEntry): Promise<void> => {
  const persisted: PersistedSharePatterns = { signUrl: signAddress, ...entry }
  try {
    const sharePatternsCachePath = prepareDouyinShareDataFile(sharePatternsFilename)
    await fs.mkdir(path.dirname(sharePatternsCachePath), { recursive: true })
    await fs.writeFile(sharePatternsCachePath, JSON.stringify(persisted), 'utf8')
  } catch (error) {
    logger.warn(`[实验室] 写入抖音分享规则缓存失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

const refreshDouyinShareCommandPatterns = (signAddress: string): Promise<readonly string[]> => {
  const pending = pendingSharePatterns.get(signAddress)
  if (pending) return pending

  let request: Promise<readonly string[]>
  request = fetchDouyinShareCommandPatterns()
    .then(async (patterns) => {
      const entry = { patterns: Object.freeze([...patterns]), expiresAt: Date.now() + SHARE_PATTERNS_CACHE_TTL_MS }
      sharePatternsCache.set(signAddress, entry)
      sharePatternsRetryAt.delete(signAddress)
      await persistShareCommandPatterns(signAddress, entry)
      return entry.patterns
    })
    .catch((error: unknown) => {
      sharePatternsRetryAt.set(signAddress, Date.now() + SHARE_PATTERNS_RETRY_BACKOFF_MS)
      throw error
    })
    .finally(() => {
      if (pendingSharePatterns.get(signAddress) === request) pendingSharePatterns.delete(signAddress)
    })
  pendingSharePatterns.set(signAddress, request)
  return request
}

/** Restore disk cache first, then force the APK settings refresh once during plugin startup. */
export const initializeDouyinShareCommandPatterns = async (signUrl: string): Promise<readonly string[]> => {
  const signAddress = resolveSignAddress(signUrl)
  await loadPersistedShareCommandPatterns(signAddress)
  return refreshDouyinShareCommandPatterns(signAddress)
}

/** Load the APK's server-managed patterns and keep them warm for one hour. */
export const getDouyinShareCommandPatterns = async (signUrl: string): Promise<readonly string[]> => {
  const cacheKey = signUrl?.trim() ?? ''
  const retryAt = sharePatternsRetryAt.get(cacheKey)
  if (retryAt !== undefined && retryAt > Date.now()) return sharePatternsCache.get(cacheKey)?.patterns ?? []
  if (retryAt !== undefined) sharePatternsRetryAt.delete(cacheKey)

  const signAddress = resolveSignAddress(cacheKey)
  const baseRetryAt = sharePatternsRetryAt.get(signAddress)
  if (baseRetryAt !== undefined && baseRetryAt > Date.now()) return sharePatternsCache.get(signAddress)?.patterns ?? []
  if (baseRetryAt !== undefined) sharePatternsRetryAt.delete(signAddress)
  await loadPersistedShareCommandPatterns(signAddress)
  const now = Date.now()
  const cached = sharePatternsCache.get(signAddress)
  if (cached && cached.expiresAt > now) return cached.patterns

  const pending = pendingSharePatterns.get(signAddress)
  if (pending) {
    try {
      return await pending
    } catch {
      return sharePatternsCache.get(signAddress)?.patterns ?? []
    }
  }

  return refreshDouyinShareCommandPatterns(signAddress)
}

/** 评论分享把作品 ID 放在 detail 路径，query.cid 是评论 ID，不能用来替代作品 ID。 */
const extractDouyinShareSchemaWorkId = (schema: string): string | null => {
  try {
    const url = new URL(schema)
    if (url.protocol === 'aweme:' && url.hostname === 'aweme' && !url.username && !url.password && !url.port) {
      const pathId = url.pathname.match(/^\/detail\/(\d+)\/?$/)?.[1]
      if (pathId) return pathId
    }
  } catch {
    // 无效 URL 交给既有提取器处理，保留原来的空结果语义。
  }
  return extractDouyinWorkId(schema)
}

/** 作品与目标评论均来自同一次有效平台兑换，19位ID保留数字字符串。 */
export interface DouyinShareCommandResult {
  awemeId: string
  targetCommentId?: string
}

export interface DouyinShareCommandOptions {
  /** 普通抖音1128为原默认；明确极速版选择2329，失败不切换。 */
  aid?: '1128' | '2329'
}

/** 仅确认的评论分享场景读取cid；普通作品／文章及无效cid不改变原作品结果。 */
const extractTargetCommentId = (schema: string, awemeId: string, shareScene: unknown): string | undefined => {
  try {
    const url = new URL(schema)
    const scene = url.searchParams.getAll('share_scene')
    const selectedScene = shareScene ?? (scene.length === 1 ? scene[0] : undefined)
    if (
      (selectedScene !== 'multi_appid_comment_share' && selectedScene !== 'douyin_lite_comment_share') ||
      (scene.length > 0 && (scene.length !== 1 || scene[0] !== selectedScene)) ||
      url.protocol !== 'aweme:' ||
      url.hostname !== 'aweme' ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname.match(/^\/detail\/(\d+)\/?$/)?.[1] !== awemeId
    )
      return undefined
    const ids = url.searchParams.getAll('cid')
    return ids.length === 1 && /^\d+$/.test(ids[0]) ? ids[0] : undefined
  } catch {
    return undefined
  }
}

/** 原样调用匿名载体；仅 HTTP 200 真空体允许同规则捕获正文一次，不切换载体或接口。 */
export const resolveDouyinShareCommandResult = async (
  command: string | undefined,
  capturedBody?: string,
  options: DouyinShareCommandOptions = {}
): Promise<DouyinShareCommandResult> => {
  if (!command) throw new Error('抖音分享规则未能提取口令正文')

  const candidate = capturedBody ?? command.replace(/^(?:︽︽|➝➝|ωω|ŠŠ|ǚǚ|ˇˇ|\^\^)(.+)(?:➝➝|ωω|ŠŠ|ǚǚ|※※|\^\^)$/su, '$1')
  const selectedAid = options.aid ? { aid: options.aid } : {}
  const result = await douyinAppApi.shareCarrierParse({ code_info: command, ...selectedAid }).catch((error: unknown) => {
    if (
      candidate === command ||
      !(error instanceof AmagiError) ||
      error.kind !== 'parse' ||
      error.httpStatus !== 200 ||
      error.amagiCode !== 'EMPTY_RESPONSE' ||
      error.rawError.raw !== ''
    ) {
      throw error
    }
    return douyinAppApi.shareCarrierParse({ code_info: candidate, ...selectedAid })
  })
  const schema = result.data.data?.schema
  const awemeId = typeof schema === 'string' ? extractDouyinShareSchemaWorkId(schema) : null
  if (!awemeId) throw new Error('未能从抖音分享口令中获取作品 ID，口令可能已失效或不是作品分享')
  const targetCommentId =
    result.data.status_code === 0 && typeof schema === 'string'
      ? extractTargetCommentId(schema, awemeId, result.data.data?.share_scene)
      : undefined
  return { awemeId, ...(targetCommentId === undefined ? {} : { targetCommentId }) }
}

/** 旧调用方保留Promise<string>，不额外兑换、不改变候选或回退条件。 */
export const resolveDouyinShareCommand = async (
  command: string | undefined,
  capturedBody?: string,
  options: DouyinShareCommandOptions = {}
): Promise<string> => (await resolveDouyinShareCommandResult(command, capturedBody, options)).awemeId
