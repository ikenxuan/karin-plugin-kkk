import type { UpdateChannelInfo, UpdateHelpData } from '@template/template/other/updateHelp/components/types'
import karin, {
  checkPkgUpdate,
  config,
  db,
  exec,
  getRemotePkgVersion,
  getPkgVersion,
  hooks,
  Message,
  restart,
  segment,
  updatePkg
} from 'node-karin'
import axios from 'node-karin/axios'

import { Render, Root } from '@/module'
import { getReachableMasterBots } from '@/module/utils/common/bot'
import { Config } from '@/module/utils/config/Config'
import { wrapWithErrorHandler } from '@/module/utils/ErrorHandler'
import { getChangelogImage, getRemoteBuildMetadata } from '@/module/utils/release/changelog'
import { parseReleaseChannel, RELEASE_CHANNEL_LABEL } from '@/module/utils/release/releaseChannel'
import { isSemverGreater } from '@/module/utils/release/semver'
import { getUpdateVersionStatus, type CommitComparisonStatus, type UpdateVersionStatus } from '@/module/utils/release/updateVersion'
import { getBuildMetadata } from '@/module/utils/runtime/build-metadata'
import { logger } from '@/module/utils/runtime/logger'

/** 更新提醒的订阅渠道（与面板 UpdateNotifyChannels 可选项一致） */
const UPDATE_CHANNELS = ['stable', 'beta', 'rc'] as const

/** 各渠道更新提醒锁：记录该渠道上次待推送的版本 */
const updateLockKey = (channel: string) => `kkk:update:lock:${channel}`
/** 推送文本用的渠道中文名（UpdateNotifyChannels 的取值 → 展示标签） */
const UPDATE_CHANNEL_LABELS: Record<string, string> = { stable: '正式版', beta: '测试版', rc: '预览版' }

const UPDATE_MSGID_KEY = 'kkk:update:msgid'
/** 推送图对应的安装目标版本（引用回复推送图「更新」时安装它） */
const UPDATE_PUSHED_KEY = 'kkk:update:pushed'
/** 当前更新提醒可接受的引用 ID。QQBot 的引用 ID 是 ext_info.ref_idx，不是 messageId */
const UPDATE_REPLY_IDS_KEY = 'kkk:update:reply-ids'
/** 已成功收到更新提醒的目标，按渠道和版本保存，避免部分主人漏发或重复发送 */
const UPDATE_DELIVERED_KEY = 'kkk:update:delivered'
type UpdateDeliveryState = Record<string, string[]>
type UpdateReplyState = { version: string; ids: string[] }

const updateDeliveryKey = (channel: string, version: string) => `${channel}:${version}`
const updateTargetKey = (master: string, botId: string) => `${botId}:${master}`

const readUpdateReplyState = async (): Promise<UpdateReplyState | undefined> => {
  const value = await db.get(UPDATE_REPLY_IDS_KEY).catch(() => undefined)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined

  const state = value as { version?: unknown; ids?: unknown }
  if (typeof state.version !== 'string' || !Array.isArray(state.ids)) return undefined

  return {
    version: state.version,
    ids: state.ids.filter((id): id is string => typeof id === 'string' && id.length > 0)
  }
}

const getUpdateNoticeReplyIds = (message: { messageId?: unknown; rawData?: unknown }): string[] => {
  const ids = new Set<string>()
  if (typeof message.messageId === 'string' && message.messageId) ids.add(message.messageId)

  const rawItems = Array.isArray(message.rawData) ? message.rawData : [message.rawData]
  for (const item of rawItems) {
    if (!item || typeof item !== 'object' || !('ext_info' in item)) continue
    const extInfo = item.ext_info
    if (extInfo && typeof extInfo === 'object' && 'ref_idx' in extInfo) {
      const refIdx = extInfo.ref_idx
      if (typeof refIdx === 'string' && refIdx) ids.add(refIdx)
    }
  }

  return [...ids]
}

const matchesLegacyUpdateReply = async (e: Message, messageId: unknown): Promise<boolean> => {
  if (e.replyId === messageId) return true
  if (typeof messageId !== 'string' || e.bot.adapter.protocol !== 'qqbot') return false

  const repliedMessage = await e.bot.getMsg(e.contact, e.replyId).catch(() => undefined)
  return repliedMessage?.messageId === messageId
}

const readUpdateDeliveryState = async (): Promise<UpdateDeliveryState> => {
  const value = await db.get(UPDATE_DELIVERED_KEY).catch(() => undefined)
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}

  const state: UpdateDeliveryState = {}
  for (const [key, targets] of Object.entries(value)) {
    if (Array.isArray(targets)) {
      state[key] = targets.filter((target): target is string => typeof target === 'string')
    }
  }
  return state
}

/**
 * 定时更新检测处理器
 * 逐渠道检查远程 dist-tag 版本：检测到该渠道有新版本就记录待处理版本，
 * 各渠道锁相互独立，主人级别的送达状态单独记录；金丝雀安装按提交关系判定新版本。
 *
 * @returns 是否继续后续任务
 */
const Handler = async () => {
  // if (process.env.NODE_ENV === 'development') {
  //   return true
  // }

  // 订阅渠道（config 默认 ['stable']）：每个渠道独立检测、独立记录待处理版本，
  // 主人级别的送达状态互不挤占；stable 即 latest tag
  const channels = Config.app.UpdateNotifyChannels?.length ? Config.app.UpdateNotifyChannels : ['stable']
  const tagOf = (c: string) => (c === 'stable' ? 'latest' : c)

  // 金丝雀用户的提交比较基准：本机完整 commit SHA（build-metadata）
  const installedIsCanary = parseReleaseChannel(Root.pluginVersion) === 'Canary'
  const build = getBuildMetadata()

  // 逐渠道检测远程版本：非金丝雀用框架 checkPkgUpdate 按渠道 tag 检测（判定有更新
  // 才记录版本号）；金丝雀因 SemVer 不代表跨渠道提交先后，
  // 仅取版本号，留待提交关系判定
  const tagVersions = new Map<string, string | null>()
  await Promise.all(
    [...new Set(channels.map(tagOf))].map(async (tag) => {
      try {
        if (!installedIsCanary) {
          const upd = await checkPkgUpdate(Root.pluginName, { tag, compare: 'semver' })
          tagVersions.set(tag, upd.status === 'yes' ? upd.remote : null)
        } else {
          tagVersions.set(tag, (await getRemotePkgVersion(Root.pluginName, tag)) || null)
        }
      } catch {
        tagVersions.set(tag, null)
      }
    })
  )

  // 金丝雀用户：跨渠道不按 SemVer 或构建时间排序，而比较已发布版本与本机提交的祖先关系。
  const canaryInfo = installedIsCanary ? await fetchCanaryInfo() : null
  const versionStatuses = new Map<string, UpdateVersionStatus>()
  await Promise.all(
    [...new Set([...tagVersions.values()].filter((version): version is string => Boolean(version)))].map(async (version) => {
      versionStatuses.set(
        version,
        await resolveUpdateVersionStatus({
          installedVersion: Root.pluginVersion,
          remoteVersion: version,
          installedCommitHash: build?.commitHash,
          installedAncestorHashes: build?.ancestorHashes,
          installedHistoryComplete: build?.historyComplete,
          releaseNodes: canaryInfo?.nodes
        })
      )
    })
  )

  const candidateChannels = channels.filter((channel) => {
    const version = tagVersions.get(tagOf(channel)) ?? null
    return version !== null && versionStatuses.get(version) === 'update'
  })
  if (candidateChannels.length === 0) return true

  const masters = config.master().filter((id) => id !== 'console')
  if (masters.length === 0) return true

  const botItems = karin.getAllBotList().filter((b) => b.bot.account.name !== 'console')
  if (botItems.length === 0) return true

  // QQBot 没有好友列表，getReachableMasterBots 会直接使用主人配置中的 OpenID。
  const masterToBot = new Map<string, (typeof botItems)[number]['bot']>(
    (await getReachableMasterBots(masters)).map(({ master, bot }) => [master, bot])
  )
  if (masterToBot.size === 0) return true

  const targetBindings = Array.from(masterToBot.entries()).map(([master, bot]) => ({
    key: updateTargetKey(master, bot.account.selfId),
    isQqBot: bot.adapter.protocol === 'qqbot'
  }))
  const targetKeys = new Set(targetBindings.map(({ key }) => key))
  const qqBotTargetKeys = new Set(targetBindings.filter(({ isQqBot }) => isQqBot).map(({ key }) => key))
  const deliveryState = await readUpdateDeliveryState()
  const previousMessageId = await db.get(UPDATE_MSGID_KEY).catch(() => undefined)
  const previousPushedVersion = await db.get(UPDATE_PUSHED_KEY).catch(() => undefined)

  // 逐渠道判定并上锁。锁只负责声明待处理版本，实际送达状态按主人和 Bot 记录。
  // 这样旧版本留下的锁也能在 QQBot 目标匹配修复后补发给未收到的主人。
  const versionChannels = new Map<string, string[]>()
  let deliveryStateChanged = false
  for (const channel of candidateChannels) {
    const version = tagVersions.get(tagOf(channel)) ?? null
    if (!version) continue
    try {
      const locked = await db.get(updateLockKey(channel))
      const deliveryKey = updateDeliveryKey(channel, version)
      const savedTargets = deliveryState[deliveryKey]
      const hasPreviousSuccessfulDelivery =
        locked === version && previousPushedVersion === version && typeof previousMessageId === 'string' && previousMessageId.length > 0
      const deliveredTargets =
        savedTargets ?? (hasPreviousSuccessfulDelivery ? Array.from(targetKeys).filter((target) => !qqBotTargetKeys.has(target)) : [])
      if (!savedTargets) {
        deliveryState[deliveryKey] = deliveredTargets
        deliveryStateChanged = true
      }
      const allTargetsDelivered = Array.from(targetKeys).every((target) => deliveredTargets.includes(target))
      if (typeof locked === 'string' && locked === version && allTargetsDelivered) continue
      await db.set(updateLockKey(channel), version)
    } catch {}
    versionChannels.set(version, [...(versionChannels.get(version) ?? []), channel])
  }
  if (versionChannels.size === 0) {
    if (deliveryStateChanged) await db.set(UPDATE_DELIVERED_KEY, deliveryState).catch(() => {})
    return true
  }
  if (deliveryStateChanged) await db.set(UPDATE_DELIVERED_KEY, deliveryState).catch(() => {})

  // 引用回复推送图「更新」时的安装目标：多渠道同时待推送时取 semver 最大者
  const installTarget = [...versionChannels.keys()].sort((a, b) => (isSemverGreater(b, a) ? 1 : -1))[0]

  // 金丝雀用户：stable/beta/rc 发布的是同一条 main 的快照，stable 转正条目还全量
  // 归纳了整条版本线 —— 逐渠道各推一张图会把同一批变更重复多遍。只渲染 semver 最大
  // 的待推送版本（其变更日志覆盖其余渠道内容）；各渠道锁已按版本写好，不会被重推
  const rendered = installedIsCanary && versionChannels.size > 1 ? [installTarget] : [...versionChannels.keys()]
  const previousReplyState = await readUpdateReplyState()
  const replyState: UpdateReplyState =
    previousReplyState?.version === installTarget ? previousReplyState : { version: installTarget, ids: [] }

  // 分组渲染：每个 Bot 渲染一次；多个渠道同时有待推送版本时逐版本拼接
  const botToImage = new Map<string, Array<ReturnType<typeof segment.image> | ReturnType<typeof segment.text>>>()
  for (const item of botItems) {
    // 仅在该 Bot 存在主人匹配时渲染
    const hasOwners = Array.from(masterToBot.entries()).some(([, b]) => b.account.selfId === item.bot.account.selfId)
    if (!hasOwners) continue
    // 推送文本标注渠道与版本：多渠道订阅时不用点开图片即可区分是哪条渠道的更新
    const describe = (version: string): string => {
      const labels = (versionChannels.get(version) ?? []).map((c) => UPDATE_CHANNEL_LABELS[c] ?? c).join('/')
      return labels ? `${labels} ${version}` : version
    }
    const elements: Array<ReturnType<typeof segment.image> | ReturnType<typeof segment.text>> = [
      segment.text(`karin-plugin-kkk 更新提醒 · ${rendered.map(describe).join(' / ')}`)
    ]
    for (const version of rendered) {
      const img = await getChangelogImage({ bot: item.bot } as Message, {
        localVersion: Root.pluginVersion,
        remoteVersion: version,
        Tip: true
      })
      if (img && img.length > 0) elements.push(...img)
    }
    if (elements.length > 1) botToImage.set(item.bot.account.selfId, elements)
  }

  // 依次私聊尚未收到当前提醒的主人
  let storedMsgId: string | undefined
  for (const owner of masters) {
    const bot = masterToBot.get(owner)
    if (!bot) continue
    const target = updateTargetKey(owner, bot.account.selfId)
    const needsDelivery = Array.from(versionChannels.entries()).some(([version, channelList]) =>
      channelList.some((channel) => !(deliveryState[updateDeliveryKey(channel, version)] ?? []).includes(target))
    )
    if (!needsDelivery) continue
    const elements = botToImage.get(bot.account.selfId)
    if (!elements) continue
    try {
      const msg = await karin.sendMaster(bot.account.selfId, owner, elements)
      if (!msg?.messageId) {
        logger.error(`发送更新提醒给主人失败 (via ${bot.account.selfId})，适配器未返回消息 ID`)
        continue
      }
      replyState.ids = [...new Set([...replyState.ids, ...getUpdateNoticeReplyIds(msg)])]
      await db.set(UPDATE_REPLY_IDS_KEY, replyState)
      await db.set(UPDATE_PUSHED_KEY, installTarget)
      if (!storedMsgId) {
        storedMsgId = msg.messageId
        await db.set(UPDATE_MSGID_KEY, storedMsgId)
      }
      for (const [version, channelList] of versionChannels.entries()) {
        for (const channel of channelList) {
          const key = updateDeliveryKey(channel, version)
          const deliveredTargets = new Set(deliveryState[key] ?? [])
          deliveredTargets.add(target)
          deliveryState[key] = [...deliveredTargets]
        }
      }
      await db.set(UPDATE_DELIVERED_KEY, deliveryState).catch(() => {})
    } catch (error) {
      logger.error('发送更新提醒给主人失败 (via ' + bot.account.selfId + '): ' + error)
    }
  }
  return true
}

const handleUpdateHook = wrapWithErrorHandler(
  async (e: Message) => {
    // 引用回复推送图：直接安装推送时记录的版本 —— 框架 checkPkgUpdate 即便支持
    // tag 也覆盖不了金丝雀安装（semver 的 ASCII 序恒判「无更新」），且回复图
    // 对应的具体版本以推送时的记录为准
    const replyState = await readUpdateReplyState()
    const pushedVersion = replyState?.version ?? (await db.get(UPDATE_PUSHED_KEY))
    if (typeof pushedVersion === 'string' && pushedVersion) {
      await installAndRestart(e, pushedVersion)
      return
    }
    e.reply('开始更新 karin-plugin-kkk ...', { reply: true })
    const upd = await checkPkgUpdate(Root.pluginName, { compare: 'semver' })
    if (upd.status === 'yes') {
      const result = await updatePkg(Root.pluginName)
      if (result.status === 'ok') {
        const msgResult = await e.reply(`${Root.pluginName} 更新成功！\n${result.local} -> ${result.remote}\n开始执行重启......`)
        if (msgResult.messageId) {
          try {
            await db.del(UPDATE_MSGID_KEY)
            await db.del(UPDATE_PUSHED_KEY)
            await db.del(UPDATE_REPLY_IDS_KEY)
            await db.del(UPDATE_DELIVERED_KEY)
            for (const ch of UPDATE_CHANNELS) {
              await db.del(updateLockKey(ch))
            }
          } catch {}
        }
        await restart(e.selfId, e.contact, msgResult.messageId)
      } else {
        e.reply(`${Root.pluginName} 更新失败: ${result.data ?? '更新执行失败'}`)
      }
    } else if (upd.status === 'no') {
      e.reply('未检测到可更新版本。')
    } else {
      e.reply(`${Root.pluginName} 更新失败: ${upd.error?.message ?? String(upd.error)}`)
    }
  },
  {
    businessName: '更新Hook'
  }
)

export const kkkUpdate = hooks.message.friend(
  async (e, next) => {
    if (e.msg.includes('更新') && e.replyId) {
      const [msgId, replyState] = await Promise.all([db.get(UPDATE_MSGID_KEY).catch(() => undefined), readUpdateReplyState()])
      const replyMatches = replyState ? replyState.ids.includes(e.replyId) : await matchesLegacyUpdateReply(e, msgId)
      if (replyMatches) await handleUpdateHook(e)
    }
    next()
  },
  { priority: 100 }
)

/** 解析 #kkk更新 的可选参数：缺省/stable=正式版，beta/rc=渠道 tag，其余识别为版本号 */
const parseUpdateArg = (
  arg?: string
): { type: 'latest' } | { type: 'tag'; tag: 'beta' | 'rc' } | { type: 'version'; version: string } | { type: 'unknown' } => {
  if (!arg) return { type: 'latest' }
  if (arg === 'stable' || arg === 'latest') return { type: 'latest' }
  if (arg === 'beta' || arg === 'rc') return { type: 'tag', tag: arg }
  if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(arg)) return { type: 'version', version: arg }
  return { type: 'unknown' }
}

/** 解析目标版本号：latest / 渠道 tag 取对应 dist-tag，指定版本号校验存在性 */
const resolveUpdateTarget = async (
  parsed: ReturnType<typeof parseUpdateArg>
): Promise<{ version: string; tag: string } | { error: string }> => {
  if (parsed.type === 'latest') {
    const version = await getRemotePkgVersion(Root.pluginName).catch(() => '')
    return version ? { version, tag: 'latest' } : { error: '获取远程版本失败' }
  }
  if (parsed.type === 'tag') {
    const version = await getRemotePkgVersion(Root.pluginName, parsed.tag).catch(() => '')
    return version ? { version, tag: parsed.tag } : { error: `渠道 ${parsed.tag} 暂无可用版本` }
  }
  if (parsed.type === 'version') {
    // 校验该版本在 registry 上存在
    const { status, stdout } = await exec(`npm view ${Root.pluginName}@${parsed.version} version`)
    const found = status ? stdout.toString().trim() : ''
    return found ? { version: found, tag: '' } : { error: `版本 ${parsed.version} 不存在` }
  }
  return { error: '未识别的渠道或版本' }
}

/** 安装指定版本并重启（含降级；调用前必须已完成二次确认） */
const installAndRestart = async (e: Message, version: string) => {
  await e.reply(`开始更新 karin-plugin-kkk → ${version} ......`, { reply: true })
  const { error } = await exec(`pnpm up ${Root.pluginName}@${version}`)
  if (error) {
    e.reply(`${Root.pluginName} 更新失败: ${error}`, { reply: true })
    return
  }
  const installed = await getPkgVersion(Root.pluginName)
  if (installed !== version) {
    e.reply(`更新失败：安装后版本为 ${installed}，预期 ${version}。可尝试手动执行 pnpm up ${Root.pluginName}@${version}`, { reply: true })
    return
  }
  const msgResult = await e.reply(`${Root.pluginName} 更新成功！→ ${version}\n开始执行重启......`)
  if (msgResult.messageId) {
    try {
      await db.del(UPDATE_MSGID_KEY)
      await db.del(UPDATE_PUSHED_KEY)
      await db.del(UPDATE_REPLY_IDS_KEY)
      await db.del(UPDATE_DELIVERED_KEY)
      for (const ch of UPDATE_CHANNELS) {
        await db.del(updateLockKey(ch))
      }
    } catch {}
  }
  await restart(e.selfId, e.contact, msgResult.messageId)
}

/** pkg.pr.new 仓库（金丝雀数据源，只跟踪 main 分支构建） */
const PKG_PR_NEW_REPO = 'ikenxuan/karin-plugin-kkk'

/** 拉取 pkg.pr.new 上 main 分支的最新金丝雀构建（失败返回 null，由调用方降级展示） */
interface CanaryNode {
  sha: string
  message: string
}

interface CanaryInfo {
  channel: UpdateChannelInfo
  mainCommitHash: string
  nodes: CanaryNode[]
}

/** 拉取 pkg.pr.new 的发布历史与 main 分支最新构建（失败返回 null，由调用方降级展示） */
const fetchCanaryInfo = async (): Promise<CanaryInfo | null> => {
  try {
    const [owner, repo] = PKG_PR_NEW_REPO.split('/')
    const res = await axios.get(`https://pkg.pr.new/api/repo/commits?owner=${owner}&repo=${repo}`, { timeout: 10000 })
    const nodes = res.data?.target?.history?.nodes as
      | Array<{
          branch?: string | null
          oid?: string
          abbreviatedOid?: string
          authoredDate?: string
          message?: string
          statusCheckRollup?: { contexts?: { nodes?: Array<{ packages?: Array<{ installUrl?: string }> }> } }
        }>
      | undefined
    if (!Array.isArray(nodes)) return null

    const history: CanaryNode[] = nodes.map((n) => ({
      sha: n.oid ?? n.abbreviatedOid ?? '',
      message: n.message ?? ''
    }))

    const mainNode = nodes.find(
      (n) => n.branch === 'main' && n.statusCheckRollup?.contexts?.nodes?.some((c) => c.packages?.some((pkg) => pkg.installUrl))
    )
    const pkg = mainNode?.statusCheckRollup?.contexts?.nodes?.flatMap((c) => c.packages ?? []).find((p) => p.installUrl)
    if (!mainNode?.abbreviatedOid || !pkg?.installUrl) return null

    return {
      channel: {
        label: '金丝雀',
        tag: 'pkg.pr.new · main',
        status: 'canary',
        version: mainNode.abbreviatedOid.slice(0, 7),
        installCommand: `pnpm add ${pkg.installUrl} -w`,
        publishedAt: mainNode.authoredDate
      },
      mainCommitHash: mainNode.oid ?? mainNode.abbreviatedOid,
      nodes: history
    }
  } catch {
    return null
  }
}

const commitComparisonCache = new Map<string, { status?: CommitComparisonStatus; expiresAt: number }>()
const isCommitHash = (hash?: string): hash is string => Boolean(hash && /^[a-f\d]{7,40}$/i.test(hash))

const compareCommits = async (baseCommit: string, headCommit: string): Promise<CommitComparisonStatus | undefined> => {
  if (!/^[a-f\d]{40}$/i.test(baseCommit) || !/^[a-f\d]{40}$/i.test(headCommit)) return undefined

  const cacheKey = `${baseCommit.toLowerCase()}...${headCommit.toLowerCase()}`
  const cached = commitComparisonCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.status

  try {
    const [owner, repo] = PKG_PR_NEW_REPO.split('/')
    const url = `https://api.github.com/repos/${owner}/${repo}/compare/${baseCommit}...${headCommit}`
    const res = await axios.get(url, {
      timeout: 10000,
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': Root.pluginName }
    })
    const status = res.data?.status as CommitComparisonStatus | undefined
    if (status !== 'ahead' && status !== 'behind' && status !== 'identical' && status !== 'diverged') {
      commitComparisonCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000 })
      return undefined
    }

    commitComparisonCache.set(cacheKey, { status, expiresAt: Date.now() + 60 * 60 * 1000 })
    return status
  } catch {
    commitComparisonCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000 })
    return undefined
  }
}

const resolveUpdateVersionStatus = async ({
  installedVersion,
  remoteVersion,
  installedCommitHash,
  installedAncestorHashes,
  installedHistoryComplete,
  remoteCommitHash,
  releaseNodes
}: {
  installedVersion: string
  remoteVersion: string
  installedCommitHash?: string
  installedAncestorHashes?: readonly string[]
  installedHistoryComplete?: boolean
  remoteCommitHash?: string
  releaseNodes?: readonly CanaryNode[]
}): Promise<UpdateVersionStatus> => {
  const comparison = { installedVersion, remoteVersion, installedCommitHash, installedAncestorHashes, installedHistoryComplete }
  const historyStatus = getUpdateVersionStatus({ ...comparison, remoteCommitHash })
  if (historyStatus !== 'unknown' || parseReleaseChannel(installedVersion) !== 'Canary') return historyStatus

  const remoteMetadata = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(remoteVersion) ? await getRemoteBuildMetadata(remoteVersion) : null
  const versionPattern = new RegExp(`(?:^|[^0-9A-Za-z.+-])v?${remoteVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^0-9A-Za-z.+-])`)
  const releaseCommitHash = releaseNodes?.find((node) => versionPattern.test(node.message))?.sha
  const resolvedRemoteCommitHash = isCommitHash(remoteCommitHash)
    ? remoteCommitHash
    : isCommitHash(remoteMetadata?.commitHash)
      ? remoteMetadata.commitHash
      : isCommitHash(releaseCommitHash)
        ? releaseCommitHash
        : undefined
  const remoteHistory = {
    remoteCommitHash: resolvedRemoteCommitHash,
    remoteAncestorHashes: remoteMetadata?.ancestorHashes,
    remoteHistoryComplete: remoteMetadata?.historyComplete
  }
  const metadataStatus = getUpdateVersionStatus({ ...comparison, ...remoteHistory })
  if (metadataStatus !== 'unknown') return metadataStatus

  if (!installedCommitHash || !resolvedRemoteCommitHash) return 'unknown'
  // Compare 的 base 是目标版本，head 是本机版本；behind 表示本机提交落后于目标。
  const commitComparison = await compareCommits(resolvedRemoteCommitHash, installedCommitHash)
  return getUpdateVersionStatus({ ...comparison, ...remoteHistory, commitComparison })
}

/** 渲染 #kkk更新 用法面板（含各渠道可用版本） */
const getUpdateHelpImage = async (e: Message) => {
  // 单次查询全部 dist-tags：既能拿到各渠道版本，也能区分「渠道不存在」与「查询失败」
  const { status, stdout } = await exec(`npm view ${Root.pluginName} dist-tags --json`)
  let distTags: Record<string, string> = {}
  if (status) {
    try {
      distTags = JSON.parse(stdout.toString())
    } catch {}
  }

  // 金丝雀：pkg.pr.new 发布历史（含 main 构建的提交），失败降级为 error 行
  const canaryInfo = await fetchCanaryInfo()

  // 金丝雀用户的提交关系比较基准：本机构建完整 commit SHA
  const build = getBuildMetadata()

  // 渠道按稳定度排序：rc 最接近正式版，排在 beta 之前
  const channels: UpdateHelpData['channels'] = await Promise.all(
    [
      { label: '正式版', tag: 'latest', command: '#kkk更新' },
      { label: '预览版', tag: 'rc', command: '#kkk更新rc' },
      { label: '测试版', tag: 'beta', command: '#kkk更新beta' }
    ].map(async (def) => {
      if (!status) return { ...def, status: 'error' as const }
      const version = distTags[def.tag]
      if (!version) return { ...def, status: 'missing' as const }

      const updateState = await resolveUpdateVersionStatus({
        installedVersion: Root.pluginVersion,
        remoteVersion: version,
        installedCommitHash: build?.commitHash,
        installedAncestorHashes: build?.ancestorHashes,
        installedHistoryComplete: build?.historyComplete,
        releaseNodes: canaryInfo?.nodes
      })

      return {
        ...def,
        status: 'ok' as const,
        version,
        updateState,
        hasUpdate: updateState === 'update'
      }
    })
  )

  // 金丝雀行：最新 main 构建；金丝雀安装按提交关系判断是否有更新或分叉
  const canaryChannel = canaryInfo?.channel ?? { label: '金丝雀', tag: 'pkg.pr.new · main', status: 'error' as const }
  // 指纹比较归一化到 7 位：git rev-parse --short 在歧义时会扩展到 8 位，
  // 而 pkg.pr.new API 固定 7 位——不归一会出现同构建误判「有新构建」
  const installedShortCommitHash = build?.shortCommitHash ?? ''
  const installedSha = /^[a-f\d]{7,40}$/i.test(installedShortCommitHash) ? installedShortCommitHash.slice(0, 7) : ''
  // 金丝雀安装以完整提交 SHA 比较；其他渠道继续用构建指纹确认是否和 main 同构建
  if (canaryChannel.status === 'canary' && installedSha) {
    if (parseReleaseChannel(Root.pluginVersion) === 'Canary') {
      const latestMainCommit = canaryInfo?.mainCommitHash
      const updateState = latestMainCommit
        ? await resolveUpdateVersionStatus({
            installedVersion: Root.pluginVersion,
            remoteVersion: canaryChannel.version ?? '',
            installedCommitHash: build?.commitHash,
            installedAncestorHashes: build?.ancestorHashes,
            installedHistoryComplete: build?.historyComplete,
            remoteCommitHash: latestMainCommit,
            releaseNodes: canaryInfo?.nodes
          })
        : 'unknown'
      canaryChannel.updateState = updateState
      canaryChannel.hasUpdate = updateState === 'update'
    } else {
      canaryChannel.hasUpdate = installedSha !== canaryChannel.version
    }
  }
  channels.push(canaryChannel)

  const data: UpdateHelpData = {
    currentVersion: Root.pluginVersion,
    currentChannel: RELEASE_CHANNEL_LABEL[parseReleaseChannel(Root.pluginVersion)],
    channels
  }
  return await Render(e, 'other/updateHelp', data)
}

const handleKkkUpdate = wrapWithErrorHandler(
  async (e: Message) => {
    const arg = /^#?kkk更新(?:\s*(\S+))?$/.exec(e.msg)?.[1]
    const parsed = parseUpdateArg(arg)
    if (parsed.type === 'unknown') {
      const img = await getUpdateHelpImage(e).catch(() => null)
      if (img && img.length > 0) {
        e.reply(img, { reply: true })
      } else {
        e.reply('渲染更新面板失败。用法：#kkk更新 | #kkk更新beta | #kkk更新rc | #kkk更新<版本号>', { reply: true })
      }
      return
    }

    const resolved = await resolveUpdateTarget(parsed)
    if ('error' in resolved) {
      e.reply(resolved.error, { reply: true })
      return
    }
    const { version: remote } = resolved
    const local = Root.pluginVersion

    if (remote === local) {
      e.reply(`当前已是该版本：${local}`, { reply: true })
      return
    }

    const build = getBuildMetadata()
    const installedIsCanary = parseReleaseChannel(local) === 'Canary'
    const canaryInfo = installedIsCanary ? await fetchCanaryInfo() : null
    const updateStatus = await resolveUpdateVersionStatus({
      installedVersion: local,
      remoteVersion: remote,
      installedCommitHash: build?.commitHash,
      installedAncestorHashes: build?.ancestorHashes,
      installedHistoryComplete: build?.historyComplete,
      releaseNodes: canaryInfo?.nodes
    })

    if (updateStatus !== 'update') {
      const reason =
        updateStatus === 'diverged'
          ? '目标版本与当前金丝雀构建来自不同提交分支，切换后当前分支独有的改动可能丢失。'
          : updateStatus === 'unknown'
            ? '无法确认目标版本与当前构建的提交关系，切换后当前构建独有的改动可能丢失。'
            : installedIsCanary
              ? '目标版本已包含在当前金丝雀构建的提交历史中，继续安装会回退到较早的版本。'
              : '目标版本低于当前安装版本，继续安装会回退到较早的版本。'
      e.reply(
        [`⚠️ 需要确认版本切换：当前 ${local} → 目标 ${remote}`, reason, '回复「确认」继续，回复其他内容放弃（2 分钟内有效）。'].join('\n'),
        { reply: true }
      )
      const confirmCtx = await karin.ctx(e, { time: 120, reply: true, throwOnTimeout: false })
      if (!confirmCtx) return
      if (confirmCtx.msg.trim() !== '确认') {
        e.reply('已放弃版本切换。', { reply: true })
        return
      }
      await installAndRestart(e, remote)
      return
    }

    const ChangeLogImg = await getChangelogImage(e, {
      localVersion: local,
      remoteVersion: remote,
      Tip: false,
      isRemote: true
    })
    if (ChangeLogImg) {
      e.reply([segment.text(`${Root.pluginName} 的更新日志：`), ...ChangeLogImg], { reply: true })
    } else {
      e.reply('获取更新日志失败，更新进程继续......', { reply: true })
    }

    await installAndRestart(e, remote)
  },
  {
    businessName: 'KKK更新'
  }
)

export const kkkUpdateCommand = karin.command(/^#?kkk更新(?:\s*(\S+))?$/, handleKkkUpdate, { name: 'kkk-更新', perm: 'master' })

export const kkkUpdateTest =
  process.env.NODE_ENV === 'development' &&
  karin.command(
    'test',
    async (_e: Message, next) => {
      await db.del(UPDATE_MSGID_KEY)
      await db.del(UPDATE_PUSHED_KEY)
      await db.del(UPDATE_REPLY_IDS_KEY)
      await db.del(UPDATE_DELIVERED_KEY)
      for (const ch of UPDATE_CHANNELS) {
        await db.del(updateLockKey(ch))
      }
      await Handler()
      next()
    },
    { name: 'kkk-更新检测-测试' }
  )

export const update = karin.task('kkk-更新检测', '*/3 * * * *', Handler, {
  name: 'kkk-更新检测',
  log: false
})
