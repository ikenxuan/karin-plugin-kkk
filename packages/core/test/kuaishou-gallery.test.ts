import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Message } from 'node-karin'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { KuaishouOneWorkPayload } from '@/platform/kuaishou/content/getdata'
import { Kuaishou } from '@/platform/kuaishou/content/kuaishou'

const runtime = vi.hoisted(() => ({
  app: { imageSendMode: 'url', fakeForward: false },
  get: vi.fn(),
  getHeaders: vi.fn(),
  downloadVideo: vi.fn(),
  render: vi.fn(),
  images: ''
}))

vi.mock('node-karin', () => ({
  common: { makeForward: (images: unknown[]) => images },
  segment: { image: (file: string) => ({ type: 'image', file }) }
}))
vi.mock('node-karin/axios', () => ({ default: { create: () => ({ get: runtime.get }) } }))
vi.mock('@/module/utils/common/Base', () => ({ Base: class {}, downloadVideo: runtime.downloadVideo }))
vi.mock('@/module/utils/common/Common', () => ({ Common: { tempDri: runtime } }))
vi.mock('@/module/utils/config/Config', () => ({ Config: runtime }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), error: vi.fn() } }))
vi.mock('@/module/utils/Network', async () => ({
  ImageDownloader: (await import('@/module/utils/Network/ImageDownloader')).ImageDownloader,
  Networks: class {
    getHeaders = runtime.getHeaders
  },
  extractTotalBytesFromHeaders: () => 1024
}))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))
vi.mock('@/platform/kuaishou/content/comments', () => ({ kuaishouComments: () => [] }))

const cdn = 'test.a.yximgs.com'
const atlas = { cdnList: [{ cdn }], list: ['/first.jpg', '/second.jpg'] }
const cover = { url: `https://${cdn}/cover.jpg` }

async function handle(VideoData: unknown) {
  const reply = vi.fn()
  const sendForwardMsg = vi.fn()
  const event = { reply, bot: { sendForwardMsg, account: {} }, contact: {} } as unknown as Message
  const handler = new Kuaishou(event, { type: 'one_work' })
  await handler.KuaishouHandler({
    VideoData,
    CommentsData: {},
    EmojiData: { data: { visionBaseEmoticons: { iconUrls: {} } } }
  } as KuaishouOneWorkPayload)
  return { reply, sendForwardMsg, workType: handler.workType }
}

describe('快手作品媒体分发', () => {
  runtime.images = mkdtempSync(join(tmpdir(), 'kuaishou-gallery-'))
  afterAll(() => rmSync(runtime.images, { recursive: true, force: true }))
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.app.imageSendMode = 'url'
  })

  it('横版图集按顺序合并转发，不请求视频版', async () => {
    const { workType, sendForwardMsg, reply } = await handle({
      result: 1,
      atlas,
      mp4Url: 'https://example.com/atlas.mp4',
      photo: { photoType: 'HORIZONTAL_ATLAS', mainMvUrls: [{ url: 'https://example.com/video.mp4' }] }
    })
    expect(workType).toBe('gallery')
    expect(sendForwardMsg.mock.calls[0]?.[1]).toEqual(atlas.list.map((path) => ({ type: 'image', file: `https://${cdn}${path}` })))
    expect(reply).not.toHaveBeenCalled()
    expect(runtime.getHeaders).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
    expect(runtime.render).not.toHaveBeenCalled()
  })

  it('同一位置只发一份，保留两帧 GIF 和动态 WebP 的原始字节', async () => {
    // 两份样本都是本地合成的 2×2 红蓝两帧动画。
    const gif =
      'R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQACgAAACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7'
    const webp =
      'UklGRoQAAABXRUJQVlA4WAoAAAACAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMDwAAAC8BQAAABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAAAEAAAEAAGQAAABWUDhMDwAAAC8BQAAABxDR//4HIqL/AQA='
    runtime.app.imageSendMode = 'base64'
    runtime.get.mockResolvedValueOnce({ data: Buffer.from(gif, 'base64') }).mockResolvedValueOnce({ data: Buffer.from(webp, 'base64') })
    const { sendForwardMsg } = await handle({
      result: 1,
      atlas: { ...atlas, list: ['/first.GIF?size=2', '/second.jpg'] },
      photo: { photoType: 'VERTICAL_ATLAS', ext_params: { atlas: { cdn: [cdn], list: ['/first.webp', '/second.webp'] } } }
    })
    expect(runtime.get.mock.calls.map(([url]) => url)).toEqual([`https://${cdn}/first.GIF?size=2`, `https://${cdn}/second.webp`])
    expect(sendForwardMsg.mock.calls[0]?.[1]).toEqual([gif, webp].map((data) => ({ type: 'image', file: `base64://${data}` })))
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
  })

  it('仅扩展图集可用时跳过无效 CDN 和路径，不发送封面', async () => {
    const ext = { cdnList: [{ cdn: '127.0.0.1' }, { cdn }], list: ['//example.com/b.jpg', null, '/one.webp', 'file:///tmp/a'] }
    const { reply } = await handle({ result: 1, photo: { photoType: 'VERTICAL_ATLAS', coverUrls: [cover], ext_params: { atlas: ext } } })
    expect(reply).toHaveBeenCalledExactlyOnceWith({ type: 'image', file: `https://${cdn}/one.webp` })
  })

  it('按路径选图，不把封面查询参数里的文件名当作 GIF 资源', async () => {
    const url = 'https://test.a.kwimgs.com/original.webp?size=2'
    const photo = { photoType: 'SINGLE_PICTURE', coverUrls: [{ url: `${cover.url}?name=first.gif` }], webpCoverUrls: [{ url }] }
    const { reply } = await handle({ result: 1, photo })
    expect(reply).toHaveBeenCalledExactlyOnceWith({ type: 'image', file: url })
  })

  it.each(['cover.jpg', 'original.gif?x=1', 'original.webp'])('单图只回复一个资源：%s', async (path) => {
    const original = { url: `https://${cdn}/${path}` }
    const { reply, sendForwardMsg, workType } = await handle({
      result: 1,
      photo: { photoType: 'SINGLE_PICTURE', coverUrls: [cover, original] }
    })
    expect(reply).toHaveBeenCalledExactlyOnceWith({ type: 'image', file: original.url })
    expect(sendForwardMsg).not.toHaveBeenCalled()
    expect(workType).toBe('gallery')
  })

  it.each([
    { result: 2, atlas },
    { result: 1, photo: { photoType: 'VIDEO', coverUrls: [cover] } },
    { result: 1, photo: { photoType: 'SINGLE_PICTURE', coverUrls: [{ url: 'file:///tmp/a' }, { url: `https://${cdn}@localhost/a` }] } },
    { result: 1, photo: { photoType: 'VERTICAL_ATLAS' }, atlas: { cdn: [`${cdn}.example.com`], list: ['/one.jpg'] } }
  ])('接口失败或没有安全的媒体地址时沿用失败提示 %#', async (work) => {
    const { reply, workType } = await handle(work)
    expect(reply).toHaveBeenCalledExactlyOnceWith('不支持解析的视频')
    expect(workType).toBeUndefined()
    expect(runtime.getHeaders).not.toHaveBeenCalled()
    expect(runtime.downloadVideo).not.toHaveBeenCalled()
  })

  it('视频保留默认清晰度、评论图和下载流程', async () => {
    const url = 'https://example.com/default.mp4'
    const manifest = { adaptationSet: [{ representation: [{ url: 'https://example.com/low.mp4' }, { url, defaultSelect: true }] }] }
    const { workType } = await handle({ result: 1, photo: { photoType: 'VIDEO', coverUrls: [cover], manifest } })
    expect(workType).toBe('video')
    expect(runtime.getHeaders).toHaveBeenCalledOnce()
    expect(runtime.render).toHaveBeenCalledOnce()
    expect(runtime.downloadVideo).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ video_url: url }))
  })
})
