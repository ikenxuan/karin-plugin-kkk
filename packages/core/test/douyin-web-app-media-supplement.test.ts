import type { AmagiFailure } from '@ikenxuan/amagi'
import { describe, expect, it, vi } from 'vitest'

// 仅隔离 SDK 构造/宿主配置；fetch、规范化、合并、publication 和 AmagiError 均执行真实源码。
vi.mock('@ikenxuan/amagi', () => ({
  default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} })
}))
vi.mock('@/module/utils/config/Config', () => ({
  Config: { amagi: { cookies: {}, timeout: 1000, 'User-Agent': 'offline', proxy: { switch: false } }, laboratory: { douyinApp: {} } }
}))
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => {
    throw new Error('OFFLINE_SIGNER_FORBIDDEN')
  },
  prepareDouyinShareDataFile: () => {
    throw new Error('OFFLINE_SESSION_FILE_FORBIDDEN')
  }
}))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

import { fetchDouyinWork, type DouyinWorkOptions } from '../src/platform/douyin/content/work'

const ID = '1000000000000000404'
const SOURCES = ['web-guest', 'web-cookie'] as const
const address = (url = 'https://fixture.invalid/video.mp4') => ({ uri: 'video', url_list: [url] })
const image = (uri: string, urls = [`https://fixture.invalid/${uri}.jpg`], extra: Record<string, unknown> = {}) => ({
  uri,
  clip_type: 2,
  url_list: urls,
  ...extra
})
const article = (markdown = '离线文章正文') => ({
  article_title: '离线文章标题',
  article_content: JSON.stringify({ markdown }),
  fe_data: '{}'
})
const detail = (extra: Record<string, unknown> = {}) => ({
  aweme_id: ID,
  aweme_type: 0,
  create_time: 1767225600,
  desc: '离线作品',
  preview_title: '离线作品',
  region: 'CN',
  city: '510600',
  ip_attribution: '四川',
  is_story: 0,
  is_25_story: 0,
  author: { nickname: '主作者' },
  statistics: { digg_count: 1 },
  images: null,
  video: {},
  ...extra
})
const success = (aweme_detail: unknown) => ({ success: true as const, data: { aweme_detail } })
const fixture = (primary: ReturnType<typeof detail>, extra = detail({ video: { play_addr: address() } })) => {
  const guestPrimary = vi.fn().mockResolvedValue(success(primary))
  const cookiePrimary = vi.fn().mockResolvedValue(success(primary))
  const guestWeb = vi.fn().mockResolvedValue(success(extra))
  const cookieWeb = vi.fn().mockResolvedValue(success(extra))
  const nativeWork = vi.fn().mockRejectedValue(new Error('OFFLINE_NATIVE_FALLBACK_FORBIDDEN'))
  const slides = vi.fn().mockRejectedValue(new Error('OFFLINE_SLIDES_FORBIDDEN'))
  const api = {
    web: { work: cookieWeb, slidesInfo: slides, guest: { webCookieWork: guestPrimary, work: guestWeb } },
    app: { webCookieWork: cookiePrimary, work: nativeWork }
  }
  return {
    api: api as unknown as Parameters<typeof fetchDouyinWork>[0],
    guestPrimary,
    cookiePrimary,
    guestWeb,
    cookieWeb,
    nativeWork,
    slides
  }
}
const run = (state: ReturnType<typeof fixture>, source: (typeof SOURCES)[number], webMediaSupplement?: boolean) => {
  // red 阶段允许尚未实现的新选项；结构类型兼容，不用会在 green 失效的 ts-expect-error。
  const options: DouyinWorkOptions & { webMediaSupplement?: boolean } = { webAppSource: source, webMediaSupplement }
  return fetchDouyinWork(state.api, ID, options)
}
const expectNoSupplement = (state: ReturnType<typeof fixture>) => {
  expect(state.guestWeb).not.toHaveBeenCalled()
  expect(state.cookieWeb).not.toHaveBeenCalled()
  expect(state.nativeWork).not.toHaveBeenCalled()
  expect(state.slides).not.toHaveBeenCalled()
}
const expectOneSupplement = (state: ReturnType<typeof fixture>, source: (typeof SOURCES)[number]) => {
  const selected = source === 'web-guest' ? state.guestWeb : state.cookieWeb
  const other = source === 'web-guest' ? state.cookieWeb : state.guestWeb
  expect(selected).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID, preserve_identity: true })
  expect(other).not.toHaveBeenCalled()
  expect(state.nativeWork).not.toHaveBeenCalled()
  expect(state.slides).not.toHaveBeenCalled()
}

describe('Web-App 媒体补充默认关闭', () => {
  it.each(SOURCES)('%s缺视频也不隐式补普通Web', async (source) => {
    const primary = detail()
    const state = fixture(primary)
    const result = await run(state, source)
    expect(result.data.aweme_detail).toMatchObject(primary)
    expectNoSupplement(state)
  })
})

describe('显式开关只补已成功作品缺失媒体', () => {
  it.each(SOURCES)('%s明确true缺视频时同身份普通Web一次', async (source) => {
    const state = fixture(detail())
    const result = await run(state, source, true)
    expect(result.data.aweme_detail.video?.play_addr?.url_list).toEqual(address().url_list)
    expectOneSupplement(state, source)
    const selected = source === 'web-guest' ? state.guestPrimary : state.cookiePrimary
    expect(selected).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID })
  })

  it.each([
    ['文章markdown完整', { aweme_type: 163, article_info: article() }],
    ['0枚举有效文章完整', { aweme_type: 0, article_info: article() }],
    ['完整直接视频', { video: { play_addr: address() } }],
    ['完整码率视频', { video: { bit_rate: [{ play_addr: address() }] } }],
    ['完整静态两图', { aweme_type: 68, images: [image('a'), image('b')] }],
    [
      '完整实况两图',
      { aweme_type: 68, images: [image('a'), image('b', undefined, { clip_type: 5, video: { play_addr_h264: address() } })] }
    ]
  ] as const)('%s即使true也零普通Web', async (_name, fields) => {
    const primary = detail(fields)
    const state = fixture(primary)
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail).toMatchObject(primary)
    expectNoSupplement(state)
  })

  it.each([999, 2])('未知枚举%i无媒体不凭默认video补取', async (aweme_type) => {
    const state = fixture(detail({ aweme_type, article_info: {}, video: null }))
    await run(state, 'web-guest', true)
    expectNoSupplement(state)
  })

  it('文章缺markdown但有标题允许一次同ID补正文', async () => {
    const state = fixture(
      detail({ aweme_type: 163, article_info: article('') }),
      detail({ aweme_type: 163, article_info: article('补齐正文') })
    )
    const result = await run(state, 'web-guest', true)
    expect(JSON.parse(result.data.aweme_detail.article_info!.article_content).markdown).toBe('补齐正文')
    expectOneSupplement(state, 'web-guest')
  })
})

describe('图文缺媒体只按同作品同图补齐', () => {
  it.each(SOURCES)('%s空主图数组采用已验同ID补充图序', async (source) => {
    const extraImages = [image('a'), image('b')]
    const state = fixture(detail({ aweme_type: 68, images: [] }), detail({ aweme_type: 68, images: extraImages }))
    const result = await run(state, source, true)
    expect(result.data.aweme_detail.images).toEqual(extraImages)
    expectOneSupplement(state, source)
  })

  it('两项主图候选空识别缺失，同URI补静态且保留主图序、有效主图及贴字', async () => {
    const stickers = [{ tag_interaction: { title: '主图贴字' } }]
    const primaryImages = [image('a', [], { interaction_stickers: stickers }), image('b')]
    const extraImages = [image('b', ['https://fixture.invalid/other-b.jpg']), image('a', ['https://fixture.invalid/fill-a.jpg'])]
    const primary = detail({ aweme_type: 68, images: primaryImages })
    const before = structuredClone(primary)
    const state = fixture(primary, detail({ images: extraImages }))
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail.images).toEqual([
      { ...primaryImages[0], url_list: ['https://fixture.invalid/fill-a.jpg'] },
      primaryImages[1]
    ])
    expect(primary).toEqual(before)
    expectOneSupplement(state, 'web-guest')
  })

  it.each([4, 5])('clip%i缺动态源仍missing，同URI填视频不替换静态地址/贴字', async (clip_type) => {
    const primaryImages = [image('a', undefined, { clip_type, video: { play_addr_h264: { uri: 'missing', url_list: [] } } })]
    const extraImages = [image('a', ['https://fixture.invalid/extra-cover.jpg'], { clip_type, video: { play_addr_h264: address() } })]
    const state = fixture(detail({ aweme_type: 68, images: primaryImages }), detail({ images: extraImages }))
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail.images?.[0]).toMatchObject({
      url_list: primaryImages[0].url_list,
      video: { play_addr_h264: address() }
    })
    expectOneSupplement(state, 'web-guest')
  })

  it('clip5缺静态封面但已有有效动态源也missing，补静态不换主动态源', async () => {
    const primaryVideo = { play_addr_h264: address('https://fixture.invalid/primary.mp4') }
    const state = fixture(
      detail({ aweme_type: 68, images: [image('a', [], { clip_type: 5, video: primaryVideo })] }),
      detail({ images: [image('a', undefined, { clip_type: 5, video: { play_addr_h264: address('https://fixture.invalid/extra.mp4') } })] })
    )
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail.images?.[0]).toMatchObject({ url_list: image('a').url_list, video: primaryVideo })
    expectOneSupplement(state, 'web-guest')
  })

  it('不同URI不拼动态视频/静态/贴字，不按相同索引冒充同图', async () => {
    const primaryImages = [image('a', [], { clip_type: 5 })]
    const state = fixture(
      detail({ aweme_type: 68, images: primaryImages }),
      detail({
        images: [image('b', undefined, { clip_type: 5, video: { play_addr_h264: address() }, interaction_stickers: [{ type: 1 }] })]
      })
    )
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail.images).toEqual(primaryImages)
    expectOneSupplement(state, 'web-guest')
  })
})

describe('主源失败/补充失败不换身份或污染作品', () => {
  it.each(SOURCES)('%s主源EMPTY_RESPONSE先抛而不补取', async (source) => {
    const failure: AmagiFailure = {
      success: false,
      message: '原始空体',
      error: { code: 'EMPTY_RESPONSE', kind: 'auth', message: '原始空体', retryable: false, http: { status: 200 } },
      meta: { requestId: 'offline-media', clientId: 'offline', platform: 'douyin', endpoint: 'webCookieWork', durationMs: 1, attempts: 1 }
    }
    const state = fixture(detail())
    if (source === 'web-guest') state.guestPrimary.mockResolvedValue(failure)
    else state.cookiePrimary.mockRejectedValue(Object.assign(new Error('EMPTY_RESPONSE'), { amagiCode: 'EMPTY_RESPONSE', httpStatus: 200 }))
    await expect(run(state, source, true)).rejects.toMatchObject({ amagiCode: 'EMPTY_RESPONSE', httpStatus: 200 })
    expectNoSupplement(state)
    const otherPrimary = source === 'web-guest' ? state.cookiePrimary : state.guestPrimary
    expect(otherPrimary).not.toHaveBeenCalled()
  })

  it.each(SOURCES)('%s补充作品错误ID不合并任何媒体', async (source) => {
    const primary = detail({ aweme_type: 68, images: [] })
    const state = fixture(primary, detail({ aweme_id: '1000000000000000405', images: [image('foreign')] }))
    const result = await run(state, source, true)
    expect(result.data.aweme_detail).toMatchObject(primary)
    expect(result.data.aweme_detail.images).toEqual([])
    expectOneSupplement(state, source)
  })

  it.each(SOURCES)('%s主源错误ID先抛不查询任何普通Web', async (source) => {
    const state = fixture(detail({ aweme_id: '1000000000000000405' }))
    await expect(run(state, source, true)).rejects.toMatchObject({ amagiCode: 'NOT_FOUND' })
    expectNoSupplement(state)
  })

  it.each(SOURCES)('%s可选媒体错误保留原作品，只尝试一次', async (source) => {
    const primary = detail({ aweme_type: 68, images: [image('a', [])] })
    const state = fixture(primary)
    const selected = source === 'web-guest' ? state.guestWeb : state.cookieWeb
    selected.mockRejectedValue(Object.assign(new Error('supplement-failed'), { httpStatus: 403, kind: 'risk' }))
    const result = await run(state, source, true)
    expect(result.data.aweme_detail).toMatchObject(primary)
    expectOneSupplement(state, source)
  })

  it('游客补充失败信封保留主作品，不把空体当成功媒体', async () => {
    const primary = detail({ aweme_type: 68, images: [] })
    const state = fixture(primary)
    state.guestWeb.mockResolvedValue({
      success: false,
      message: 'empty',
      error: { code: 'EMPTY_RESPONSE', kind: 'auth', message: 'empty', retryable: false }
    })
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail).toMatchObject(primary)
    expectOneSupplement(state, 'web-guest')
  })

  it.each(SOURCES)('%s补媒体不覆盖作者/统计/类型/日常/地区/IP/贴字，不修改原对象', async (source) => {
    const primary = detail({
      aweme_type: 68,
      region: '',
      city: '0',
      ip_attribution: null,
      is_story: 0,
      is_25_story: 0,
      interaction_stickers: [{ image_index: 0, type: 1 }],
      images: [image('a', [])]
    })
    const before = structuredClone(primary)
    const extra = detail({
      aweme_type: 163,
      region: 'JP',
      city: '1850147',
      ip_attribution: '日本',
      is_story: 0,
      is_25_story: 1,
      author: { nickname: '补充作者' },
      statistics: { digg_count: 999 },
      interaction_stickers: [{ type: 999 }],
      images: [image('a')]
    })
    const state = fixture(primary, extra)
    const result = await run(state, source, true)
    expect(result.data.aweme_detail).toMatchObject({
      aweme_type: 68,
      region: '',
      city: '0',
      ip_attribution: null,
      is_story: 0,
      is_25_story: 0,
      author: primary.author,
      statistics: primary.statistics,
      interaction_stickers: [{ image_index: 0, type: 1 }]
    })
    expect(result.data.aweme_detail.publication?.raw).toMatchObject({ region: '', city: '0', ip_attribution: null })
    expect(result.data.aweme_detail.images?.[0].url_list).toEqual(image('a').url_list)
    expect(primary).toEqual(before)
    expectOneSupplement(state, source)
  })

  it('没有原始枚举且无文章/图集证据时不按规范化默认0补取', async () => {
    const state = fixture(detail({ aweme_type: undefined, video: null }))
    await run(state, 'web-guest', true)
    expectNoSupplement(state)
  })
})

describe('动态候选空字符串不能冒充可用地址', () => {
  it('同URI空字符串动态候选用有效补充源填齐', async () => {
    const state = fixture(
      detail({
        aweme_type: 68,
        images: [
          image('a', undefined, {
            clip_type: 5,
            video: { play_addr_h264: { uri: 'missing', url_list: [' '] }, play_addr: { uri: 'missing', url_list: [''] } }
          })
        ]
      }),
      detail({ images: [image('a', undefined, { clip_type: 5, video: { play_addr_h264: address(), play_addr: address() } })] })
    )
    const result = await run(state, 'web-guest', true)
    expect(result.data.aweme_detail.images?.[0].video?.play_addr_h264?.url_list).toEqual(address().url_list)
    expect(result.data.aweme_detail.images?.[0].video?.play_addr?.url_list).toEqual(address().url_list)
    expectOneSupplement(state, 'web-guest')
  })
})

describe('账号完整媒体及旧模式开关边界', () => {
  it.each(SOURCES)('%s显式false与缺省一致，不查询补充', async (source) => {
    const state = fixture(detail({ aweme_type: 68, images: [image('a', [])] }))
    await run(state, source, false)
    expectNoSupplement(state)
  })

  it.each([
    ['完整文章', { aweme_type: 163, article_info: article() }],
    ['完整视频', { video: { play_addr: address() } }],
    ['完整图集', { aweme_type: 68, images: [image('a'), image('b')] }]
  ] as const)('账号%s即使true也不补取', async (_name, fields) => {
    const state = fixture(detail(fields))
    await run(state, 'web-cookie', true)
    expectNoSupplement(state)
  })

  it('没有webAppSource时新开关不改变旧普通Web与App回退流程', async () => {
    const state = fixture(detail())
    const failure = Object.assign(new Error('NOT_FOUND'), { amagiCode: 'NOT_FOUND', kind: 'not_found' })
    state.cookieWeb.mockRejectedValue(failure)
    const legacy = detail({ video: { play_addr: address() } })
    state.nativeWork.mockResolvedValue(success(legacy))
    const result = await fetchDouyinWork(state.api, ID, { webMediaSupplement: true, appFallback: true })
    expect(result.data.aweme_detail).toMatchObject(legacy)
    expect(state.cookieWeb).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID })
    expect(state.nativeWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: ID })
    expect(state.cookiePrimary).not.toHaveBeenCalled()
    expect(state.guestPrimary).not.toHaveBeenCalled()
    expect(state.guestWeb).not.toHaveBeenCalled()
  })
})
