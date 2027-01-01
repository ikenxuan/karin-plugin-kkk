import type { Message } from 'node-karin'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  makeForward: vi.fn((images: unknown[]) => images),
  app: { fakeForward: false },
  processImageUrl: vi.fn(async (url: string) => url),
  downloadFile: vi.fn(async (_url: string, options: { filepath?: string }) => ({ filepath: options.filepath })),
  buildGoogleMotionPhoto: vi.fn(async () => true),
  removeFile: vi.fn(async () => true),
  writeFile: vi.fn(async () => undefined),
  logger: { warn: vi.fn() },
  networks: {
    getHeaders: vi.fn(async () => ({ 'content-type': 'image/png' })),
    returnResult: vi.fn(async () => ({ data: Buffer.alloc(0) }))
  }
}))

vi.mock('node:fs/promises', () => ({ default: { writeFile: runtime.writeFile } }))
vi.mock('node-karin', () => ({
  common: { makeForward: runtime.makeForward },
  segment: { image: (file: string) => ({ type: 'image', file }) }
}))
vi.mock('@/module/utils', () => ({
  buildGoogleMotionPhoto: runtime.buildGoogleMotionPhoto,
  Common: { tempDri: { images: 'D:/temp/images/', video: 'D:/temp/video/' }, removeFile: runtime.removeFile },
  downloadFile: runtime.downloadFile,
  processImageUrl: runtime.processImageUrl,
  Networks: class {
    getHeaders = runtime.networks.getHeaders
    returnResult = runtime.networks.returnResult
  }
}))
vi.mock('@/module/utils/amagi/client', () => ({ douyinAppApi: {}, douyinWebApi: {} }))
vi.mock('@/module/utils/config/Config', () => ({ Config: { app: runtime.app } }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: runtime.logger }))

vi.mock('@/module/utils/common/Common', () => ({
  Common: { tempDri: { images: 'D:/temp/images/', video: 'D:/temp/video/' }, removeFile: runtime.removeFile }
}))
vi.mock('@/module/utils/common/Base', () => ({ downloadFile: runtime.downloadFile }))
vi.mock('@/module/utils/media/MotionPhoto', () => ({ buildGoogleMotionPhoto: runtime.buildGoogleMotionPhoto }))
vi.mock('@/module/utils/media/ImageHelper', () => ({
  processImageUrl: runtime.processImageUrl,
  processLocalImageFile: async (url: string) => url
}))
vi.mock('@/module/utils/Network', () => ({
  Networks: class {
    getHeaders = runtime.networks.getHeaders
    returnResult = runtime.networks.returnResult
  }
}))

import { douyinComments, sendDouyinCommentImages } from '@/platform/douyin/content/comments'

const media = ['https://example.test/1.png', 'https://example.test/2.png'].map((imageUrl) => ({ imageUrl }))

const createEvent = (adapterName: string) => {
  const reply = vi.fn(async () => ({}))
  const sendForwardMsg = vi.fn(async () => ({}))
  const event = {
    bot: { adapter: { name: adapterName }, account: { selfId: 'bot', name: 'Bot' }, sendForwardMsg },
    sender: { userId: 'user', nick: 'User' },
    contact: { scene: 'friend', peer: 'user' },
    reply
  } as unknown as Message
  return { event, reply, sendForwardMsg }
}

describe('Douyin comment image delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.app.fakeForward = false
    runtime.processImageUrl.mockImplementation(async (url) => url)
    runtime.buildGoogleMotionPhoto.mockResolvedValue(true)
    runtime.downloadFile.mockImplementation(async (_url, options) => ({ filepath: options.filepath }))
  })

  it('真实解析器产出九图，收集发送全部九张而非海报前三张', async () => {
    const images = Array.from({ length: 9 }, (_, index) => `https://example.test/parsed-${index}.jpg`)
    const raw = {
      status_code: 0,
      comments: [
        {
          cid: '2000000000000000401',
          aweme_id: '1000000000000000401',
          text: '九图评论示例',
          text_extra: [],
          user: { nickname: '示例评论者甲' },
          create_time: 1700000000,
          digg_count: 1,
          ip_label: '河北',
          label_type: -1,
          image_list: images.map((imageUrl) => ({ origin_url: { url_list: [imageUrl] } }))
        }
      ]
    }
    const before = structuredClone(raw)
    const parsed = await douyinComments(raw as never, [], { skipReplies: true })
    expect(parsed.CommentsData[0].commentimages).toEqual(images)
    expect(parsed.image_media).toEqual(images.map((imageUrl) => ({ imageUrl })))
    expect(parsed.image_url).toEqual(images)
    const { event, sendForwardMsg } = createEvent('onebot')
    await sendDouyinCommentImages(event, parsed.image_media, '九图评论')
    expect(sendForwardMsg).toHaveBeenCalledExactlyOnceWith(
      event.contact,
      images.map((file) => ({ type: 'image', file })),
      expect.objectContaining({ summary: '查看9张图片' })
    )
    expect(raw).toEqual(before)
  })

  it.each([9, 11])('海报仅三图不影响控制台完整收集%d张及原顺序', async (count) => {
    const { event, reply, sendForwardMsg } = createEvent('@karinjs/console')
    const complete = Array.from({ length: count }, (_, index) => ({ imageUrl: `https://example.test/complete-${index}.jpg` }))
    const before = structuredClone(complete)
    await sendDouyinCommentImages(event, complete, '完整评论图片')
    expect(reply).toHaveBeenCalledTimes(count)
    expect(reply.mock.calls.map(([image]) => image)).toEqual(complete.map(({ imageUrl }) => ({ type: 'image', file: imageUrl })))
    expect(runtime.processImageUrl).toHaveBeenCalledTimes(count)
    expect(sendForwardMsg).not.toHaveBeenCalled()
    expect(complete).toEqual(before)
  })

  it.each([9, 11])('其他适配器收集转发完整%d张，不应用海报三图上限', async (count) => {
    const { event, reply, sendForwardMsg } = createEvent('onebot')
    const complete = Array.from({ length: count }, (_, index) => ({ imageUrl: `https://example.test/complete-${index}.jpg` }))
    await sendDouyinCommentImages(event, complete, '完整评论图片')
    const expected = complete.map(({ imageUrl }) => ({ type: 'image', file: imageUrl }))
    expect(runtime.makeForward).toHaveBeenCalledWith(expected, 'bot', 'Bot')
    expect(sendForwardMsg).toHaveBeenCalledExactlyOnceWith(
      event.contact,
      expected,
      expect.objectContaining({ summary: `查看${count}张图片` })
    )
    expect(runtime.processImageUrl).toHaveBeenCalledTimes(count)
    expect(reply).not.toHaveBeenCalled()
  })

  it('sends every image through console replies without using its unsupported forward API', async () => {
    const { event, reply, sendForwardMsg } = createEvent('@karinjs/console')
    sendForwardMsg.mockRejectedValue(new Error('此接口未实现'))

    await sendDouyinCommentImages(event, media, '评论')

    expect(reply.mock.calls.map(([image]) => image)).toEqual(media.map(({ imageUrl }) => ({ type: 'image', file: imageUrl })))
    expect(sendForwardMsg).not.toHaveBeenCalled()
    expect(runtime.makeForward).not.toHaveBeenCalled()
  })

  it('keeps the configured forward identity and metadata for other adapters', async () => {
    const { event, reply, sendForwardMsg } = createEvent('onebot')
    runtime.app.fakeForward = true

    await sendDouyinCommentImages(event, media, '评论')

    const expectedImages = media.map(({ imageUrl }) => ({ type: 'image', file: imageUrl }))
    expect(runtime.makeForward).toHaveBeenCalledWith(expectedImages, 'user', 'User')
    expect(sendForwardMsg).toHaveBeenCalledWith(event.contact, expectedImages, {
      source: '评论图片收集',
      summary: '查看2张图片',
      prompt: '抖音评论解析结果',
      news: [{ text: '点击查看解析结果' }]
    })
    expect(reply).not.toHaveBeenCalled()
  })

  it('封装 Live Photo 静态图与视频并在发送后清理临时文件', async () => {
    const { event, sendForwardMsg } = createEvent('onebot')
    const liveMedia = [{ imageUrl: 'https://example.test/live.jpg', liveVideoUrl: 'https://example.test/live.mp4' }]

    await sendDouyinCommentImages(event, liveMedia, '评论')

    expect(runtime.downloadFile).toHaveBeenNthCalledWith(
      1,
      liveMedia[0].imageUrl,
      expect.objectContaining({ filepath: expect.stringMatching(/\.jpg$/) })
    )
    expect(runtime.downloadFile).toHaveBeenNthCalledWith(
      2,
      liveMedia[0].liveVideoUrl,
      expect.objectContaining({ filepath: expect.stringMatching(/\.mp4$/) })
    )
    expect(runtime.buildGoogleMotionPhoto).toHaveBeenCalledWith(
      expect.objectContaining({ imagePath: expect.stringMatching(/\.jpg$/), videoPath: expect.stringMatching(/\.mp4$/) })
    )
    expect(sendForwardMsg).toHaveBeenCalledWith(
      event.contact,
      [{ type: 'image', file: expect.stringMatching(/_motion\.jpg$/) }],
      expect.objectContaining({ summary: '查看1张图片' })
    )
    expect(runtime.removeFile).toHaveBeenCalledWith(expect.stringMatching(/_motion\.jpg$/), true)
  })
})
