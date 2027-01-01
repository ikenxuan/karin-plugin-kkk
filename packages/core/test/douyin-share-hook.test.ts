import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  carrier: vi.fn(),
  settings: vi.fn(),
  handler: vi.fn(),
  constructed: vi.fn(),
  getID: vi.fn(),
  cookies: { douyin: 'offline-account-presence-marker' }
}))
vi.mock('node-karin', () => ({
  default: { command: (_rule: RegExp, handler: unknown) => handler },
  hooks: { message: (handler: unknown) => handler }
}))
vi.mock('node:fs/promises', () => ({
  default: {
    readFile: async () => {
      throw Object.assign(new Error('missing'), { code: 'ENOENT' })
    },
    mkdir: async () => undefined,
    writeFile: async () => undefined
  }
}))
vi.mock('@/module', () => ({ Common: {}, downloadVideo: vi.fn() }))
vi.mock('@/module/db', () => ({ getStatisticsDB: vi.fn() }))
vi.mock('@/module/utils/config/Config', () => ({
  Config: {
    app: { videoTool: false },
    amagi: { cookies: runtime.cookies },
    douyin: { switch: true },
    bilibili: { switch: false },
    kuaishou: { switch: false },
    xiaohongshu: { switch: false },
    laboratory: { douyinApp: { commandParse: true, signUrl: '' } }
  }
}))
vi.mock('@/module/utils/common/EpisodeSelection', () => ({ consumeParseStatSkip: () => true }))
vi.mock('@/module/utils/ErrorHandler', () => ({ wrapWithErrorHandler: (handler: unknown) => handler }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }))
vi.mock('@/platform/bilibili', () => ({ Bilibili: class {}, getBilibiliID: vi.fn() }))
vi.mock('@/platform/douyin', () => ({
  DouYin: class {
    constructor(event: unknown, data: unknown, options: unknown) {
      runtime.constructed(event, data, options)
    }
    DouyinHandler = runtime.handler
  },
  getDouyinID: runtime.getID
}))
vi.mock('@/platform/kuaishou', () => ({ fetchKuaishouData: vi.fn(), getKuaishouID: vi.fn(), Kuaishou: class {} }))
vi.mock('@/platform/xiaohongshu', () => ({ getXiaohongshuID: vi.fn(), Xiaohongshu: class {} }))
vi.mock('@/module/utils/amagi/client', () => ({
  AmagiError: class extends Error {
    kind = 'parse'
    httpStatus = 200
    amagiCode = 'EMPTY_RESPONSE'
    rawError = { raw: '' }
  },
  douyinAppApi: { shareCarrierParse: runtime.carrier, shareSettings: runtime.settings }
}))
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => '',
  prepareDouyinShareDataFile: () => '/fixture/share-patterns.json'
}))

import { AmagiError } from '@/module/utils/amagi/client'

import { douyinAPP, douyinMessageHook } from '../src/apps/tools'
import { extractDouyinShareCommand } from '../src/platform/douyin/share/shareCommand'

const rule = '[➝ǚ※^︽Š]([0-9A-Za-z]{11,16})[➝ǚ※^︽Š]'
beforeEach(() => {
  vi.clearAllMocks()
  runtime.cookies.douyin = 'offline-account-presence-marker'
})

describe('官方评论口令经真实消息入口原样提交', () => {
  it('正文提取默认行为不变，显式原片段模式保留单装饰匹配', () => {
    const input = 'ǚǚMockCodeA01※※'
    expect(extractDouyinShareCommand(input, [rule])).toBe('MockCodeA01')
    expect(extractDouyinShareCommand(input, [rule], true)).toBe('ǚMockCodeA01※')
  })

  it('样例甲按官方匹配片段原样提交，业务空结果不猜作品ID或换候选', async () => {
    const message =
      '1 X@X.pm 02/01 :1pm 复制打开抖音极速:/ 版，查看【样例甲】发布作品的评论：测试画面里有3个小图标一起转[黑脸]ǚǚMockCodeA01※※'
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockRejectedValue(Object.assign(new Error('未返回作品详情schema'), { amagiCode: 'NOT_FOUND' }))
    const event = { msg: message, reply: vi.fn() }
    const next = vi.fn()
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, next)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: 'ǚMockCodeA01※', aid: '2329' })
    expect(event.msg).toBe(message)
    expect(event.reply).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledOnce()
  })
  it('原片段只有单个外围字符时空体仅回退官方捕获正文一次', async () => {
    const message = '2:/ 02/02 X@z.zX :2pm 复制打开抖音，查看【乙号】发布作品的评论：示例二➝➝MockCodeB02^^'
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockReset()
    runtime.carrier
      .mockRejectedValueOnce(new AmagiError({} as never))
      .mockResolvedValueOnce({ data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000201' } } })
    const event = { msg: message, reply: vi.fn() }
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
    expect(runtime.carrier.mock.calls.map(([params]) => params.code_info)).toEqual(['➝MockCodeB02^', 'MockCodeB02'])
    expect(event.msg).toBe(message + '\nhttps://www.douyin.com/video/1000000000000000201')
    expect(event.reply).not.toHaveBeenCalled()
  })

  it('保留乙号匹配片段，不能在消息hook把外围字符丢掉', async () => {
    const message = '2:/ 02/02 X@z.zX :2pm 复制打开抖音，查看【乙号】发布作品的评论：示例二➝➝MockCodeB02^^'
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockImplementation(async ({ code_info }: { code_info: string }) => ({
      data: {
        status_code: 0,
        data: { schema: code_info === '➝MockCodeB02^' ? 'aweme://aweme/detail/1000000000000000201?cid=1000000000000000203' : '' }
      }
    }))
    const event = { msg: message, reply: vi.fn() }
    const next = vi.fn()
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, next)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
    expect(event.msg).toBe(message + '\nhttps://www.douyin.com/video/1000000000000000201')
    expect(event.reply).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledOnce()
  })
})

describe('普通作品口令保持原正文优先，不被评论修复影响', () => {
  it.each([
    '3.58 复制打开抖音，看看【普通作者的作品】测试作品 ^^AbCdEf123456^^ :4pm',
    '3.58 复制打开抖音，看看【普通作者的作品】测试作品 ➝➝AbCdEf123456^^ :4pm',
    '3.58 复制打开抖音极速版，看看【普通作者的作品】ǚǚAbCdEf123456※※',
    '^^AbCdEf123456^^'
  ])('正常作品输入%s继续原样发送规则正文一次', async (message) => {
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockImplementation(async ({ code_info }: { code_info: string }) => ({
      data: { status_code: 0, data: { schema: code_info === 'AbCdEf123456' ? 'aweme://aweme/detail/?item_id=1000000000000000101' : '' } }
    }))
    const event = { msg: message, reply: vi.fn() }
    const next = vi.fn()
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, next)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({
      code_info: 'AbCdEf123456',
      ...(message.includes('抖音极速版') ? { aid: '2329' } : {})
    })
    expect(event.msg).toBe(message + '\nhttps://www.douyin.com/video/1000000000000000101')
    expect(event.reply).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledOnce()
  })

  it('普通作品正文空响应不新增带装饰重放', async () => {
    const message = '复制打开抖音，看看【作者的作品】^^AbCdEf123456^^'
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockReset().mockRejectedValue(new AmagiError({} as never))
    const event = { msg: message, reply: vi.fn() }
    const next = vi.fn()
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, next)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: 'AbCdEf123456' })
    expect(event.msg).toBe(message)
    expect(event.reply).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledOnce()
  })

  it('混合口令保持官方规则顺序且评论使用平台结果不信消息自填ID', async () => {
    const message = JSON.stringify({
      share_scene: 'multi_appid_comment_share',
      code_info: '➝MockCodeB02^',
      other: '^^AbCdEf123456^^',
      aweme_id: '9999999999999999999',
      cid: '8888888888888888888'
    })
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockResolvedValue({
      data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000201?cid=1000000000000000203' } }
    })
    const event = { msg: message, reply: vi.fn() }
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
    expect(event.msg).toBe(message + '\nhttps://www.douyin.com/video/1000000000000000201')
    expect(event.msg.endsWith('9999999999999999999')).toBe(false)
  })
})

describe('既有普通文章口令与作品链接仍按原入口处理', () => {
  it('文章口令MockArticle123保持官方捕获正文，article schema的item_id不受评论路径修复影响', async () => {
    const message = '4. 02/04 :4pm z@z.Xz 【测试长文标题:/ 样例】长按复制打开抖音，即可阅读文章 ︽︽MockArticle123※※'
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: ['[︽※]([0-9A-Za-z]{11,16})[︽※]'] } })
    runtime.carrier.mockResolvedValue({
      data: {
        status_code: 0,
        data: { schema: 'aweme://article/detail?item_id=1000000000000000207&long_graphic_business_id=article', share_scene: 'long_article' }
      }
    })
    const event = { msg: message, reply: vi.fn() }
    const next = vi.fn()
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, next)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: 'MockArticle123' })
    expect(event.msg).toBe(message + '\nhttps://www.douyin.com/video/1000000000000000207')
    expect(event.reply).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledOnce()
  })

  it('消息已有作品短链时不重复消费普通或评论口令', async () => {
    const message = '复制打开抖音 https://v.douyin.com/MockLink001/ ^^AbCdEf123456^^'
    const event = { msg: message, reply: vi.fn() }
    const next = vi.fn()
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, next)
    expect(runtime.carrier).not.toHaveBeenCalled()
    expect(event.msg).toBe(message)
    expect(next).toHaveBeenCalledOnce()
  })
})

describe('显式单片段与code_info JSON不被普通正文优先误改', () => {
  it.each(['➝MockCodeB02^', JSON.stringify({ code_info: '➝MockCodeB02^', carrier_type: 3 })])(
    '%s按用户明确提供的原片段提交',
    async (message) => {
      runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
      runtime.carrier.mockResolvedValue({
        data: { status_code: 0, data: { schema: 'aweme://aweme/detail/1000000000000000201?cid=1000000000000000203' } }
      })
      const event = { msg: message, reply: vi.fn() }
      await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
      expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
      expect(event.msg).toBe(message + '\nhttps://www.douyin.com/video/1000000000000000201')
    }
  )
})

describe('平台目标CID只属于本次生成的作品链接', () => {
  const awemeId = '1000000000000000201'
  const targetCommentId = '1000000000000000203'
  const schema = `aweme://aweme/detail/${awemeId}?cid=${targetCommentId}`
  const prepare = () => {
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { share_scene: 'multi_appid_comment_share', schema } }
    })
    runtime.getID.mockResolvedValue({ type: 'one_work', aweme_id: '1000000000000000101' })
    runtime.handler.mockResolvedValue(true)
  }
  const parseEvent = async (event: { msg: string; reply: ReturnType<typeof vi.fn> }) =>
    (douyinAPP as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
  const hook = async (event: { msg: string; reply: ReturnType<typeof vi.fn> }) =>
    (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())

  it.each(['➝MockCodeB02^', '复制打开抖音，查看【乙号】发布作品的评论：➝➝MockCodeB02^^'])(
    '输入%s一次兑换，作品ID/CID原样传入one_work处理器',
    async (message) => {
      prepare()
      const event = { msg: message, reply: vi.fn() }
      await hook(event)
      await parseEvent(event)
      expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
      expect(runtime.constructed).toHaveBeenCalledExactlyOnceWith(
        event,
        { type: 'one_work', aweme_id: awemeId },
        { forceBurnDanmaku: false, targetCommentId }
      )
      expect(runtime.handler).toHaveBeenCalledExactlyOnceWith({ type: 'one_work', aweme_id: awemeId })
      expect(runtime.getID).not.toHaveBeenCalled()
    }
  )

  it('同事件出现另一作品URL时不得把乙号CID套给另一作品', async () => {
    prepare()
    const event = { msg: '➝MockCodeB02^', reply: vi.fn() }
    await hook(event)
    event.msg = 'https://www.douyin.com/video/1000000000000000101\n' + event.msg
    await parseEvent(event)
    expect(runtime.constructed).toHaveBeenCalledExactlyOnceWith(
      event,
      { type: 'one_work', aweme_id: '1000000000000000101' },
      { forceBurnDanmaku: false }
    )
    expect(runtime.getID).toHaveBeenCalledOnce()
    expect(runtime.carrier).toHaveBeenCalledOnce()
  })

  it('一次消费后同事件不再复用目标CID', async () => {
    prepare()
    const event = { msg: '➝MockCodeB02^', reply: vi.fn() }
    await hook(event)
    await parseEvent(event)
    runtime.constructed.mockClear()
    await parseEvent(event)
    expect(runtime.constructed).toHaveBeenCalledExactlyOnceWith(
      event,
      { type: 'one_work', aweme_id: '1000000000000000101' },
      { forceBurnDanmaku: false }
    )
    expect(runtime.carrier).toHaveBeenCalledOnce()
  })
})

describe('极速版评论口令从入口预选2329，不轮询载体', () => {
  it('丙号分享文案按官方单片段与aid2329一次兑换，作品与目标CID沿原链传递', async () => {
    const message = '3:/ 02/03 z@X.XX :3pm 复制打开抖音极速版，查看【丙号】发布作品的评论：这是第三条合成评论样本呀➝➝MockLiteCmd02➝➝'
    runtime.settings.mockResolvedValue({ data: { status_code: 0, command_patterns: [rule] } })
    runtime.carrier.mockImplementation(async (params: { code_info: string; aid?: string }) => ({
      success: true,
      data: {
        status_code: 0,
        data:
          params.aid === '2329'
            ? {
                share_scene: 'douyin_lite_comment_share',
                schema: 'aweme://aweme/detail/1000000000000000205?cid=1000000000000000206&share_scene=douyin_lite_comment_share'
              }
            : { share_user_info: {} }
      }
    }))
    runtime.handler.mockResolvedValue(true)
    const event = { msg: message, reply: vi.fn() }
    await (douyinMessageHook as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
    await (douyinAPP as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockLiteCmd02➝', aid: '2329' })
    expect(runtime.constructed).toHaveBeenCalledExactlyOnceWith(
      event,
      { type: 'one_work', aweme_id: '1000000000000000205' },
      { forceBurnDanmaku: false, targetCommentId: '1000000000000000206' }
    )
    expect(runtime.getID).not.toHaveBeenCalled()
    expect(event.reply).not.toHaveBeenCalled()
  })
})

describe('历史日常合同只由本次显式命令选定', () => {
  const awemeId = '1000000000000000208'
  const url = `https://www.douyin.com/video/${awemeId}`
  it.each(['#日常解析 ', '日常解析 ', '#日常解析'])('%s在现有抖音分发内传入本次story38，不开启全局模式', async (prefix) => {
    runtime.getID.mockResolvedValue({ type: 'one_work', aweme_id: awemeId })
    runtime.handler.mockResolvedValue(true)
    const event = { msg: prefix + url, reply: vi.fn() }
    await (douyinAPP as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
    expect(runtime.constructed).toHaveBeenCalledExactlyOnceWith(
      event,
      { type: 'one_work', aweme_id: awemeId },
      {
        forceBurnDanmaku: false,
        workDetailProfile: 'story38'
      }
    )
    expect(runtime.getID).toHaveBeenCalledExactlyOnceWith(event, url)
    expect(runtime.handler).toHaveBeenCalledExactlyOnceWith({ type: 'one_work', aweme_id: awemeId })
    expect(runtime.carrier).not.toHaveBeenCalled()
  })

  it.each([url, '#解析 ' + url, '标题里提到日常解析 ' + url, '#日常解析器 ' + url])(
    '普通消息%s不被文本或全局开关升级成旧App合同',
    async (message) => {
      runtime.getID.mockResolvedValue({ type: 'one_work', aweme_id: awemeId })
      runtime.handler.mockResolvedValue(true)
      const event = { msg: message, reply: vi.fn() }
      await (douyinAPP as unknown as (input: typeof event, next: () => void) => Promise<void>)(event, vi.fn())
      expect(runtime.constructed).toHaveBeenCalledExactlyOnceWith(
        event,
        { type: 'one_work', aweme_id: awemeId },
        { forceBurnDanmaku: false }
      )
      expect(runtime.handler).toHaveBeenCalledOnce()
    }
  )

  it('下一条普通链接不继承前一次显式story38请求', async () => {
    runtime.getID.mockResolvedValue({ type: 'one_work', aweme_id: awemeId })
    runtime.handler.mockResolvedValue(true)
    const explicit = { msg: '#日常解析 ' + url, reply: vi.fn() }
    const normal = { msg: url, reply: vi.fn() }
    const parse = douyinAPP as unknown as (input: typeof normal, next: () => void) => Promise<void>
    await parse(explicit, vi.fn())
    await parse(normal, vi.fn())
    expect(runtime.constructed).toHaveBeenNthCalledWith(
      1,
      explicit,
      { type: 'one_work', aweme_id: awemeId },
      {
        forceBurnDanmaku: false,
        workDetailProfile: 'story38'
      }
    )
    expect(runtime.constructed).toHaveBeenNthCalledWith(2, normal, { type: 'one_work', aweme_id: awemeId }, { forceBurnDanmaku: false })
  })
})

describe('显式日常入口的本地停止条件', () => {
  it('缺账号WebCK时短链也不展开，不构造处理器或取任何业务数据', async () => {
    runtime.cookies.douyin = ''
    runtime.getID.mockRejectedValue(new Error('禁止短链网络展开'))
    const event = { msg: '#日常解析 https://v.douyin.com/MockLink001/', reply: vi.fn() }
    const next = vi.fn()
    expect(await (douyinAPP as unknown as (input: typeof event, next: () => void) => Promise<unknown>)(event, next)).toBe(false)
    expect(event.reply).toHaveBeenCalledExactlyOnceWith('限时日常直调需要配置有效的网页 Cookie；本次未发起请求')
    expect(runtime.getID).not.toHaveBeenCalled()
    expect(runtime.constructed).not.toHaveBeenCalled()
    expect(runtime.handler).not.toHaveBeenCalled()
    expect(runtime.carrier).not.toHaveBeenCalled()
    expect(next).not.toHaveBeenCalled()
  })

  it('明确日常命令只接受单作品，不把用户或合集扩展成多个旧App请求', async () => {
    runtime.getID.mockResolvedValue({ type: 'user', sec_uid: 'offline-user' })
    const event = { msg: '#日常解析 https://www.douyin.com/user/offline-user', reply: vi.fn() }
    expect(await (douyinAPP as unknown as (input: typeof event, next: () => void) => Promise<unknown>)(event, vi.fn())).toBe(false)
    expect(event.reply).toHaveBeenCalledExactlyOnceWith('限时日常直调仅支持单个作品链接')
    expect(runtime.constructed).not.toHaveBeenCalled()
    expect(runtime.handler).not.toHaveBeenCalled()
    expect(runtime.carrier).not.toHaveBeenCalled()
  })
})
