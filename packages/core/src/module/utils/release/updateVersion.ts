import { parseReleaseChannel } from '../release/releaseChannel'
import { isSemverGreater } from './semver'

export type UpdateVersionStatus = 'update' | 'current' | 'diverged' | 'unknown'
export type CommitComparisonStatus = 'ahead' | 'behind' | 'identical' | 'diverged'

const isCommitHash = (hash?: string): hash is string => Boolean(hash && /^[a-f\d]{7,40}$/i.test(hash))

const includesCommit = (hashes: readonly string[] | undefined, targetHash: string): boolean => {
  if (!hashes) return false

  const matches = hashes.filter((hash) => {
    const candidate = hash.toLowerCase()
    return candidate === targetHash || candidate.startsWith(targetHash) || targetHash.startsWith(candidate)
  })

  return matches.length === 1
}

/** 比较已发布版本与当前安装版本，金丝雀版本按提交关系判断。 */
export const getUpdateVersionStatus = ({
  installedVersion,
  remoteVersion,
  installedCommitHash,
  remoteCommitHash,
  installedAncestorHashes,
  remoteAncestorHashes,
  installedHistoryComplete,
  remoteHistoryComplete,
  commitComparison
}: {
  installedVersion: string
  remoteVersion: string
  installedCommitHash?: string
  remoteCommitHash?: string
  installedAncestorHashes?: readonly string[]
  remoteAncestorHashes?: readonly string[]
  installedHistoryComplete?: boolean
  remoteHistoryComplete?: boolean
  commitComparison?: CommitComparisonStatus
}): UpdateVersionStatus => {
  if (parseReleaseChannel(installedVersion) !== 'Canary') {
    return isSemverGreater(remoteVersion, installedVersion) ? 'update' : 'current'
  }

  const installedHash = isCommitHash(installedCommitHash)
    ? installedCommitHash.toLowerCase()
    : /-canary\.[^.]+\.([a-f\d]{7,40})$/i.exec(installedVersion)?.[1].toLowerCase()
  const remoteHash = isCommitHash(remoteCommitHash) ? remoteCommitHash.toLowerCase() : undefined

  if (
    installedHash &&
    remoteHash &&
    (installedHash === remoteHash || installedHash.startsWith(remoteHash) || remoteHash.startsWith(installedHash))
  ) {
    return 'current'
  }

  if (remoteHash && includesCommit(installedAncestorHashes, remoteHash)) return 'current'
  if (installedHash && includesCommit(remoteAncestorHashes, installedHash)) return 'update'

  if (installedHash && remoteHash && installedHistoryComplete && remoteHistoryComplete && installedAncestorHashes && remoteAncestorHashes) {
    return 'diverged'
  }

  // Compare 的 base 是目标版本，head 是本机版本。
  if (commitComparison === 'behind') return 'update'
  if (commitComparison === 'ahead' || commitComparison === 'identical') return 'current'
  if (commitComparison === 'diverged') return 'diverged'

  return 'unknown'
}
