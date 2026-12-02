import { describe, expect, it } from 'vitest'

import { isUpdateVersionNewer } from '@/module/utils/release/updateVersion'

describe('isUpdateVersionNewer', () => {
  it('treats a later beta release as an update to an earlier canary build', () => {
    const installedBuildTimestamp = Date.parse('2026-11-30T20:49:58.459Z')
    const releaseNodes = [{ time: Date.parse('2026-11-30T20:55:23.902Z'), message: 'chore: release v2.46.0-beta.3' }]

    expect(
      isUpdateVersionNewer({
        installedVersion: '2.46.0-canary.1676.a873283',
        remoteVersion: '2.46.0-beta.3',
        installedBuildTimestamp,
        releaseNodes
      })
    ).toBe(true)
  })

  it('treats a matching release older than the installed canary build as a downgrade', () => {
    const installedBuildTimestamp = Date.parse('2026-11-30T20:55:23.902Z')
    const releaseNodes = [{ time: Date.parse('2026-11-30T20:49:58.459Z'), message: 'chore: release v2.46.0' }]

    expect(
      isUpdateVersionNewer({
        installedVersion: '2.46.0-canary.1676.a873283',
        remoteVersion: '2.46.0',
        installedBuildTimestamp,
        releaseNodes
      })
    ).toBe(false)
  })

  it('preserves SemVer comparison for non-canary installs and canary installs without build metadata', () => {
    expect(
      isUpdateVersionNewer({
        installedVersion: '2.46.0-beta.2',
        remoteVersion: '2.46.0-beta.3'
      })
    ).toBe(true)

    expect(
      isUpdateVersionNewer({
        installedVersion: '2.46.0-canary.1676.a873283',
        remoteVersion: '2.46.0'
      })
    ).toBe(true)
  })

  it('falls back to SemVer when the matching canary release node is unavailable', () => {
    expect(
      isUpdateVersionNewer({
        installedVersion: '2.46.0-canary.1676.a873283',
        remoteVersion: '2.46.0-beta.3',
        installedBuildTimestamp: Date.parse('2026-11-30T20:49:58.459Z'),
        releaseNodes: []
      })
    ).toBe(false)
  })
})
