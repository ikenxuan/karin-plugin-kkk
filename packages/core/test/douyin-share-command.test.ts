import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { douyinAppApi, getAppCommandTrans, getAppShareSettings, mkdir, readFile, resetPersistedPatterns, setPersistedPatterns, writeFile } =
  vi.hoisted(() => {
    const getAppShareSettings = vi.fn()
    const getAppCommandTrans = vi.fn()
    const douyinAppApi = { shareSettings: getAppShareSettings, commandTrans: getAppCommandTrans, shareCarrierParse: vi.fn() }
    let persistedPatterns: string | undefined
    const readFile = vi.fn(async () => {
      if (persistedPatterns === undefined) {
        const error = Object.assign(new Error('missing'), { code: 'ENOENT' })
        throw error
      }
      return persistedPatterns
    })
    const writeFile = vi.fn(async (_path: string, data: string) => {
      persistedPatterns = data
    })
    const mkdir = vi.fn(async () => undefined)
    const resetPersistedPatterns = () => {
      persistedPatterns = undefined
    }
    const setPersistedPatterns = (data: string) => {
      persistedPatterns = data
    }

    return {
      douyinAppApi,
      getAppCommandTrans,
      getAppShareSettings,
      mkdir,
      readFile,
      resetPersistedPatterns,
      setPersistedPatterns,
      writeFile
    }
  })

vi.mock('node-karin/axios', () => ({
  default: {
    create: () => ({
      get: vi.fn().mockRejectedValue(new Error('直接 HTTP 请求在该测试中被禁止')),
      post: vi.fn().mockRejectedValue(new Error('直接 HTTP 请求在该测试中被禁止'))
    })
  }
}))
vi.mock('node:fs/promises', () => ({ default: { mkdir, readFile, writeFile } }))
vi.mock('node-karin/root', () => ({ karinPathBase: 'C:/karin/base', karinPathTemp: 'C:/karin/temp' }))
vi.mock('@/root', () => ({ Root: { pluginName: 'karin-plugin-kkk' } }))
vi.mock('@/module/utils/config/Config', () => ({
  Config: {
    amagi: { timeout: 1000, 'User-Agent': 'test-agent', cookies: {}, proxy: { switch: false } },
    laboratory: { douyinApp: { signUrl: '' } }
  }
}))
vi.mock('@/module/utils/amagi/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/module/utils/amagi/client')>()
  return {
    AmagiError: original.AmagiError,
    douyinAppApi
  }
})
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { AmagiError } from '@/module/utils/amagi/client'
import {
  extractDouyinShareCommand,
  getDouyinShareCommandPatterns,
  initializeDouyinShareCommandPatterns,
  resolveDouyinShareCommand
} from '@/platform/douyin/share/shareCommand'

const signerUrl = 'https://signer.example'
const ruleCachePath = join('C:/karin/base', 'karin-plugin-kkk', 'data', 'douyin-share-command-patterns.json')
const tokenPattern = String.raw`\^\^([0-9A-Za-z]{11,14})\^\^`
// 本机缓存命中规则的缩减样本：字符类中实际列了多字符备选项。
const cachedTokenPattern = '[ωω|ŠŠ|ǚǚ|爱|^^]([0-9a-zA-Z]{11,16})[ωω|ŠŠ|ǚǚ|爱|^^]'

const settingsResponse = (patterns: unknown, statusCode = 0) => ({
  success: true,
  data: { status_code: statusCode, command_patterns: patterns }
})
const failureMeta = {
  requestId: 'test-request',
  clientId: 'test-client',
  platform: 'douyin' as const,
  endpoint: 'douyin.appCommandTrans',
  durationMs: 1,
  attempts: 1
}
const appFailure = (message: string) =>
  new AmagiError({
    success: false,
    message,
    error: { kind: 'unavailable', code: 'APP_SIGNER_ERROR', message, retryable: false },
    meta: failureMeta
  })
const shareCarrierPlatformFailure = (platformCode: number) =>
  new AmagiError({
    success: false,
    message: `平台码 ${platformCode}`,
    error: {
      kind: 'unknown',
      code: 'PLATFORM_ERROR',
      message: `平台码 ${platformCode}`,
      retryable: false,
      platform: { code: platformCode },
      http: { status: 200 }
    },
    meta: { ...failureMeta, endpoint: 'douyin.appShareCarrierParse' }
  })

beforeEach(() => {
  vi.clearAllMocks()
  resetPersistedPatterns()
  getAppShareSettings.mockReset()
  getAppCommandTrans.mockReset()
  douyinAppApi.shareCarrierParse.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('extractDouyinShareCommand with APK command_patterns', () => {
  it('returns the capture of the first matching rule in server order', () => {
    const message = 'prefix ##AbCdEf123456## ^^eujdFxINxb9^^ suffix'
    const hashTokenPattern = '##([0-9A-Za-z]{11,14})##'

    expect(extractDouyinShareCommand(message, [tokenPattern, hashTokenPattern])).toBe('eujdFxINxb9')
    expect(extractDouyinShareCommand(message, [hashTokenPattern, tokenPattern])).toBe('AbCdEf123456')
  })

  it('skips an invalid server pattern and continues to the next configured pattern', () => {
    expect(extractDouyinShareCommand('xx ^^AbCdEf123456^^ yy', ['[', tokenPattern])).toBe('AbCdEf123456')
  })

  it('supports hexadecimal code point escapes in official rules and returns only the command body', () => {
    const pattern = String.raw`##([0-9a-zA-Z\x{4e00}-\x{9fa5}]{11,22})##`

    expect(extractDouyinShareCommand('前缀 ##中文测试口令内容示例字符## 后缀', [pattern])).toBe('中文测试口令内容示例字符')
  })

  it('supports uppercase Unicode escapes used by official emoji rules', () => {
    const pattern = String.raw`##([\U0001f601]{11,16})##`

    expect(extractDouyinShareCommand(`##${'😁'.repeat(11)}##`, [pattern])).toBe('😁'.repeat(11))
  })

  it('counts emoji as Unicode code points when applying official rule quantifiers', () => {
    const pattern = '##([😁😂]{11,16})##'

    expect(extractDouyinShareCommand(`##${'😁'.repeat(6)}##`, [pattern])).toBeUndefined()
    expect(extractDouyinShareCommand(`##${'😁'.repeat(11)}##`, [pattern])).toBe('😁'.repeat(11))
  })

  it('does not guess a code when no configured pattern matches', () => {
    expect(extractDouyinShareCommand('plain chat AbCdEf123456', [])).toBeUndefined()
    expect(extractDouyinShareCommand('plain chat AbCdEf123456', ['^(other)$'])).toBeUndefined()
  })

  it.each([
    { reason: 'has no capture group', pattern: String.raw`\^\^[0-9A-Za-z]{11,14}\^\^` },
    { reason: 'has an empty first capture', pattern: String.raw`\^\^()([0-9A-Za-z]{11,14})\^\^` },
    { reason: 'does not fill the first capture', pattern: String.raw`\^\^(X:)?([0-9A-Za-z]{11,14})\^\^` }
  ])('skips a matching rule that $reason', ({ pattern }) => {
    const message = 'prefix ^^eujdFxINxb9^^ suffix'

    expect(extractDouyinShareCommand(message, [pattern])).toBeUndefined()
    expect(extractDouyinShareCommand(message, [pattern, tokenPattern])).toBe('eujdFxINxb9')
  })

  it.each(['爱爱eujdFxINxb9爱爱', '^^^eujdFxINxb9^^^', '😄ǚǚeujdFxINxb9ŠŠ…'])('ignores surrounding symbols in %s', (message) => {
    expect(extractDouyinShareCommand(message, [cachedTokenPattern])).toBe('eujdFxINxb9')
  })

  it('keeps meaningful symbols and uses the first capture even when the rule has nested groups', () => {
    const structuredPattern = '§(€([0-9A-Za-z]{4})€([0-9A-Za-z]{7})€)★'

    expect(extractDouyinShareCommand('§€eujd€FxINxb9€★', [structuredPattern])).toBe('€eujd€FxINxb9€')
  })
})

describe('resolveDouyinShareCommand with an APK pattern match', () => {
  it('将规则提取的正文原样传给匿名接口并只请求一次', async () => {
    const command = extractDouyinShareCommand('share ^^eujdFxINxb9^^', [tokenPattern])
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/?item_id=7712002071218368953' } }
    })

    await expect(resolveDouyinShareCommand(command)).resolves.toBe('7712002071218368953')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'eujdFxINxb9' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('调用方传入外围字符时原样交给接口，不清理或改写', async () => {
    const input = '  ︽︽PXegNo5oouy3c9※※  '
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/?item_id=7712002071218368953' } }
    })

    await expect(resolveDouyinShareCommand(input)).resolves.toBe('7712002071218368953')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: input })
  })

  it('匿名接口失败时不尝试其他 carrier_type 或签名接口', async () => {
    const error = shareCarrierPlatformFailure(100002)
    douyinAppApi.shareCarrierParse.mockRejectedValue(error)

    await expect(resolveDouyinShareCommand('eujdFxINxb9')).rejects.toBe(error)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'eujdFxINxb9' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('没有从分享规则提取到正文时不请求解析接口', async () => {
    await expect(resolveDouyinShareCommand(undefined)).rejects.toThrow('规则未能提取')
    expect(douyinAppApi.shareCarrierParse).not.toHaveBeenCalled()
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })
})

describe('getDouyinShareCommandPatterns', () => {
  it('shares one rule cache for normalized base URL variants', async () => {
    getAppShareSettings.mockResolvedValue(settingsResponse(['base-url-rule']))
    await expect(getDouyinShareCommandPatterns('https://cache-base.signer.example')).resolves.toEqual(['base-url-rule'])
    await expect(getDouyinShareCommandPatterns('  https://CACHE-BASE.signer.example:443/  ')).resolves.toEqual(['base-url-rule'])
    expect(getAppShareSettings).toHaveBeenCalledOnce()
  })

  it('persists the canonical base URL without changing the signUrl cache field', async () => {
    getAppShareSettings.mockResolvedValue(settingsResponse(['canonical-rule']))
    await expect(initializeDouyinShareCommandPatterns(' https://WRITE-BASE.signer.example:443/ ')).resolves.toEqual(['canonical-rule'])
    expect(JSON.parse(writeFile.mock.calls[0][1])).toMatchObject({
      signUrl: 'https://write-base.signer.example',
      patterns: ['canonical-rule']
    })
  })

  it('restores a base URL cache with a trailing slash without requesting again', async () => {
    setPersistedPatterns(
      JSON.stringify({ signUrl: 'https://read-base.signer.example/', patterns: ['persisted-base'], expiresAt: Date.now() + 60000 })
    )
    getAppShareSettings.mockResolvedValue(settingsResponse(['network-rule']))
    await expect(getDouyinShareCommandPatterns('https://read-base.signer.example')).resolves.toEqual(['persisted-base'])
    expect(getAppShareSettings).not.toHaveBeenCalled()
  })

  it('applies failed-load cooldown to all equivalent base URL forms', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-21T12:00:00.000Z'))
    getAppShareSettings.mockRejectedValueOnce(appFailure('HTTP 503')).mockResolvedValueOnce(settingsResponse(['retried']))
    await expect(getDouyinShareCommandPatterns('https://retry-base.signer.example')).rejects.toThrow(/HTTP 503/)
    await expect(getDouyinShareCommandPatterns('https://RETRY-BASE.signer.example:443/')).resolves.toEqual([])
    expect(getAppShareSettings).toHaveBeenCalledOnce()
    vi.setSystemTime(new Date('2026-11-21T12:00:30.001Z'))
    await expect(getDouyinShareCommandPatterns('https://retry-base.signer.example/')).resolves.toEqual(['retried'])
    expect(getAppShareSettings).toHaveBeenCalledTimes(2)
  })

  it('loads APK share settings through the imported shared App API', async () => {
    const patterns = ['first-pattern', tokenPattern]
    getAppShareSettings.mockResolvedValue(settingsResponse(patterns))

    await expect(getDouyinShareCommandPatterns(signerUrl)).resolves.toEqual(patterns)

    expect(getAppShareSettings).toHaveBeenCalledOnce()
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('rejects signer URL path prefixes that Amagi cannot address', async () => {
    await expect(getDouyinShareCommandPatterns('https://signer.example/proxy/v1/app/sign')).rejects.toThrow(/路径前缀/)
    expect(getAppShareSettings).not.toHaveBeenCalled()
  })

  it('uses the shared App API for startup rules and anonymous parsing without calling commandTrans', async () => {
    getAppShareSettings.mockResolvedValue(settingsResponse(['rule']))
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/?item_id=9007199254740993' } }
    })

    const address = 'http://app-session.signer.example:8787'
    await expect(initializeDouyinShareCommandPatterns(address)).resolves.toEqual(['rule'])
    await expect(resolveDouyinShareCommand('test')).resolves.toBe('9007199254740993')
    expect(douyinAppApi.shareSettings).toHaveBeenCalledExactlyOnceWith()
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'test' })
    expect(douyinAppApi.commandTrans).not.toHaveBeenCalled()
  })

  it('rejects a non-zero settings status code', async () => {
    getAppShareSettings.mockResolvedValue(settingsResponse([], 1))

    await expect(getDouyinShareCommandPatterns('https://bad-status.signer.example')).rejects.toThrow()
  })

  it('rejects a settings response with non-string patterns', async () => {
    getAppShareSettings.mockResolvedValue(settingsResponse(['valid', 7]))

    await expect(getDouyinShareCommandPatterns('https://bad-patterns.signer.example')).rejects.toThrow(/command_patterns/)
  })

  it('caches successful patterns for one hour', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-20T12:00:00.000Z'))
    getAppShareSettings.mockResolvedValueOnce(settingsResponse(['first'])).mockResolvedValueOnce(settingsResponse(['second']))
    const cacheKey = 'https://ttl.signer.example'

    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['first'])
    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['first'])
    expect(getAppShareSettings).toHaveBeenCalledOnce()

    vi.setSystemTime(new Date('2026-11-20T13:00:00.001Z'))
    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['second'])
    expect(getAppShareSettings).toHaveBeenCalledTimes(2)
  })

  it('reads a valid cached pattern file from the plugin data directory without a network refresh', async () => {
    const cacheKey = 'https://persisted-read.signer.example'
    setPersistedPatterns(JSON.stringify({ signUrl: cacheKey, patterns: ['persisted-pattern'], expiresAt: Date.now() + 60000 }))

    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['persisted-pattern'])

    expect(readFile).toHaveBeenCalledWith(ruleCachePath, 'utf8')
    expect(getAppShareSettings).not.toHaveBeenCalled()
  })

  it('fetches once during initialization and persists the patterns under the plugin data directory', async () => {
    const cacheKey = 'https://startup-refresh.signer.example'
    getAppShareSettings.mockResolvedValue(settingsResponse(['startup-pattern']))

    await expect(initializeDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['startup-pattern'])

    expect(getAppShareSettings).toHaveBeenCalledOnce()
    expect(mkdir).toHaveBeenCalledWith(join('C:/karin/base', 'karin-plugin-kkk', 'data'), { recursive: true })
    expect(writeFile).toHaveBeenCalledOnce()
    expect(writeFile).toHaveBeenCalledWith(ruleCachePath, expect.any(String), 'utf8')
    expect(JSON.parse(writeFile.mock.calls[0][1])).toEqual(
      expect.objectContaining({ signUrl: cacheKey, patterns: ['startup-pattern'], expiresAt: expect.any(Number) })
    )
  })

  it('coalesces concurrent cache misses into one settings request', async () => {
    let releaseSettings!: (value: ReturnType<typeof settingsResponse>) => void
    getAppShareSettings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseSettings = resolve
        })
    )
    const cacheKey = 'https://concurrent.signer.example'
    const both = expect(Promise.all([getDouyinShareCommandPatterns(cacheKey), getDouyinShareCommandPatterns(cacheKey)])).resolves.toEqual([
      ['shared'],
      ['shared']
    ])

    await vi.waitFor(() => expect(getAppShareSettings).toHaveBeenCalledOnce())
    releaseSettings(settingsResponse(['shared']))

    await both
  })

  it('backs off after a failed load and retries after the cooldown', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-21T12:00:00.000Z'))
    getAppShareSettings.mockRejectedValueOnce(appFailure('HTTP 503')).mockResolvedValueOnce(settingsResponse(['retried']))
    const cacheKey = 'https://retry-backoff.signer.example'

    await expect(getDouyinShareCommandPatterns(cacheKey)).rejects.toThrow(/HTTP 503/)
    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual([])
    expect(getAppShareSettings).toHaveBeenCalledOnce()

    vi.setSystemTime(new Date('2026-11-21T12:00:30.001Z'))
    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['retried'])
    expect(getAppShareSettings).toHaveBeenCalledTimes(2)
  })

  it('keeps the last successful patterns available during refresh backoff', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-21T12:00:00.000Z'))
    getAppShareSettings.mockResolvedValueOnce(settingsResponse(['stale-but-valid'])).mockRejectedValueOnce(new Error('HTTP 503'))
    const cacheKey = 'https://stale-patterns.signer.example'

    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['stale-but-valid'])
    vi.setSystemTime(new Date('2026-11-21T13:00:00.001Z'))
    await expect(getDouyinShareCommandPatterns(cacheKey)).rejects.toThrow(/HTTP 503/)
    await expect(getDouyinShareCommandPatterns(cacheKey)).resolves.toEqual(['stale-but-valid'])
    expect(getAppShareSettings).toHaveBeenCalledTimes(2)
  })
})
