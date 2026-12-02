import { parseReleaseChannel } from '../release/releaseChannel'
import { isSemverGreater } from './semver'

export interface UpdateReleaseNode {
  time: number
  message: string
}

/** 比较远程版本与本地安装版本，金丝雀安装优先按发布节点时间线判断。 */
export const isUpdateVersionNewer = ({
  installedVersion,
  remoteVersion,
  installedBuildTimestamp,
  releaseNodes
}: {
  installedVersion: string
  remoteVersion: string
  installedBuildTimestamp?: number
  releaseNodes?: readonly UpdateReleaseNode[]
}): boolean => {
  if (parseReleaseChannel(installedVersion) === 'Canary' && installedBuildTimestamp !== undefined) {
    const releaseNode = releaseNodes?.find((node) => node.message.includes(remoteVersion))
    if (releaseNode) return releaseNode.time > installedBuildTimestamp
  }

  return isSemverGreater(remoteVersion, installedVersion)
}
