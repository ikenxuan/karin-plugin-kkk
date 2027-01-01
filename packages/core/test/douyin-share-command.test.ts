import { join } from 'node:path'

import type { AmagiFailure } from '@ikenxuan/amagi'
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
// 既有成功会话 dy-share-settings-probe.json 的第 32 条规则，与 SDK share-input.test.ts 的 officialRule 一致。
// 外围是字符类，不是双符号 alternatives；只使用历史规则 fixture，不在线刷新 settings。
const officialTokenPattern =
  '[ωω|ÊÊ|ΨΨ|ΘΘ|ππ|ㄍㄍ|ΦΦ|ÑÑ|ŠŠ|▽▽|ÄÄ|ΔΔ|￠￠|ηη|Э|Ю|Я|д|ё|ζ|ξ|ǐ|爱|哈|喽|嗨|嗯|好|么|哒|吗|我|︽︽|∏∏|※※|➝➝|ǚǚ|бб|жж|ˇˇ|êê|йй|¥¥|^^]([0-9a-zA-Z]{11,16})[ωω|ÊÊ|ΨΨ|ΘΘ|ππ|ㄍㄍ|ΦΦ|ÑÑ|ŠŠ|▽▽|ÄÄ|ΔΔ|￠￠|ηη|Э|Ю|Я|д|ё|ζ|ξ|ǐ|爱|哈|喽|嗨|嗯|好|么|哒|吗|我|︽︽|∏∏|※※|➝➝|ǚǚ|бб|жж|ˇˇ|êê|йй|¥¥|^^]'
const liteCommentShareMessage =
  '1 X@X.pm 02/01 :1pm 复制打开抖音极速:/ 版，查看【样例甲】发布作品的评论：测试画面里有3个小图标一起转[黑脸]ǚǚMockCodeA01※※'
const commentShareMessage = '2:/ 02/02 X@z.zX :2pm 复制打开抖音，查看【乙号】发布作品的评论：示例二➝➝MockCodeB02^^'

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
const shareCarrierFailure = (error: Partial<AmagiFailure['error']> = {}) =>
  new AmagiError({
    success: false,
    message: 'test share carrier failure',
    error: {
      kind: 'parse',
      code: 'EMPTY_RESPONSE',
      message: 'empty response',
      retryable: false,
      http: { status: 200 },
      raw: '',
      ...error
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
  it.each([
    { message: liteCommentShareMessage, fragment: 'ǚMockCodeA01※', command: 'MockCodeA01' },
    { message: commentShareMessage, fragment: '➝MockCodeB02^', command: 'MockCodeB02' }
  ])('完整评论分享文案 $message 按官方字符类提取正文，不把单个装饰当正文', ({ message, fragment, command }) => {
    expect(new RegExp(officialTokenPattern, 'u').exec(message)?.[0]).toBe(fragment)
    expect(extractDouyinShareCommand(message, [officialTokenPattern])).toBe(command)
  })

  it('returns the capture of the first matching rule in server order', () => {
    const message = 'prefix ##AbCdEf123456## ^^MockCodeC03^^ suffix'
    const hashTokenPattern = '##([0-9A-Za-z]{11,14})##'

    expect(extractDouyinShareCommand(message, [tokenPattern, hashTokenPattern])).toBe('MockCodeC03')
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
    const message = 'prefix ^^MockCodeC03^^ suffix'

    expect(extractDouyinShareCommand(message, [pattern])).toBeUndefined()
    expect(extractDouyinShareCommand(message, [pattern, tokenPattern])).toBe('MockCodeC03')
  })

  it.each(['爱爱MockCodeC03爱爱', '^^^MockCodeC03^^^', '😄ǚǚMockCodeC03ŠŠ…'])('ignores surrounding symbols in %s', (message) => {
    expect(extractDouyinShareCommand(message, [cachedTokenPattern])).toBe('MockCodeC03')
  })

  it('keeps meaningful symbols and uses the first capture even when the rule has nested groups', () => {
    const structuredPattern = '§(€([0-9A-Za-z]{4})€([0-9A-Za-z]{7})€)★'

    expect(extractDouyinShareCommand('§€Mock€CodeC03€★', [structuredPattern])).toBe('€Mock€CodeC03€')
  })
})

describe('resolveDouyinShareCommand with an APK pattern match', () => {
  it('样例甲完整分享文案正确提取正文，保留 NOT_FOUND，不归因为口令失效或试其他候选', async () => {
    const command = extractDouyinShareCommand(liteCommentShareMessage, [officialTokenPattern])
    const error = shareCarrierFailure({ kind: 'not_found', code: 'NOT_FOUND', raw: undefined, platform: { code: 0 } })
    douyinAppApi.shareCarrierParse.mockRejectedValue(error)

    expect(command).toBe('MockCodeA01')
    await expect(resolveDouyinShareCommand(command)).rejects.toBe(error)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'MockCodeA01' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('乙号完整分享文案提取正文，返回合成 schema 路径作品 ID 而不是评论 ID', async () => {
    const command = extractDouyinShareCommand(commentShareMessage, [officialTokenPattern])
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: {
        status_code: 0,
        data: {
          schema: 'aweme://aweme/detail/1000000000000000201?cid=1000000000000000203&share_scene=multi_appid_comment_share'
        }
      }
    })

    expect(command).toBe('MockCodeB02')
    await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000201')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'MockCodeB02' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it.each([
    '4:/ 10/30 复制打开抖音，查看【测试作者】发布作品的评论：看这里➝➝FixtureCode01^^',
    '➝FixtureCode01^',
    JSON.stringify({
      status_code: 0,
      code_info: '➝FixtureCode01^',
      carrier_type: 3,
      share_scene: 'multi_appid_comment_share',
      schema_path: 'aweme://aweme/detail/1000000000000000101',
      aweme_id: '1000000000000000101',
      cid: '1000000000000000102'
    })
  ])('评论分享输入 %s 从平台 schema 路径提取作品 ID，而不是 query.cid', async (message) => {
    const command = extractDouyinShareCommand(message, ['[➝^]([0-9A-Za-z]{11,16})[➝^]'])
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: {
        status_code: 0,
        data: {
          schema:
            'aweme://aweme/detail/1000000000000000101?comment_list_tab=&cid=1000000000000000102&enter_from=comment_long_press&aweme_type=68&share_scene=multi_appid_comment_share',
          share_scene: 'multi_appid_comment_share'
        }
      }
    })

    expect(command).toBe('FixtureCode01')
    await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000101')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'FixtureCode01' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('JSON消息里的aweme_id、cid和schema_path不能覆盖平台兑换结果', async () => {
    const message = JSON.stringify({
      code_info: '➝FixtureCode01^',
      aweme_id: '1000000000000000001',
      cid: '1000000000000000002',
      schema_path: 'aweme://aweme/detail/1000000000000000001'
    })
    const command = extractDouyinShareCommand(message, ['[➝^]([0-9A-Za-z]{11,16})[➝^]'])
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000101?cid=1000000000000000102' } }
    })

    await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000101')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'FixtureCode01' })
  })

  it.each([
    'aweme://aweme/detail/9007199254740993',
    'aweme://aweme/detail/9007199254740993/?cid=1000000000000000007',
    'aweme://aweme/detail/9007199254740993?item_id=1000000000000000008&cid=1000000000000000007'
  ])('detail 路径 %s 保留完整十进制字符串，路径优先于 query ID', async (schema) => {
    douyinAppApi.shareCarrierParse.mockResolvedValue({ success: true, data: { status_code: 0, data: { schema } } })

    await expect(resolveDouyinShareCommand('command')).resolves.toBe('9007199254740993')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'command' })
  })

  it.each([
    'aweme://aweme/detail/?cid=1000000000000000007',
    'aweme://aweme/comment/1000000000000000007?cid=1000000000000000007',
    'aweme://aweme/detail/not-a-work-id?cid=1000000000000000007',
    'aweme://other/detail/9007199254740993',
    'https://example.test/detail/9007199254740993',
    'aweme://user@aweme/detail/9007199254740993',
    'aweme://aweme:123/detail/9007199254740993',
    'not a valid schema'
  ])('不从只有 cid、无效作品路径或非作品来源 %s 猜作品 ID', async (schema) => {
    douyinAppApi.shareCarrierParse.mockResolvedValue({ success: true, data: { status_code: 0, data: { schema } } })

    await expect(resolveDouyinShareCommand('command')).rejects.toThrow('未能从抖音分享口令中获取作品 ID')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'command' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('将规则提取的正文原样传给匿名接口并只请求一次', async () => {
    const command = extractDouyinShareCommand('share ^^MockCodeC03^^', [tokenPattern])
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/?item_id=1000000000000000002' } }
    })

    await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000002')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'MockCodeC03' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('调用方传入外围字符时原样交给接口，不清理或改写', async () => {
    const input = '  ︽︽MockArticle123※※  '
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/?item_id=1000000000000000002' } }
    })

    await expect(resolveDouyinShareCommand(input)).resolves.toBe('1000000000000000002')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: input })
  })

  it.each([
    { opening: '︽︽', closing: '➝➝' },
    { opening: 'ˇˇ', closing: '※※' }
  ])(
    '官方捕获包含外围符号时，先原样兑换，仅在 HTTP 200 空响应后剥一层并取 detail 作品 ID（$opening/$closing）',
    async ({ opening, closing }) => {
      const input = `${opening}TestShareCode12${closing}`
      const command = extractDouyinShareCommand(`prefix ${input} suffix`, [`(${opening}[0-9A-Za-z]{11,16}${closing})`])
      douyinAppApi.shareCarrierParse.mockRejectedValueOnce(shareCarrierFailure()).mockResolvedValueOnce({
        success: true,
        data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000002?cid=1000000000000000003' } }
      })

      expect(command).toBe(input)
      await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000002')
      expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledTimes(2)
      expect(douyinAppApi.shareCarrierParse).toHaveBeenNthCalledWith(1, { code_info: input })
      expect(douyinAppApi.shareCarrierParse).toHaveBeenNthCalledWith(2, { code_info: 'TestShareCode12' })
      expect(getAppCommandTrans).not.toHaveBeenCalled()
    }
  )

  it.each([
    { command: 'ωωTest中文Share🙂Code12ŠŠ', body: 'Test中文Share🙂Code12' },
    { command: 'ŠŠTestShareCode12🙂中文ωω', body: 'TestShareCode12🙂中文' },
    { command: 'ǚǚTestShareCode12ǚǚ', body: 'TestShareCode12' },
    { command: '➝➝TestShareCode12^^', body: 'TestShareCode12' },
    { command: '︽︽ωωTestShareCode12ŠŠ➝➝', body: 'ωωTestShareCode12ŠŠ' }
  ])('只剥除 $command 的一层已知外围符号，保留正文', async ({ command, body }) => {
    douyinAppApi.shareCarrierParse.mockRejectedValueOnce(shareCarrierFailure()).mockResolvedValueOnce({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000002' } }
    })

    await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000002')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledTimes(2)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenNthCalledWith(1, { code_info: command })
    expect(douyinAppApi.shareCarrierParse).toHaveBeenNthCalledWith(2, { code_info: body })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('第二候选仍为空时最多请求两次，并抛出最终错误', async () => {
    const first = shareCarrierFailure()
    const final = shareCarrierFailure()
    douyinAppApi.shareCarrierParse.mockRejectedValueOnce(first).mockRejectedValue(final)

    await expect(resolveDouyinShareCommand('︽︽TestShareCode12➝➝')).rejects.toBe(final)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledTimes(2)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenNthCalledWith(1, { code_info: '︽︽TestShareCode12➝➝' })
    expect(douyinAppApi.shareCarrierParse).toHaveBeenNthCalledWith(2, { code_info: 'TestShareCode12' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it.each(['︽︽TestShareCode12➝➝', 'ˇˇTestShareCode12※※'])('外围符号口令 %s 首次成功时不请求去符号候选', async (command) => {
    douyinAppApi.shareCarrierParse.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000002' } }
    })

    await expect(resolveDouyinShareCommand(command)).resolves.toBe('1000000000000000002')
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: command })
  })

  it.each(['TestShareCode12', '€TestShareCode12€'])('HTTP 200 空响应但 %s 没有已知外围符号时只请求一次', async (command) => {
    const error = shareCarrierFailure()
    douyinAppApi.shareCarrierParse.mockRejectedValue(error)

    await expect(resolveDouyinShareCommand(command)).rejects.toBe(error)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: command })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'HTTP 403，即使兼容业务码为 200', error: shareCarrierFailure({ http: { status: 403 }, platform: { code: 200 } }) },
    { name: 'HTTP 429', error: shareCarrierFailure({ http: { status: 429 } }) },
    { name: '没有 HTTP 状态', error: shareCarrierFailure({ http: undefined }) },
    { name: '鉴权错误，即使 HTTP 200 且响应为空', error: shareCarrierFailure({ kind: 'auth' }) },
    { name: '验证码', error: shareCarrierFailure({ kind: 'risk', code: 'CAPTCHA_REQUIRED' }) },
    { name: '网络失败', error: shareCarrierFailure({ kind: 'network', code: 'NETWORK_ERROR', http: undefined }) },
    { name: '非空数据', error: shareCarrierFailure({ raw: { status_code: 0, user: {} } }) },
    { name: '非空字符串', error: shareCarrierFailure({ raw: 'test failure' }) },
    { name: '缺少原始响应', error: shareCarrierFailure({ raw: undefined }) },
    { name: '非 SDK 异常', error: new Error('test network failure') }
  ])('$name 不更换候选或接口', async ({ error }) => {
    douyinAppApi.shareCarrierParse.mockRejectedValue(error)

    await expect(resolveDouyinShareCommand('︽︽TestShareCode12➝➝')).rejects.toBe(error)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: '︽︽TestShareCode12➝➝' })
    expect(getAppCommandTrans).not.toHaveBeenCalled()
  })

  it('匿名接口失败时不尝试其他 carrier_type 或签名接口', async () => {
    const error = shareCarrierPlatformFailure(100002)
    douyinAppApi.shareCarrierParse.mockRejectedValue(error)

    await expect(resolveDouyinShareCommand('MockCodeC03')).rejects.toBe(error)
    expect(douyinAppApi.shareCarrierParse).toHaveBeenCalledExactlyOnceWith({ code_info: 'MockCodeC03' })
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
