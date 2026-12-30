import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  getHeaders: vi.fn(),
  returnResult: vi.fn(),
  decode: vi.fn(),
  encode: vi.fn()
}))

vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    constructor(_options: unknown) {}

    getHeaders = runtime.getHeaders
    returnResult = runtime.returnResult
  }
}))
vi.mock('heic-decode', () => ({ default: runtime.decode }))
vi.mock('jpeg-js', () => ({ default: { encode: runtime.encode } }))

import {
  getDouyinImageStickerOverlays,
  getDouyinStaticImageUrl,
  isHeicDouyinImageUrl,
  pickChromiumImageUrl,
  processDouyinImageUrl,
  resolveDouyinWorkCoverUrl
} from '@/platform/douyin/content/image'
import { getWorkCoverCandidates, getWorkCoverUrl, getWorkTypeInfo } from '@/platform/douyin/content/workType'

describe('抖音图片浏览器兼容处理', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.getHeaders.mockResolvedValue({ 'content-type': 'image/heic' })
    runtime.returnResult.mockResolvedValue({ data: Buffer.from([0x00, 0x01]) })
    runtime.decode.mockResolvedValue({ data: new Uint8Array([0xff, 0xff, 0xff, 0xff]), width: 1, height: 1 })
    runtime.encode.mockReturnValue({ data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })
  })

  it('将 HEIC 图片解码并编码为浏览器可显示的 JPEG Data URL', async () => {
    const result = await processDouyinImageUrl('https://example.test/article-cover')

    expect(runtime.decode).toHaveBeenCalledExactlyOnceWith({ buffer: Buffer.from([0x00, 0x01]) })
    expect(runtime.encode).toHaveBeenCalledExactlyOnceWith(
      {
        data: Buffer.from([0xff, 0xff, 0xff, 0xff]),
        width: 1,
        height: 1
      },
      90
    )
    expect(result).toBe('data:image/jpeg;base64,/9j/2Q==')
  })

  it('HEIC 封面地址直接下载转码，不依赖不稳定的 HEAD 响应', async () => {
    const result = await processDouyinImageUrl('https://example.test/article-cover.heic', { forceKnownHeic: true })

    expect(runtime.getHeaders).not.toHaveBeenCalled()
    expect(runtime.returnResult).toHaveBeenCalledTimes(1)
    expect(result).toBe('data:image/jpeg;base64,/9j/2Q==')
  })

  it('调用方未要求强制转码时仍按响应 MIME 判断，保护评论图片原有处理方式', async () => {
    runtime.getHeaders.mockResolvedValue({ 'content-type': 'image/png' })

    const result = await processDouyinImageUrl('https://example.test/comment.heic')

    expect(result).toBe('https://example.test/comment.heic')
    expect(runtime.getHeaders).toHaveBeenCalledTimes(1)
    expect(runtime.returnResult).not.toHaveBeenCalled()
  })

  it('其他浏览器支持的图片类型保留原始 URL，不重复下载', async () => {
    runtime.getHeaders.mockResolvedValue({ 'content-type': 'image/jpeg; charset=binary' })

    const result = await processDouyinImageUrl('https://example.test/article-cover.jpg')

    expect(result).toBe('https://example.test/article-cover.jpg')
    expect(runtime.decode).not.toHaveBeenCalled()
    expect(runtime.returnResult).not.toHaveBeenCalled()
  })
})

describe('抖音静态图片候选筛选', () => {
  it.each([
    'https://p26.douyinpic.com/tos-cn-v/test~tplv-dy-resize:200:q75.heic?biz_tag=aweme_music',
    'https://cdn.example.test/avatar.HEIC?sign=abc',
    'https://cdn.example.test/avatar.heif',
    'https://cdn.example.test/image?format=heic',
    'https://cdn.example.test/image?content_type=image%2Fheif',
    'data:image/heic;base64,AAAA'
  ])('识别 Chromium 不支持的 HEIC/HEIF 链接: %s', (url) => {
    expect(isHeicDouyinImageUrl(url)).toBe(true)
  })

  it('不把主机名或签名参数中偶然包含 heic 的 JPEG 错判为 HEIC', () => {
    expect(isHeicDouyinImageUrl('https://heic.example.test/avatar.jpg?signature=heic')).toBe(false)
  })

  it('跳过 HEIC 候选并按原优先级选中可显示图片', () => {
    const heic = 'https://cdn.example.test/avatar.heic'
    const jpg = 'https://cdn.example.test/avatar.jpg'
    const png = 'https://cdn.example.test/avatar.png'

    expect(pickChromiumImageUrl(heic, jpg, png)).toBe(jpg)
  })

  it('所有候选都是 HEIC 时返回 undefined，不把坏链接传给模板', () => {
    expect(pickChromiumImageUrl('https://cdn.example.test/a.heic', 'https://cdn.example.test/b.heif')).toBeUndefined()
  })

  it('只把图文作品的第一张图片作为封面候选', () => {
    const firstImage = 'https://cdn.example.test/first.heic'
    const secondImage = 'https://cdn.example.test/second.jpg'
    const workType = { mainType: 'image', isImage: true }
    const data = { images: [{ url_list: [firstImage] }, { url_list: [secondImage] }] }

    expect(getWorkCoverCandidates(workType as never, data as never)).toEqual([firstImage])
    expect(getWorkCoverUrl(workType as never, data as never)).toBe('')
  })

  it('原比例作者封面即使只有 360p 也优先于首帧、裁切图和不同源的动态图', () => {
    const authorCover = 'https://cdn.example.test/poster~tplv-dy-360p.jpeg'
    const video = {
      cover_original_scale: { uri: 'tos-cn-i-dy/poster', url_list: [authorCover] },
      origin_cover: { url_list: ['https://cdn.example.test/first-frame.jpg'] },
      cover: { url_list: ['https://cdn.example.test/cropped-frame.jpg'] },
      dynamic_cover: { uri: 'tos-cn-i-dy/other', url_list: ['https://cdn.example.test/other.webp'] },
      animated_cover: { url_list: ['https://cdn.example.test/animated.webp'] }
    }

    expect(getWorkCoverUrl(getWorkTypeInfo({}), { video })).toBe(authorCover)
  })

  it('同一作者封面的原图优先于 360p 缩略图，不可显示时仍回退到同一张图', () => {
    const uri = 'tos-cn-i-dy/poster'
    const full = 'https://cdn.example.test/obj/tos-cn-i-dy/poster'
    const scaled = 'https://cdn.example.test/poster~tplv-dy-360p.jpeg'
    const video = {
      cover_original_scale: { uri, url_list: [scaled] },
      dynamic_cover: { uri, url_list: [full] },
      origin_cover: { url_list: ['https://cdn.example.test/first-frame.jpg'] }
    }

    expect(getWorkCoverUrl(getWorkTypeInfo({}), { video })).toBe(full)
    video.dynamic_cover.url_list = [`${full}.heic`]
    expect(getWorkCoverUrl(getWorkTypeInfo({}), { video })).toBe(scaled)
  })

  it('没有明确的作者原图时先取静态封面，再回退到原始帧和动态截图', () => {
    const cover = 'https://cdn.example.test/cover.jpg'
    const frame = 'https://cdn.example.test/first-frame.jpg'
    const animated = 'https://cdn.example.test/animated.webp'
    const video = {
      cover_original_scale: { url_list: [] },
      cover: { url_list: [cover] },
      origin_cover: { url_list: [frame] },
      animated_cover: { url_list: [animated] }
    }

    expect(getWorkCoverCandidates(getWorkTypeInfo({}), { video })).toEqual([cover, frame, animated])
  })

  it.each([
    {
      name: '视频封面',
      workType: { mainType: 'video', isVideo: true },
      data: { video: { cover: { url_list: ['https://cdn.example.test/cover.heic', 'https://cdn.example.test/cover.jpg'] } } }
    },
    {
      name: '图文封面',
      workType: { mainType: 'image', isImage: true },
      data: { images: [{ url_list: ['https://cdn.example.test/cover.heic', 'https://cdn.example.test/cover.jpg'] }] }
    },
    {
      name: '文章头图',
      workType: { mainType: 'article', isArticle: true },
      data: {
        article_info: {
          fe_data: JSON.stringify({
            head_poster_list: { url_list: ['https://cdn.example.test/cover.heic', 'https://cdn.example.test/cover.jpg'] }
          })
        }
      }
    }
  ] as const)('$name 跳过 HEIC 并回退到兼容候选', ({ workType, data }) => {
    expect(getWorkCoverUrl(workType as never, data as never)).toBe('https://cdn.example.test/cover.jpg')
  })
})

describe('抖音图文静态图候选', () => {
  it('live 图优先选择第三候选 JPEG，跳过前面的 VVC 容器', () => {
    const vvc = 'https://cdn.example.test/_offtrans__2160x4034_vvic~tplv-origin.image?sc=image'
    const jpeg = 'https://cdn.example.test/aweme-images-ds-rs-v1:1440:2690:q80.jpeg?sc=image'

    expect(getDouyinStaticImageUrl({ url_list: [vvc, vvc, jpeg] })).toBe(jpeg)
  })
})
describe('抖音图文贴字映射', () => {
  const track = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify([
      {
        checked_position: false,
        end_time: 0,
        global_h: 0.030428769,
        global_height: 1446,
        global_w: 0.16666667,
        global_width: 720,
        global_x: 0.71598226,
        global_y: 0.44358507,
        h: 0.045844525,
        r: 0,
        s: 1,
        start_time: 0,
        w: 0.16666667,
        x: 0.7159,
        y: 0.415,
        p: -1,
        ...overrides
      }
    ])

  it('使用从 0 开始的图片索引，并合并图片级贴字', () => {
    const firstTrack = track()
    const secondTrack = track({ x: 0.1, y: 0.2 })
    const workStickers = [
      { image_index: 0, track_info: firstTrack, tag_interaction: { title: '第一张', custom_tag: { name: '第一张' } } },
      { image_index: 1, track_info: secondTrack, tag_interaction: { title: '第二张', custom_tag: { name: '第二张' } } }
    ]
    const imageStickers = [
      { image_index: 1, track_info: secondTrack, tag_interaction: { title: '第二张', custom_tag: { name: '第二张' } } }
    ]

    expect(getDouyinImageStickerOverlays(workStickers as never, undefined, 0)).toEqual([
      expect.objectContaining({ text: '第一张', x: 0.7159, y: 0.415, width: 0.16666667, height: 0.045844525 })
    ])
    expect(getDouyinImageStickerOverlays(workStickers as never, imageStickers as never, 1)).toEqual([
      expect.objectContaining({ text: '第二张', x: 0.1, y: 0.2 })
    ])
  })

  it('标题为空时回退到自定义名称，并过滤无位置、空白和重复贴字', () => {
    const validTrack = track({ x: 0.2, y: 0.3 })
    const stickers = [
      { image_index: 0, track_info: validTrack, tag_interaction: { title: '  第一张  ', custom_tag: { name: '自定义名称' } } },
      { image_index: 0, track_info: validTrack, tag_interaction: { title: '第一张', custom_tag: { name: '其他名称' } } },
      { image_index: 0, track_info: validTrack, tag_interaction: { title: ' ', custom_tag: { name: ' 备用名称 ' } } },
      { image_index: 0, track_info: validTrack, tag_interaction: { title: ' ', custom_tag: { name: ' ' } } },
      { image_index: 0, track_info: '{invalid', tag_interaction: { title: '无位置', custom_tag: { name: '无位置' } } }
    ]

    expect(getDouyinImageStickerOverlays(stickers as never, undefined, 0)).toEqual([
      expect.objectContaining({ text: '第一张' }),
      expect.objectContaining({ text: '备用名称' })
    ])
  })

  it('解析旋转、缩放和 sticker_config 中的可用样式', () => {
    const stickers = [
      {
        image_index: 0,
        track_info: track({ r: Math.PI / 2, s: 0.8 }),
        sticker_config: JSON.stringify({
          style: {
            color: '#fff7d6',
            backgroundColor: 'rgba(10, 20, 30, 0.72)',
            borderRadius: 18,
            fontWeight: 700,
            opacity: 0.9
          }
        }),
        tag_interaction: { title: '样式贴字', orientation: 1, custom_tag: { name: '样式贴字' } }
      }
    ]

    expect(getDouyinImageStickerOverlays(stickers as never, undefined, 0)).toEqual([
      expect.objectContaining({
        text: '样式贴字',
        rotation: 90,
        scale: 0.8,
        orientation: 1,
        style: expect.objectContaining({
          color: '#fff7d6',
          backgroundColor: 'rgba(10, 20, 30, 0.72)',
          borderRadius: 18,
          fontWeight: 700,
          opacity: 0.9
        })
      })
    ])
  })

  it('支持绝对坐标和 global_* 字段回退，并把越界坐标保留给模板裁切', () => {
    const stickers = [
      {
        image_index: 0,
        track_info: JSON.stringify([
          { global_width: 1000, global_height: 2000, global_x: 1200, global_y: -20, global_w: 300, global_h: 100 }
        ]),
        tag_interaction: { title: '越界贴字', custom_tag: { name: '越界贴字' } }
      }
    ]

    expect(getDouyinImageStickerOverlays(stickers as never, undefined, 0)).toEqual([
      expect.objectContaining({ text: '越界贴字', x: 1.2, y: -0.01, width: 0.3, height: 0.05 })
    ])
  })
})

describe('抖音作品封面 HEIC 兜底', () => {
  const workType = { mainType: 'video', isVideo: true }

  it('没有可显示候选时下载并转码 HEIC 封面，提供 JPEG Data URL', async () => {
    const heic = 'https://cdn.example.test/cover.heic'
    const data = { video: { animated_cover: { url_list: [heic] } } }

    await expect(resolveDouyinWorkCoverUrl(workType as never, data as never)).resolves.toBe('data:image/jpeg;base64,/9j/2Q==')
    expect(runtime.getHeaders).not.toHaveBeenCalled()
    expect(runtime.returnResult).toHaveBeenCalledTimes(1)
  })

  it('一个 HEIC 候选解码失败后继续尝试后续候选', async () => {
    const firstHeic = 'https://cdn.example.test/first.heic'
    const secondHeic = 'https://cdn.example.test/second.heif'
    const data = {
      video: {
        animated_cover: { url_list: [firstHeic] },
        cover: { url_list: [secondHeic] }
      }
    }
    runtime.decode.mockRejectedValueOnce(new Error('HEIC decode failed'))

    await expect(resolveDouyinWorkCoverUrl(workType as never, data as never)).resolves.toBe('data:image/jpeg;base64,/9j/2Q==')
    expect(runtime.returnResult).toHaveBeenCalledTimes(2)
  })

  it('不向模板返回未能解码的 HEIC 封面链接', async () => {
    const heic = 'https://cdn.example.test/cover.heic'
    const data = { video: { animated_cover: { url_list: [heic] } } }
    runtime.decode.mockRejectedValue(new Error('HEIC decode failed'))

    await expect(resolveDouyinWorkCoverUrl(workType as never, data as never)).resolves.toBe('')
  })
})
