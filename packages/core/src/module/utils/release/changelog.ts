import fs from 'node:fs'

import type { ChangelogData } from '@template/template/other/changelog/components/types'
import { Message, parseChangelog, range } from 'node-karin'
import axios from 'node-karin/axios'

import { baseHeaders } from '@/module/utils/Network'
import { Render } from '@/module/utils/Render'
import { Root } from '@/root'

import { formatBuildTime, getBuildMetadata } from '../runtime/build-metadata'
import { parseReleaseChannel, RELEASE_CHANNEL_LABEL } from './releaseChannel'
import { isSemverGreater } from './semver'

/**
 * 规范化为 x.x.x（剔除 v 前缀、预发布、构建标识）
 * @param v 版本字符串
 * @returns 核心版本字符串
 */
const versionCore = (v: string): string => {
  v = v.trim()
  if (v.startsWith('v') || v.startsWith('V')) v = v.slice(1)
  const [preBuild] = v.split('+', 2)
  const [core] = preBuild.split('-', 2)
  return core
}

const getLagVersionCount = (changelog: string, localVersion: string, remoteVersion: string): number => {
  const local = versionCore(localVersion)
  const remote = versionCore(remoteVersion)

  if (!local || !remote || !isSemverGreater(remote, local)) return 0

  const versions = Object.keys(parseChangelog(changelog)).map(versionCore).filter(Boolean)

  const uniqueVersions = [...new Set(versions)]
  return uniqueVersions.filter((version) => {
    const afterLocal = isSemverGreater(version, local)
    const notAfterRemote = !isSemverGreater(version, remote)
    return afterLocal && notAfterRemote
  }).length
}

/**
 * 金丝雀用户的 range 起点解析：semver 的 ASCII 序（beta < canary）无法表达
 * 「发布晚于本机构建」——改按 pkg.pr.new 发布历史的时间线，取本机构建时间
 * 之前的最后一个发布版本作为 range 起点。失败返回 undefined（回退 semver）。
 */
const resolveCanaryRangeStart = async (buildTimestamp?: number): Promise<string | undefined> => {
  if (!buildTimestamp) return undefined
  try {
    const res = await axios.get('https://pkg.pr.new/api/repo/commits?owner=ikenxuan&repo=karin-plugin-kkk', { timeout: 10000 })
    const nodes = res.data?.target?.history?.nodes as Array<{ authoredDate?: string; message?: string }> | undefined
    if (!Array.isArray(nodes)) return undefined
    for (const n of nodes) {
      const t = n.authoredDate ? new Date(n.authoredDate).getTime() : 0
      const v = /v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(n.message ?? '')?.[1]
      if (t > 0 && t <= buildTimestamp && v) return v
    }
  } catch {}
  return undefined
}

/**
 * 获取远程构建元数据
 * @param version 远程版本号
 * @returns 构建元数据对象，如果获取失败则返回 null
 */
export const getRemoteBuildMetadata = async (
  version: string
): Promise<{ buildTime?: string; commitHash?: string; ancestorHashes?: string[]; historyComplete?: boolean } | null> => {
  const urls = [
    // 国内镜像（优先）
    `https://jsd.onmicrosoft.cn/npm/${Root.pluginName}@${version}/lib/build-metadata.json`,
    `https://npm.onmicrosoft.cn/${Root.pluginName}@${version}/lib/build-metadata.json`,
    // 海外源
    `https://cdn.jsdelivr.net/npm/${Root.pluginName}@${version}/lib/build-metadata.json`,
    `https://fastly.jsdelivr.net/npm/${Root.pluginName}@${version}/lib/build-metadata.json`,
    `https://unpkg.com/${Root.pluginName}@${version}/lib/build-metadata.json`
  ]

  const requests = urls.map((url) =>
    axios.get(url, { timeout: 10000, headers: baseHeaders }).then((res) => {
      if (res.data && typeof res.data === 'object') {
        const metadata = res.data as {
          buildTime?: unknown
          commitHash?: unknown
          ancestorHashes?: unknown
          historyComplete?: unknown
        }
        return {
          buildTime: typeof metadata.buildTime === 'string' ? metadata.buildTime : undefined,
          commitHash: typeof metadata.commitHash === 'string' ? metadata.commitHash : undefined,
          ancestorHashes: Array.isArray(metadata.ancestorHashes)
            ? metadata.ancestorHashes.filter((hash): hash is string => typeof hash === 'string' && /^[a-f\d]{40}$/i.test(hash))
            : undefined,
          historyComplete: metadata.historyComplete === true
        }
      }
      throw new Error('Invalid metadata')
    })
  )

  try {
    const metadata = await Promise.any(requests)
    return metadata
  } catch {
    return null
  }
}

/**
 * 获取变更日志图片
 *
 * @param ctx - 渲染上下文，可传入消息事件或 Bot 实例
 * @param props - 获取变更日志图片选项
 * @param props.isRemote - 是否强制获取远程变更日志
 * @returns 变更日志图片元素数组（base64）
 */
export const getChangelogImage = async (ctx: Message, props: Omit<ChangelogData, 'markdown'> & { isRemote?: boolean }) => {
  let changelog = ''
  let buildTime: string | undefined
  let lagVersionCount = 0
  const event = 'bot' in (ctx as any) ? (ctx as Message) : ({ bot: ctx } as unknown as Message)

  if (props.Tip || props.isRemote) {
    const urls = [
      // 国内代理
      `https://jsd.onmicrosoft.cn/npm/${Root.pluginName}@${props.remoteVersion}/CHANGELOG.md`,
      `https://npm.onmicrosoft.cn/${Root.pluginName}@${props.remoteVersion}/CHANGELOG.md`,
      // 海外源
      `https://cdn.jsdelivr.net/npm/${Root.pluginName}@${props.remoteVersion}/CHANGELOG.md`,
      `https://fastly.jsdelivr.net/npm/${Root.pluginName}@${props.remoteVersion}/CHANGELOG.md`,
      `https://unpkg.com/${Root.pluginName}@${props.remoteVersion}/CHANGELOG.md`,
      // GitHub Raw 代理
      `https://gh.llkk.cc/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://j.1lin.dpdns.org/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://tvv.tw/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://git.yylx.win/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://gitproxy.127731.xyz/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://ghm.078465.xyz/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://ghfile.geekertao.top/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://github.tbedu.top/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://j.1win.ggff.net/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://ghm.078465.xyz/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://ghm.078465.xyz/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`,
      `https://jiashu.1win.eu.org/https://raw.githubusercontent.com/ikenxuan/karin-plugin-kkk/v${props.remoteVersion}/packages/core/CHANGELOG.md`
    ]

    // 并发竞速获取 CHANGELOG
    const requests = urls.map((url) =>
      axios.get(url, { timeout: 10000, headers: baseHeaders }).then((res) => {
        if (typeof res.data === 'string' && res.data.length > 0) {
          return res.data as string
        }
        throw new Error('Invalid changelog content')
      })
    )
    try {
      changelog = await Promise.any(requests)
    } catch {
      return null
    }
    if (!changelog) return null
    lagVersionCount = getLagVersionCount(changelog, props.localVersion, props.remoteVersion)

    // 获取远程构建元数据
    const remoteMeta = await getRemoteBuildMetadata(props.remoteVersion)
    if (remoteMeta?.buildTime) {
      buildTime = formatBuildTime(remoteMeta.buildTime)
    }

    // 金丝雀用户：range 起点按构建时间线解析（semver 的 ASCII 序对跨标识无意义）
    const rangeStart =
      parseReleaseChannel(props.localVersion) === 'Canary'
        ? ((await resolveCanaryRangeStart(getBuildMetadata()?.buildTimestamp)) ?? props.localVersion)
        : props.localVersion
    changelog = range({
      data: changelog,
      startVersion: rangeStart,
      endVersion: versionCore(props.remoteVersion),
      compare: 'semver'
    })
  } else {
    try {
      changelog = fs.readFileSync(Root.pluginPath + '/CHANGELOG.md', 'utf8')
      lagVersionCount = getLagVersionCount(changelog, props.localVersion, props.remoteVersion)
      // 金丝雀用户：range 起点按构建时间线解析
      const rangeStart =
        parseReleaseChannel(props.localVersion) === 'Canary'
          ? ((await resolveCanaryRangeStart(getBuildMetadata()?.buildTimestamp)) ?? props.localVersion)
          : props.localVersion
      changelog = range({
        data: changelog,
        startVersion: rangeStart,
        endVersion: versionCore(props.remoteVersion),
        compare: 'semver'
      })
    } catch {
      return null
    }

    // 获取本地构建元数据
    const localMeta = getBuildMetadata()
    if (localMeta?.buildTime) {
      buildTime = formatBuildTime(localMeta.buildTime)
    }
  }

  // 预发布版本小节加渠道角标（与 RELEASE_CHANNEL_LABEL 同口径）：beta=测试版，rc=预览版
  changelog = changelog.replace(
    /^(## \[\d+\.\d+\.\d+-(beta|rc)\.[^\]]+\][^\r\n]*)/gm,
    (_match: string, head: string, preid: string) => `${head} 「${preid === 'rc' ? '预览版' : '测试版'}」`
  )

  const targetChannel = parseReleaseChannel(props.remoteVersion)
  const img = await Render(event, 'other/changelog', {
    markdown: changelog,
    Tip: props.Tip,
    localVersion: props.localVersion,
    remoteVersion: props.remoteVersion,
    channelLabel: RELEASE_CHANNEL_LABEL[targetChannel],
    channel: targetChannel,
    lagVersionCount,
    buildTime,
    // diff 页从 npm registry 拉包解压对比（docs/lib/diff-client.ts）——金丝雀版本不发布
    // 到 npm，diff 链接对金丝雀用户不可用：不传 share_url，模板即不渲染二维码与 diff 引导
    share_url: targetChannel === 'Canary' ? undefined : `https://karin-plugin-kkk-docs.vercel.app/diff?old=${props.localVersion}&new=latest`
  })
  return img || null
}
