import { describe, expect, it, vi } from 'vitest'

vi.mock('@/module/utils/config/Config', () => ({ Config: { amagi: { cookies: {} }, laboratory: { douyinApp: {} } } }))
vi.mock('@/module/utils/amagi/douyinShare', () => ({ getDouyinAppSignerBaseUrl: () => '', prepareDouyinShareDataFile: () => '' }))
vi.mock('@ikenxuan/amagi', () => ({ default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} }) }))

import { fetchDouyinWork } from '@/platform/douyin/content/work'

const ID = '1000000000000000403'
const data = {
  status_code: 0,
  aweme_detail: {
    aweme_id: ID,
    aweme_type: 68,
    images: [{ url_list: ['https://fixture.invalid/photo.jpg'] }],
    city: '510600',
    region: 'CN'
  }
}
const makeApi = () => {
  const account = vi.fn().mockResolvedValue({ success: true, data })
  const guest = vi.fn()
  const web = vi.fn()
  const api = { app: { webCookieWork: account }, web: { work: web, guest: { work: guest, webCookieWork: guest } } }
  return { account, guest, web, api: api as unknown as Parameters<typeof fetchDouyinWork>[0] }
}

describe('WebCK历史合同显式接线，不在失败后换身份或版本', () => {
  it.each(['is_story', 'is_25_story'])('有效%s标记缺媒体也不补普通网页或换游客', async (field) => {
    const { api, account, guest, web } = makeApi()
    account.mockResolvedValue({ success: true, data: { ...data, aweme_detail: { ...data.aweme_detail, [field]: 1, images: [] } } })
    const result = await fetchDouyinWork(api, ID, { webAppSource: 'web-cookie', webAppDetailProfile: 'default', webMediaSupplement: true })
    expect(result.data.aweme_detail).toMatchObject({ [field]: 1, publication_source: 'web-app' })
    expect(account).toHaveBeenCalledOnce()
    expect(web).not.toHaveBeenCalled()
    expect(guest).not.toHaveBeenCalled()
  })
  it('账号从起点传story38合同，保留原作品city和图片且仅一次详情', async () => {
    const { api, account, guest, web } = makeApi()
    const options: Parameters<typeof fetchDouyinWork>[2] & { webAppDetailProfile: 'story38' } = {
      webAppSource: 'web-cookie',
      webAppDetailProfile: 'story38'
    }
    const result = await fetchDouyinWork(api, ID, options)
    expect(account).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, detail_source: 'app', detail_profile: 'story38' })
    expect(guest).not.toHaveBeenCalled()
    expect(web).not.toHaveBeenCalled()
    expect(result.data.aweme_detail).toMatchObject(data.aweme_detail)
  })
})

describe('实网空体失败的原始信封保真', () => {
  it('账号App详情返回EMPTY_RESPONSE信封：保留HTTP200及原码，不改成NOT_FOUND', async () => {
    const { api, account, guest, web } = makeApi()
    const failure = {
      success: false,
      message: '平台返回了空响应体',
      error: { kind: 'auth', code: 'EMPTY_RESPONSE', message: '平台返回了空响应体', retryable: false, http: { status: 200 } },
      meta: {
        requestId: 'offline-raw-empty',
        clientId: 'offline',
        platform: 'douyin',
        endpoint: 'douyin.appWebCookieWork',
        durationMs: 1,
        attempts: 1
      }
    }
    account.mockResolvedValue(failure)
    await expect(fetchDouyinWork(api, ID, { webAppSource: 'web-cookie', webAppDetailProfile: 'story38' })).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE',
      kind: 'auth',
      httpStatus: 200,
      envelope: failure
    })
    expect(account).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, detail_source: 'app', detail_profile: 'story38' })
    expect(guest).not.toHaveBeenCalled()
    expect(web).not.toHaveBeenCalled()
  })

  it('已经抛出的账号异常原样向外传递，不再取网页或游客', async () => {
    const { api, account, guest, web } = makeApi()
    const error = Object.assign(new Error('已知失败'), { amagiCode: 'EMPTY_RESPONSE', kind: 'auth', httpStatus: 200 })
    account.mockRejectedValue(error)
    await expect(fetchDouyinWork(api, ID, { webAppSource: 'web-cookie', webAppDetailProfile: 'story38' })).rejects.toBe(error)
    expect(account).toHaveBeenCalledTimes(1)
    expect(guest).not.toHaveBeenCalled()
    expect(web).not.toHaveBeenCalled()
  })
})

import { AmagiError } from '@/module/utils/amagi/client'

const filtered = (reason = 'status_exceeded_25_story_ttl', awemeId: unknown = ID) => ({
  success: false as const,
  message: '作品被平台过滤，当前请求无法获取详情',
  error: {
    kind: 'forbidden' as const,
    code: 'CONTENT_FILTERED' as const,
    message: '作品被平台过滤，当前请求无法获取详情',
    retryable: false,
    platform: { code: 0 },
    http: { status: 200 },
    raw: { status_code: 0, filter_detail: { aweme_id: awemeId, filter_reason: reason } }
  },
  meta: {
    requestId: 'offline-filter',
    clientId: 'offline',
    platform: 'douyin' as const,
    endpoint: 'douyin.appWebCookieWork',
    durationMs: 1,
    attempts: 1
  }
})

describe('日常精确过滤诊断不能被空体或不存在文案顶替', () => {
  it.each(['信封', '已抛异常'])('已有%s的同作品TTL原因进入安全诊断，HTTP/原码/原对象不变', async (mode) => {
    const { api, account, guest, web } = makeApi()
    const failure = filtered()
    const before = structuredClone(failure)
    if (mode === '信封') account.mockResolvedValue(failure)
    else account.mockRejectedValue(new AmagiError(failure))
    await expect(fetchDouyinWork(api, ID, { webAppSource: 'web-cookie', webAppDetailProfile: 'story38' })).rejects.toMatchObject({
      amagiCode: 'CONTENT_FILTERED',
      kind: 'forbidden',
      httpStatus: 200,
      reason: expect.stringContaining('status_exceeded_25_story_ttl'),
      envelope: {
        error: { platform: { code: 0, message: expect.stringContaining('status_exceeded_25_story_ttl') }, raw: failure.error.raw }
      }
    })
    expect(failure).toEqual(before)
    expect(account).toHaveBeenCalledTimes(1)
    expect(guest).not.toHaveBeenCalled()
    expect(web).not.toHaveBeenCalled()
  })

  it('story_25_filter只保留平台原因，不猜过期或TTL', async () => {
    const { api, account } = makeApi()
    account.mockResolvedValue(filtered('story_25_filter'))
    const error = await fetchDouyinWork(api, ID, { webAppSource: 'web-cookie' }).catch((error: unknown) => error)
    expect(error).toMatchObject({ reason: expect.stringContaining('story_25_filter'), amagiCode: 'CONTENT_FILTERED', httpStatus: 200 })
    expect(String((error as AmagiError).reason)).not.toMatch(/过期|TTL|不存在/)
  })

  it.each([
    ['wrong-work', 'status_exceeded_25_story_ttl', '1'],
    ['missing-work', 'status_exceeded_25_story_ttl', undefined],
    ['control-text', 'secret\r\nheader', ID],
    ['too-long', 'x'.repeat(161), ID]
  ])('%s不把未知/其它作品/不安全原文字段印入诊断', async (_label, token, awemeId) => {
    const { api, account } = makeApi()
    const failure = filtered(String(token), awemeId)
    if (awemeId === undefined) Reflect.deleteProperty(failure.error.raw.filter_detail, 'aweme_id')
    account.mockResolvedValue(failure)
    await expect(fetchDouyinWork(api, ID, { webAppSource: 'web-cookie' })).rejects.toMatchObject({
      reason: failure.message,
      envelope: failure
    })
  })
})
