import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  requests: [] as Array<{ url: string; timeout?: number; proxy: unknown; headers: Record<string, unknown>; body?: unknown }>,
  bilibiliCode: 0,
  appEmptyResponse: false,
  douyinResponse: undefined as ((url: URL, mobile: boolean) => { data: unknown; status?: number }) | undefined,
  config: {
    amagi: {
      timeout: 12345,
      'User-Agent': 'web-browser-agent',
      proxy: { switch: true, protocol: 'http', host: 'proxy.test', port: 9000 },
      cookies: { bilibili: 'SESSDATA=bili-test', douyin: 'sessionid=web-test', kuaishou: '', xiaohongshu: '' }
    },
    douyin: { switch: true },
    laboratory: { douyinApp: { commandParse: true, dailyWork: false, appComments: false, signUrl: 'http://signer.test' } }
  }
}))

// 使用真实默认工厂和执行管线，仅替换外部 HTTP，并导入测试游客快照以避免注册与文件读写。
vi.mock('@ikenxuan/amagi', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@ikenxuan/amagi')>()
  const session: import('@ikenxuan/amagi').DouyinAppGuestSnapshot = {
    version: 1,
    device: {
      device_id: '123456789',
      install_id: '987654321',
      openudid: '0123456789abcdef',
      cdid: '00000000-0000-0000-0000-000000000001',
      clientudid: '00000000-0000-0000-0000-000000000002',
      x_tt_dt: '',
      user_agent: 'com.ss.android.ugc.aweme/400700 (Linux; Android 14; zh; TestPhone)',
      profile: {
        device_type: 'TestPhone',
        device_brand: 'fixture',
        ac: 'wifi',
        channel: 'aweGW',
        language: 'zh',
        os_api: '34',
        os_version: '14',
        resolution: '1080*2400',
        dpi: '480',
        first_launch_timestamp: '1700000000',
        host_abi: 'arm64-v8a'
      }
    },
    cookies: { cookies: [{ key: 'ttwid', value: 'app-test', domain: 'snssdk.com', path: '/', secure: true, hostOnly: false }] },
    refreshedAt: Date.now()
  }
  const adapter: import('axios').AxiosAdapter = async (config) => {
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
    runtime.requests.push({ url: config.url!, timeout: config.timeout, proxy: config.proxy, headers: config.headers.toJSON(), body })
    const url = new URL(config.url!)
    const mobile = String(config.headers.get('User-Agent')).includes('Mobile')
    const override = url.hostname !== 'signer.test' ? runtime.douyinResponse?.(url, mobile) : undefined
    const data = override
      ? override.data
      : url.hostname === 'signer.test'
        ? {
            ok: true,
            signObject: {
              url: body.url,
              app_version: body.app_version,
              method: body.method,
              headers: { ...body.headers, 'X-Khan': 'fixture-signature' }
            }
          }
        : url.pathname === '/aweme/v2/platform/share/command/trans/'
          ? runtime.appEmptyResponse
            ? ''
            : '{"status_code":0,"extra_info":{"object_id":1000000000000000001}}'
          : url.pathname === '/aweme/share/carrier/parse/'
            ? runtime.appEmptyResponse
              ? ''
              : '{"status_code":0,"data":{"schema":"aweme://aweme/detail/?item_id=1000000000000000001"}}'
            : { code: runtime.bilibiliCode, message: runtime.bilibiliCode === 0 ? '0' : '账号未登录', data: { isLogin: true } }
    return { status: override?.status ?? 200, statusText: 'OK', headers: {}, config, data }
  }
  return {
    ...sdk,
    default: (options: import('@ikenxuan/amagi').ClientOptions) =>
      sdk.default({
        ...options,
        request: { ...options.request, adapter },
        douyin: { ...options.douyin, app: { ...options.douyin?.app, session } }
      })
  }
})

vi.mock('@/module/utils/config/Config', () => ({ Config: runtime.config }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('@/module/utils/amagi/douyinShare', () => ({
  getDouyinAppSignerBaseUrl: () => 'http://signer.test',
  prepareDouyinShareDataFile: () => 'test-only-session.json'
}))
vi.mock('@/module/utils/RiskVerify', () => ({ handleRiskChallenge: vi.fn().mockResolvedValue(false) }))
vi.mock('@/module/utils/common/Common', () => ({ Common: { tempDri: {} } }))
vi.mock('@/module/utils/common/Base', () => ({ downloadFile: vi.fn() }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: vi.fn() }))
vi.mock('@/module/utils/media/ImageHelper', () => ({ processImageUrl: async (url: string) => url, processLocalImageFile: vi.fn() }))
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getHeaders = async () => ({ 'content-type': 'image/jpeg' })
  }
}))

import { AmagiBase, AmagiError, bilibiliApi, douyinAppApi, getAmagiClient } from '@/module/utils/amagi/client'
import { fetchDouyinCommentReplies, fetchDouyinComments } from '@/platform/douyin/content/commentApi'
import { douyinComments } from '@/platform/douyin/content/comments'
import { getDouyinImageStickerOverlays } from '@/platform/douyin/content/image'
import { selectDouyinVideoSource } from '@/platform/douyin/content/videoQuality'
import { fetchDouyinWork } from '@/platform/douyin/content/work'
import { resolveDouyinShareCommand } from '@/platform/douyin/share/shareCommand'

describe('默认工厂的真实 SDK 请求回归', () => {
  beforeEach(() => {
    runtime.requests.length = 0
    runtime.bilibiliCode = 0
    runtime.appEmptyResponse = false
    runtime.douyinResponse = undefined
  })

  it('Web 继承插件 Cookie/UA/代理，App 送签和发送均不混入这些浏览器身份', async () => {
    expect((await bilibiliApi.auth.status()).success).toBe(true)
    const web = runtime.requests[0]
    expect(web.timeout).toBe(12345)
    expect(web.headers).toMatchObject({ Cookie: 'SESSDATA=bili-test', 'User-Agent': 'web-browser-agent' })
    expect(web.proxy).toMatchObject({ host: 'proxy.test', port: 9000 })

    expect(douyinAppApi.guest).toBe(getAmagiClient().douyin.app.guest)
    const result = await douyinAppApi.commandTrans({ command: 'abc123' })
    expect(result.success).toBe(true)
    expect(result.data?.extra_info?.object_id).toBe('1000000000000000001')
    expect(runtime.requests).toHaveLength(3)
    const [signing, platform] = runtime.requests.slice(1)
    for (const request of [signing, platform]) {
      expect(request.timeout).toBe(12345)
      expect(request.proxy).toBe(false)
      expect(request.headers.Cookie).not.toBe('SESSDATA=bili-test')
      expect(request.headers.Cookie).not.toBe('sessionid=web-test')
      expect(request.headers['User-Agent']).not.toBe('web-browser-agent')
    }
    expect(new URL(platform.url).searchParams.get('command')).toBe('abc123')
    expect(signing.headers.Cookie).toBeUndefined()
    expect(platform.headers.Cookie).toBe('ttwid=app-test')
    expect(platform.headers['x-vc-bdturing-sdk-version']).toBe('4.2.1.cn')
    expect(signing.body).toMatchObject({ headers: { 'x-vc-bdturing-sdk-version': '4.2.1.cn' } })
  })

  it('口令解析只调用匿名分享载体接口，空响应仍保留实际 HTTP 状态的诊断', async () => {
    runtime.appEmptyResponse = true
    await expect(resolveDouyinShareCommand('abc123')).rejects.toMatchObject({
      name: 'AmagiError',
      amagiCode: 'EMPTY_RESPONSE',
      httpStatus: 200,
      envelope: { meta: { endpoint: 'douyin.appShareCarrierParse' } }
    })
    expect(runtime.requests).toHaveLength(1)
    expect(new URL(runtime.requests[0].url).pathname).toBe('/aweme/share/carrier/parse/')
    expect(new URL(runtime.requests[0].url).searchParams.get('code_info')).toBe('abc123')
  })

  it('真实 auth 端点失败转成 AmagiError，原始客户端仍返回失败信封', async () => {
    runtime.bilibiliCode = -101
    await expect(bilibiliApi.auth.status()).rejects.toMatchObject({ name: 'AmagiError', code: -101, kind: 'auth' })
    const result = await getAmagiClient().bilibili.auth.status()
    expect(result.success).toBe(false)
    expect(result.error?.platform?.code).toBe(-101)
  })

  it('request 的信封轨仍返回失败结果，axios 轨仍抛 AxiosError，不被业务代理接管', async () => {
    runtime.bilibiliCode = -101
    const request = bilibiliApi.request
    expect(request).toBe(getAmagiClient().bilibili.request)
    const result = await request.get('https://api.bilibili.com/x/web-interface/nav')
    expect(result.success).toBe(false)
    expect(result.error?.kind).toBe('auth')
    const error = await request.axios.get('https://api.bilibili.com/x/web-interface/nav').catch((cause: unknown) => cause)
    expect(error).toMatchObject({ isAxiosError: true, response: { data: { success: false } } })
    expect(error).not.toBeInstanceOf(AmagiError)
  })
})

describe('抖音 Web 迁移：真实 SDK 到媒体及评论消费', () => {
  const awemeId = '1000000000000000002'
  const address = {
    uri: 'video-source',
    url_list: ['https://media.example.test/video.mp4'],
    width: 1080,
    height: 1920,
    data_size: 1048576,
    url_key: 'h264_1080p'
  }
  const rate = { format: 'mp4', is_bytevc1: 0, video_extra: '{"definition":"1080p"}', play_addr: address }
  const work = {
    aweme_id: awemeId,
    aweme_type: 0,
    desc: '测试作品',
    author: { nickname: '作者', sec_uid: 'author-id' },
    statistics: {},
    create_time: 1700000000,
    video: { duration: 1000, bit_rate: [rate], play_addr: address }
  }
  const stickerlessAlbum = {
    ...work,
    aweme_type: 68,
    images: [{ uri: 'image-1', clip_type: 2, url_list: ['https://media.example.test/photo.jpg'] }],
    interaction_stickers: null
  }
  const api = () => new AmagiBase().amagi.douyin
  const platformRequests = () => runtime.requests.filter(({ url }) => new URL(url).hostname !== 'signer.test')
  const noSigner = () => expect(runtime.requests.every(({ url }) => new URL(url).hostname !== 'signer.test')).toBe(true)

  beforeEach(() => {
    runtime.requests.length = 0
    runtime.douyinResponse = undefined
  })

  it('移动 Web 扩展详情与桌面 Web 完整码率合并后，仍选出相同视频源', async () => {
    runtime.douyinResponse = (_, mobile) => ({
      data: {
        status_code: 0,
        aweme_detail: mobile ? { ...work, ip_attribution: '上海', is_story: 1, video: { duration: 1000, play_addr: address } } : work
      }
    })

    const result = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })
    expect(result.data.aweme_detail).toMatchObject({
      is_story: 1,
      ip_attribution: '上海',
      publication: { ip_location: '上海' }
    })
    expect(selectDouyinVideoSource(result.data.aweme_detail.video!, '1080p')?.play_addr.url_list).toEqual(address.url_list)
    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual([
      '/aweme/v1/web/aweme/detail/',
      '/aweme/v1/web/aweme/detail/'
    ])
    expect(platformRequests().map(({ url }) => new URL(url).searchParams.get('aid'))).toEqual(['6383', '6383'])
    expect(runtime.requests[0].headers['User-Agent']).toContain('Mobile')
    expect(runtime.requests[1].headers['User-Agent']).not.toContain('Mobile')
    noSigner()
  })

  it('移动 Web 遇到来源限制时，用普通 Web 确认同一作品', async () => {
    runtime.douyinResponse = (_, mobile) =>
      mobile
        ? { data: { status_code: 0, filter_detail: { filter_reason: 'base_charge_limit_source' } } }
        : { data: { status_code: 0, aweme_detail: work } }

    const result = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })

    expect(result.data.aweme_detail.aweme_id).toBe(awemeId)
    expect(selectDouyinVideoSource(result.data.aweme_detail.video!, '1080p')?.play_addr.url_list).toEqual(address.url_list)
    expect(platformRequests()).toHaveLength(2)
    expect(runtime.requests.some(({ url }) => new URL(url).hostname === 'signer.test')).toBe(false)
  })

  it('普通 Web 也返回来源限制时保留原错误，不继续调用 App', async () => {
    runtime.douyinResponse = () => ({ data: { status_code: 0, filter_detail: { filter_reason: 'base_charge_limit_source' } } })

    await expect(fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })).rejects.toMatchObject({
      amagiCode: 'SOURCE_RESTRICTED',
      kind: 'forbidden'
    })
    expect(platformRequests()).toHaveLength(2)
    noSigner()
  })

  it('桌面 Web 缺少播放地址时保留移动 Web 的可播主地址', async () => {
    runtime.douyinResponse = (_, mobile) => ({
      data: {
        status_code: 0,
        aweme_detail: {
          ...work,
          video: mobile ? { duration: 1000, play_addr: address } : { duration: 1000, bit_rate: [], play_addr: { uri: '', url_list: [] } }
        }
      }
    })

    const result = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })

    expect(selectDouyinVideoSource(result.data.aweme_detail.video!, '1080p')?.play_addr.url_list).toEqual(address.url_list)
    expect(platformRequests()).toHaveLength(2)
    noSigner()
  })

  it('图集扩展字段保留贴字，slidesinfo 以图片 URI 补齐空的视频对象', async () => {
    runtime.douyinResponse = (url) => {
      const images = [{ uri: 'image-1', url_list: ['https://media.example.test/photo.jpg'], clip_type: 5, video: {} }]
      return {
        data:
          url.hostname === 'www.iesdouyin.com'
            ? { status_code: 0, aweme_details: [{ aweme_id: awemeId, images: [{ ...images[0], video: { play_addr: address } }] }] }
            : {
                status_code: 0,
                aweme_detail: {
                  ...work,
                  aweme_type: 68,
                  images,
                  interaction_stickers: [
                    { image_index: 0, track_info: '[{"x":0.1,"y":0.2,"w":0.3,"h":0.1}]', tag_interaction: { title: '贴字' } }
                  ]
                }
              }
      }
    }

    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true })
    expect(data.aweme_detail.images?.[0].video?.play_addr_h264?.uri).toBe(address.uri)
    expect(getDouyinImageStickerOverlays(data.aweme_detail.interaction_stickers, undefined, 0)[0]?.text).toBe('贴字')
    expect(platformRequests()).toHaveLength(3)
    noSigner()
  })

  it('移动 Web 和 slidesinfo 都缺动态图媒体时才使用 App 作品详情', async () => {
    runtime.douyinResponse = (url) => {
      if (url.hostname === 'www.iesdouyin.com') {
        return {
          data: { status_code: 0, aweme_details: [{ aweme_id: awemeId, images: [{ uri: 'image-1', clip_type: 5, url_list: [] }] }] }
        }
      }
      if (url.pathname.includes('/web/')) {
        return {
          data: {
            status_code: 0,
            aweme_detail: {
              ...work,
              aweme_type: 68,
              images: [{ uri: 'image-1', clip_type: 5, url_list: ['https://media.example.test/photo.jpg'], video: {} }]
            }
          }
        }
      }
      return { data: { status_code: 0, aweme_detail: { ...work, aweme_type: 68, images: [{ clip_type: 5, url_list: [] }] } } }
    }

    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })

    expect(data.aweme_detail.aweme_type).toBe(68)
    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual([
      '/aweme/v1/web/aweme/detail/',
      '/aweme/v1/web/aweme/detail/',
      '/web/api/v2/aweme/slidesinfo/',
      '/aweme/v1/aweme/detail/'
    ])
  })

  it('移动 Web 封面和桌面 Web 正文一起交付文章消费', async () => {
    runtime.douyinResponse = (_, mobile) => ({
      data: {
        status_code: 0,
        aweme_detail: {
          ...work,
          aweme_type: 163,
          article_info: {
            article_title: '文章',
            article_content: mobile ? '{}' : '{"markdown":"完整正文"}',
            fe_data: JSON.stringify({
              head_poster_list: { url_list: [mobile ? 'mobile-cover' : 'desktop-cover'] }
            })
          }
        }
      }
    })
    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true })

    expect(JSON.parse(data.aweme_detail.article_info!.article_content).markdown).toBe('完整正文')
    expect(JSON.parse(data.aweme_detail.article_info!.fe_data).head_poster_list.url_list).toEqual(['mobile-cover'])
    noSigner()
  })

  it.each([null, { ...work, aweme_id: '1000000000000000003' }])('Web 无目标详情时才调用原生 App，拒绝串用其他作品：%j', async (detail) => {
    runtime.douyinResponse = (url) => ({ data: { status_code: 0, aweme_detail: url.pathname.includes('/web/') ? detail : work } })
    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })

    expect(data.aweme_detail.aweme_id).toBe(awemeId)
    expect(platformRequests().at(-1)?.url).toContain('/aweme/v1/aweme/detail/')
    expect(runtime.requests.some(({ url }) => new URL(url).hostname === 'signer.test')).toBe(true)
  })

  it('Web 返回作品但没有视频媒体时仍能回退 App', async () => {
    runtime.douyinResponse = (url) => ({
      data: {
        status_code: 0,
        aweme_detail: url.pathname.includes('/web/') ? { ...work, video: { duration: 1000 } } : work
      }
    })
    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })

    expect(selectDouyinVideoSource(data.aweme_detail.video!, '1080p')?.play_addr.url_list).toEqual(address.url_list)
    expect(platformRequests().at(-1)?.url).toContain('/aweme/v1/aweme/detail/')
  })

  it('已有 Web Cookie 可免原生签名回退 App 详情', async () => {
    runtime.douyinResponse = (url) => ({ data: { status_code: 0, aweme_detail: url.pathname.includes('/web/') ? null : work } })
    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, webCookieFallback: true, appFallback: true })

    expect(data.aweme_detail.aweme_id).toBe(awemeId)
    expect(platformRequests().at(-1)?.headers.Cookie).toContain('sessionid=web-test')
    noSigner()
  })

  it('未允许 App 回退时保留 Web 不可用异常', async () => {
    runtime.douyinResponse = () => ({ data: { status_code: 0, aweme_detail: null } })

    await expect(fetchDouyinWork(api(), awemeId, { preferMobile: true })).rejects.toMatchObject({ amagiCode: 'NOT_FOUND' })
    noSigner()
    expect(platformRequests()).toHaveLength(2)
  })

  it('普通 Web 详情明确不可用时才按签名配置回退 App', async () => {
    runtime.douyinResponse = (url) =>
      url.pathname.includes('/web/') ? { status: 404, data: {} } : { data: { status_code: 0, aweme_detail: work } }

    const result = await fetchDouyinWork(api(), awemeId, { appFallback: true })

    expect(result.data.aweme_detail.aweme_id).toBe(awemeId)
    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual(['/aweme/v1/web/aweme/detail/', '/aweme/v1/aweme/detail/'])
    expect(runtime.requests.some(({ url }) => new URL(url).hostname === 'signer.test')).toBe(true)
  })

  it.each([403, 429, 500])('HTTP %i 不换 App 接口重试', async (status) => {
    runtime.douyinResponse = () => ({
      status,
      data: status === 403 ? { filter_detail: { filter_reason: 'filtered' } } : {}
    })

    await expect(fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true })).rejects.toMatchObject({ httpStatus: status })
    expect(platformRequests()).toHaveLength(1)
    noSigner()
  })

  it.each([403, 429])('桌面 Web 返回 HTTP %i 时保留移动 Web 原图，不调用 App 补贴字', async (status) => {
    runtime.douyinResponse = (_, mobile) => (mobile ? { data: { status_code: 0, aweme_detail: stickerlessAlbum } } : { status, data: {} })

    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true, supplementImageStickers: true })

    expect(data.aweme_detail.images).toEqual(stickerlessAlbum.images)
    expect(data.aweme_detail.interaction_stickers).toBeNull()
    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual([
      '/aweme/v1/web/aweme/detail/',
      '/aweme/v1/web/aweme/detail/'
    ])
    noSigner()
  })

  it('两个 Web 详情都缺贴字时只调用一次 App 补贴字', async () => {
    const appAlbum = {
      ...stickerlessAlbum,
      interaction_stickers: [{ image_index: 0, track_info: '[{"x":0.1,"y":0.2,"w":0.3,"h":0.1}]', tag_interaction: { title: '贴字' } }]
    }
    runtime.douyinResponse = (url) => ({
      data: { status_code: 0, aweme_detail: url.pathname === '/aweme/v1/aweme/detail/' ? appAlbum : stickerlessAlbum }
    })

    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, appFallback: true, supplementImageStickers: true })
    const detail = data.aweme_detail

    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual([
      '/aweme/v1/web/aweme/detail/',
      '/aweme/v1/web/aweme/detail/',
      '/aweme/v1/aweme/detail/'
    ])
    expect(getDouyinImageStickerOverlays(detail.interaction_stickers, detail.images?.[0].interaction_stickers, 0)[0]?.text).toBe('贴字')
  })

  it('仅用 Web Cookie 从 aweme/awemeId 详情补贴字，按 URI 归回 Web 图片', async () => {
    const images = [...stickerlessAlbum.images, { uri: 'image-2', clip_type: 2, url_list: ['https://media.example.test/second.jpg'] }]
    const aweme = {
      awemeId,
      images: [{ uri: 'image-2' }, { uri: 'image-1' }],
      interaction_stickers: [
        { image_index: 0, track_info: '[{"x":0.1,"y":0.2,"w":0.3,"h":0.1}]', tag_interaction: { title: '第二张贴字' } }
      ]
    }
    runtime.douyinResponse = (url) => ({
      data: url.pathname.includes('/web/') ? { status_code: 0, aweme_detail: { ...stickerlessAlbum, images } } : { status_code: 0, aweme }
    })

    const { data } = await fetchDouyinWork(api(), awemeId, { preferMobile: true, webCookieFallback: true, supplementImageStickers: true })
    const detail = data.aweme_detail

    expect(platformRequests()).toHaveLength(3)
    expect(platformRequests().at(-1)?.headers.Cookie).toBe(runtime.config.amagi.cookies.douyin)
    noSigner()
    expect(detail.images).toMatchObject(images)
    expect(getDouyinImageStickerOverlays(detail.interaction_stickers, detail.images?.[0].interaction_stickers, 0)).toEqual([])
    expect(getDouyinImageStickerOverlays(detail.interaction_stickers, detail.images?.[1].interaction_stickers, 1)).toMatchObject([
      { text: '第二张贴字' }
    ])
  })

  it('评论 Web 不可用时才回 App，且 App 请求使用独立签名身份', async () => {
    runtime.douyinResponse = (url) =>
      url.pathname.includes('/web/comment/')
        ? { status: 404, data: {} }
        : { data: { status_code: 0, comments: [], has_more: 0, cursor: 0, total: 0 } }

    const result = await fetchDouyinComments(api(), { aweme_id: awemeId, number: 1 }, true, true)

    expect(result.options.app).toBe(true)
    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual(['/aweme/v1/web/comment/list/', '/aweme/v2/comment/list/'])
    expect(runtime.requests.some(({ url }) => new URL(url).hostname === 'signer.test')).toBe(true)
  })

  it('回复 Web 不可用时按一级评论来源回退 App 回复', async () => {
    runtime.douyinResponse = (url) =>
      url.pathname.includes('/web/comment/')
        ? { status: 404, data: {} }
        : { data: { status_code: 0, comments: [], has_more: 0, cursor: 0, total: 0 } }

    const result = await fetchDouyinCommentReplies(
      api(),
      { aweme_id: awemeId, comment_id: 'comment-1', number: 1 },
      {
        app: false,
        requestMode: 'web-mobile',
        appFallback: true
      }
    )

    expect(result.data.comments).toEqual([])
    expect(platformRequests().map(({ url }) => new URL(url).pathname)).toEqual([
      '/aweme/v1/web/comment/list/reply/',
      '/aweme/v1/comment/list/reply/'
    ])
    expect(runtime.requests.some(({ url }) => new URL(url).hostname === 'signer.test')).toBe(true)
  })

  it('评论移动 Web 风控响应不尝试桌面 Web 或 App', async () => {
    runtime.douyinResponse = (url) => ({ status: url.pathname.includes('/web/comment/') ? 403 : 200, data: {} })

    await expect(fetchDouyinComments(api(), { aweme_id: awemeId, number: 1 }, true, true)).rejects.toMatchObject({ httpStatus: 403 })
    expect(platformRequests()).toHaveLength(1)
    noSigner()
  })

  it('移动 Web 一级评论、回复到富文本/多图/Live Photo 的消费与 App 一致', async () => {
    const comment = {
      cid: '1000000000000000004',
      aweme_id: awemeId,
      text: '评论[赞]',
      user: { nickname: '用户' },
      digg_count: 3,
      create_time: 1700000000,
      text_extra: [],
      image_list: [
        { origin_url: { url_list: ['https://media.example.test/image.jpg'] } },
        {
          origin_url: { url_list: ['https://media.example.test/live.jpg'] },
          live_video: { url_list: ['https://media.example.test/live.mp4'] }
        }
      ]
    }
    runtime.douyinResponse = (url) => ({
      data: {
        status_code: 0,
        has_more: 0,
        cursor: 0,
        total: 1,
        comments: [{ ...comment, ...(url.pathname.includes('reply') ? { cid: '1000000000000000005', text: '回复[赞]' } : {}) }]
      }
    })
    const mobile = await fetchDouyinComments(api(), { aweme_id: awemeId, number: 1 }, true, true)
    const emoji = [{ name: '[赞]', url: 'https://media.example.test/emoji.png' }]
    const mobileParsed = await douyinComments(mobile.result.data, emoji, mobile.options)
    const mobileRequests = [...platformRequests()]
    noSigner()

    const app = await api().app.comments({ aweme_id: awemeId, number: 1 })
    const appParsed = await douyinComments(app.data, emoji, { app: true })
    expect(mobileParsed).toEqual(appParsed)
    expect(mobileParsed.CommentsData[0].commentimages).toHaveLength(2)
    expect(mobileParsed.CommentsData[0].commentImageLivePhotos).toEqual([false, true])
    expect(mobileParsed.CommentsData[0].replyComment?.[0].imageLivePhotos).toEqual([false, true])
    expect(mobileRequests.map(({ url }) => new URL(url).pathname)).toEqual([
      '/aweme/v1/web/comment/list/',
      '/aweme/v1/web/comment/list/reply/'
    ])
    for (const { url, headers } of mobileRequests) {
      expect(new URL(url).searchParams.get('aid')).toBe('6383')
      expect(headers['User-Agent']).toContain('Mobile')
    }
  })

  it('匿名口令解析原样发送输入、只请求默认载体一次且无需签名与游客注册', async () => {
    const input = '  ︽︽MockCommand01※※  '
    runtime.douyinResponse = () => ({
      data: {
        status_code: 0,
        data: {
          schema: `aweme://aweme/detail/?item_id=${awemeId}`
        }
      }
    })

    await expect(resolveDouyinShareCommand(input)).resolves.toBe(awemeId)
    expect(platformRequests()).toHaveLength(1)
    expect(new URL(platformRequests()[0].url).searchParams.get('carrier_type')).toBe('3')
    expect(new URL(platformRequests()[0].url).searchParams.get('code_info')).toBe(input)
    noSigner()
  })

  it('匿名口令接口拒绝输入时保留平台错误且不请求其他接口', async () => {
    runtime.douyinResponse = () => ({ data: { status_code: 100002, data: { message: 'code_info 参数不合法' } } })

    await expect(resolveDouyinShareCommand('MockCommand01')).rejects.toMatchObject({
      name: 'AmagiError',
      code: 100002,
      envelope: { meta: { endpoint: 'douyin.appShareCarrierParse' } }
    })
    expect(platformRequests()).toHaveLength(1)
    expect(new URL(platformRequests()[0].url).pathname).toBe('/aweme/share/carrier/parse/')
    noSigner()
  })
})
