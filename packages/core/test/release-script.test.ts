import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const releaseScript = resolve(repoRoot, 'scripts/release.ts')

describe('release script', () => {
  it('runs the dry preview on the supported Node/tsx ESM loader', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', releaseScript, '--dry', '--to', '999.0.0'], {
      cwd: repoRoot,
      encoding: 'utf8'
    })

    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('🧪 dry 结束，未写入任何文件')
  })
})
