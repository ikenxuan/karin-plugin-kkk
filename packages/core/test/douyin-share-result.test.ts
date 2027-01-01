import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ carrier: vi.fn() }))
vi.mock('@/module/utils/amagi/client', () => ({
  AmagiError: class extends Error {},
  douyinAppApi: { shareCarrierParse: runtime.carrier }
}))
vi.mock('@/module/utils/amagi/douyinShare', () => ({ getDouyinAppSignerBaseUrl: () => '', prepareDouyinShareDataFile: () => '' }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }))

import { resolveDouyinShareCommandResult } from '../src/platform/douyin/share/shareCommand'

const awemeId = '1000000000000000201'
const targetCommentId = '1000000000000000203'
const platform = {
  success: true,
  data: {
    status_code: 0,
    data: {
      share_scene: 'multi_appid_comment_share',
      schema: `aweme://aweme/detail/${awemeId}?cid=${targetCommentId}`
    }
  }
}
beforeEach(() => {
  runtime.carrier.mockReset()
})

describe('评论口令结构化结果只来自一次有效平台兑换', () => {
  it('单层片段兑换后同时保留作品ID与目标CID的原数字字符串', async () => {
    runtime.carrier.mockResolvedValue(platform)
    await expect(resolveDouyinShareCommandResult('➝MockCodeB02^', 'MockCodeB02')).resolves.toEqual({ awemeId, targetCommentId })
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
  })
})

describe('评论CID必须来自确认的有效平台响应', () => {
  it.each([
    { scene: 'multi_appid_comment_share', query: `cid=${targetCommentId}` },
    { scene: undefined, query: `share_scene=multi_appid_comment_share&cid=${targetCommentId}` }
  ])('两种平台响应位置的场景均可确认评论分享', async ({ scene, query }) => {
    runtime.carrier.mockResolvedValue({
      success: true,
      data: { status_code: 0, data: { share_scene: scene, schema: `aweme://aweme/detail/${awemeId}?${query}` } }
    })
    await expect(resolveDouyinShareCommandResult('➝MockCodeB02^')).resolves.toEqual({ awemeId, targetCommentId })
    expect(runtime.carrier).toHaveBeenCalledOnce()
  })

  it.each([
    { status: 0, scene: 'long_article', schema: `aweme://article/detail?item_id=${awemeId}&cid=${targetCommentId}` },
    { status: 0, scene: 'multi_appid_comment_share', schema: `aweme://article/detail?item_id=${awemeId}&cid=${targetCommentId}` },
    { status: 0, scene: undefined, schema: `aweme://aweme/detail/${awemeId}?cid=${targetCommentId}` },
    {
      status: 0,
      scene: 'ordinary_share',
      schema: `aweme://aweme/detail/${awemeId}?share_scene=multi_appid_comment_share&cid=${targetCommentId}`
    },
    {
      status: 0,
      scene: 'multi_appid_comment_share',
      schema: `aweme://aweme/detail/${awemeId}?share_scene=long_article&cid=${targetCommentId}`
    },
    { status: 1, scene: 'multi_appid_comment_share', schema: `aweme://aweme/detail/${awemeId}?cid=${targetCommentId}` },
    { status: '0', scene: 'multi_appid_comment_share', schema: `aweme://aweme/detail/${awemeId}?cid=${targetCommentId}` }
  ])('不确认评论场景或路径时不附加CID，旧作品ID不变', async ({ status, scene, schema }) => {
    runtime.carrier.mockResolvedValue({ success: true, data: { status_code: status, data: { share_scene: scene, schema } } })
    await expect(resolveDouyinShareCommandResult('code')).resolves.toEqual({ awemeId })
    expect(runtime.carrier).toHaveBeenCalledOnce()
  })

  it.each(['', 'abc', '-1', '1.0', '1e9', ' 1000000000000000203 '])('无效cid %s 不变成目标评论', async (cid) => {
    runtime.carrier.mockResolvedValue({
      ...platform,
      data: {
        status_code: 0,
        data: { share_scene: 'multi_appid_comment_share', schema: `aweme://aweme/detail/${awemeId}?cid=${encodeURIComponent(cid)}` }
      }
    })
    await expect(resolveDouyinShareCommandResult('code')).resolves.toEqual({ awemeId })
  })

  it('重复或冲突cid不能任选一个，保留作品兼容', async () => {
    runtime.carrier.mockResolvedValue({
      ...platform,
      data: {
        status_code: 0,
        data: {
          share_scene: 'multi_appid_comment_share',
          schema: `aweme://aweme/detail/${awemeId}?cid=${targetCommentId}&cid=1000000000000000102`
        }
      }
    })
    await expect(resolveDouyinShareCommandResult('code')).resolves.toEqual({ awemeId })
  })

  it('旧字符串包装一次调用仍只兑换一次', async () => {
    const { resolveDouyinShareCommand } = await import('../src/platform/douyin/share/shareCommand')
    runtime.carrier.mockResolvedValue(platform)
    await expect(resolveDouyinShareCommand('➝MockCodeB02^')).resolves.toBe(awemeId)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
  })
})

describe('结构化解析沿用严格空体回退与失败传播', () => {
  it('真空体只回退规则正文一次，并从该次成功结果读两枚ID', async () => {
    const { AmagiError } = await import('@/module/utils/amagi/client')
    const error = Object.assign(new AmagiError('empty' as never), {
      kind: 'parse',
      httpStatus: 200,
      amagiCode: 'EMPTY_RESPONSE',
      rawError: { raw: '' }
    })
    runtime.carrier.mockRejectedValueOnce(error).mockResolvedValueOnce(platform)
    await expect(resolveDouyinShareCommandResult('➝MockCodeB02^', 'MockCodeB02')).resolves.toEqual({ awemeId, targetCommentId })
    expect(runtime.carrier.mock.calls.map(([params]) => params.code_info)).toEqual(['➝MockCodeB02^', 'MockCodeB02'])
  })

  it('业务NOT_FOUND不因目标评论参数而换候选或接口', async () => {
    const { AmagiError } = await import('@/module/utils/amagi/client')
    const error = Object.assign(new AmagiError('not found' as never), {
      kind: 'not_found',
      httpStatus: 200,
      amagiCode: 'NOT_FOUND',
      rawError: { raw: '' }
    })
    runtime.carrier.mockRejectedValue(error)
    await expect(resolveDouyinShareCommandResult('➝MockCodeB02^', 'MockCodeB02')).rejects.toBe(error)
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockCodeB02^' })
  })
})

describe('极速版载体返回的评论ID也必须结构化保留', () => {
  it('明确aid2329的成功响应保留douyin_lite_comment_share场景CID', async () => {
    runtime.carrier.mockResolvedValue({
      success: true,
      data: {
        status_code: 0,
        data: {
          share_scene: 'douyin_lite_comment_share',
          schema: 'aweme://aweme/detail/1000000000000000205?cid=1000000000000000206&share_scene=douyin_lite_comment_share'
        }
      }
    })
    await expect(resolveDouyinShareCommandResult('➝MockLiteCmd02➝', 'MockLiteCmd02', { aid: '2329' })).resolves.toEqual({
      awemeId: '1000000000000000205',
      targetCommentId: '1000000000000000206'
    })
    expect(runtime.carrier).toHaveBeenCalledExactlyOnceWith({ code_info: '➝MockLiteCmd02➝', aid: '2329' })
  })
})
