import { describe, expect, it } from 'vitest'

import { getUpdateVersionStatus } from '@/module/utils/release/updateVersion'

const installedCommit = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const rcCommit = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const prCommit = 'cccccccccccccccccccccccccccccccccccccccc'

describe('getUpdateVersionStatus', () => {
  it('keeps SemVer comparison for non-canary installs', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-beta.2',
        remoteVersion: '2.46.0-beta.3'
      })
    ).toBe('update')

    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-beta.3',
        remoteVersion: '2.46.0-beta.2'
      })
    ).toBe('current')
  })

  it('does not offer an older rc release to a canary whose history contains it', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.1234.aaaaaaaa',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: installedCommit,
        remoteCommitHash: rcCommit,
        installedAncestorHashes: [installedCommit, rcCommit],
        installedHistoryComplete: true
      })
    ).toBe('current')
  })

  it('offers a remote descendant as an update', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.1234.aaaaaaaa',
        remoteVersion: '2.46.0-rc.1',
        installedCommitHash: installedCommit,
        remoteCommitHash: prCommit,
        remoteAncestorHashes: [prCommit, installedCommit],
        remoteHistoryComplete: true
      })
    ).toBe('update')
  })

  it('marks unrelated complete histories as diverged', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.ccccccc',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: prCommit,
        remoteCommitHash: rcCommit,
        installedAncestorHashes: [prCommit],
        remoteAncestorHashes: [rcCommit],
        installedHistoryComplete: true,
        remoteHistoryComplete: true
      })
    ).toBe('diverged')
  })

  it('maps GitHub comparison status to update direction', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.aaaaaaaa',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: installedCommit,
        remoteCommitHash: rcCommit,
        commitComparison: 'behind'
      })
    ).toBe('update')

    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.aaaaaaaa',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: installedCommit,
        remoteCommitHash: rcCommit,
        commitComparison: 'ahead'
      })
    ).toBe('current')
  })

  it.each([
    ['identical', 'current'],
    ['diverged', 'diverged']
  ] as const)('maps GitHub comparison status %s to %s', (commitComparison, expected) => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.aaaaaaaa',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: installedCommit,
        remoteCommitHash: rcCommit,
        commitComparison
      })
    ).toBe(expected)
  })

  it('does not infer a relationship from incomplete history', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.ccccccc',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: prCommit,
        remoteCommitHash: rcCommit,
        installedAncestorHashes: [prCommit],
        remoteAncestorHashes: [rcCommit],
        installedHistoryComplete: false,
        remoteHistoryComplete: false
      })
    ).toBe('unknown')
  })

  it('does not infer update order when the commit relationship is unavailable', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.abcdef0',
        remoteVersion: '2.46.0-rc.0',
        installedCommitHash: 'unknown',
        remoteCommitHash: 'unknown'
      })
    ).toBe('unknown')
  })

  it('reads an abbreviated commit suffix from a canary version', () => {
    expect(
      getUpdateVersionStatus({
        installedVersion: '2.46.0-canary.pr42.aaaaaaaa',
        remoteVersion: '2.46.0-rc.0',
        remoteCommitHash: installedCommit
      })
    ).toBe('current')
  })
})
