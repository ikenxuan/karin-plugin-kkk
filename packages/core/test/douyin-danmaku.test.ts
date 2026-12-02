import { beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  emojis: vi.fn(),
  writeFileSync: vi.fn(),
  existsSync: vi.fn(),
  statSync: vi.fn(),
  removeFile: vi.fn(),
  ffmpeg: vi.fn(),
  ffprobe: vi.fn(),
  render: vi.fn(),
  warn: vi.fn()
}))

vi.mock('@/module/utils/amagi/client', () => ({ douyinWebApi: { emojis: runtime.emojis } }))
vi.mock('@/module/utils', () => ({ Common: { tempDri: { video: 'D:/test/danmaku/' }, removeFile: runtime.removeFile } }))
vi.mock('@/module/utils/runtime/logger', () => ({
  logger: { debug: vi.fn(), error: vi.fn(), info: vi.fn(), mark: vi.fn(), warn: runtime.warn }
}))
vi.mock('node:fs', () => ({
  default: { existsSync: runtime.existsSync, statSync: runtime.statSync, writeFileSync: runtime.writeFileSync }
}))
vi.mock('node-karin', () => ({ ffmpeg: runtime.ffmpeg, ffprobe: runtime.ffprobe, render: { render: runtime.render } }))

vi.mock('@/module/utils/common/Common', () => ({ Common: { tempDri: { video: 'D:/test/danmaku/' }, removeFile: runtime.removeFile } }))

import { burnDouyinDanmaku, generateDouyinASS } from '@/platform/douyin/content/danmaku'

describe('抖音弹幕消费者的 v7 Web API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    runtime.emojis.mockResolvedValue({
      success: true,
      message: '获取成功',
      data: { emoji_list: [{ display_name: '[赞]', emoji_url: { url_list: ['https://example.test/emoji.png'] } }] },
      meta: { requestId: 'danmaku-test', clientId: 'test', platform: 'douyin', endpoint: 'douyin.emojiList', durationMs: 1, attempts: 1 }
    })
    const png = Buffer.alloc(24)
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png)
    png.writeUInt32BE(80, 16)
    png.writeUInt32BE(30, 20)
    runtime.render.mockResolvedValue(png.toString('base64'))
    runtime.existsSync.mockReturnValue(true)
    runtime.statSync.mockReturnValue({ size: 1048576 })
    runtime.removeFile.mockResolvedValue(true)
    runtime.ffmpeg.mockResolvedValue({ status: true })
    runtime.ffprobe.mockResolvedValue({ stdout: '1' })
  })

  it('通过 emojis 获取平台表情，继续生成透明图片弹幕', async () => {
    const result = await generateDouyinASS([{ danmaku_id: 'dm-1', offset_time: 1000, text: '你好[赞]' }], 1920, 1080)

    expect(runtime.emojis).toHaveBeenCalledExactlyOnceWith()
    expect(result.overlays).toEqual([expect.objectContaining({ startTime: 1000, endTime: 9000 })])
    expect(result.stats.emojiOverlays).toBe(1)
    expect(result.ass).not.toContain('你好[赞]')
    const html = runtime.writeFileSync.mock.calls.find(([_path, content]) => typeof content === 'string')?.[1]
    expect(html).toContain('https://example.test/emoji.png')
    expect(runtime.warn).not.toHaveBeenCalled()
  })

  it('新表情 API 抛错时仍生成纯文字 ASS 弹幕', async () => {
    const failure = new Error('表情获取失败')
    runtime.emojis.mockRejectedValueOnce(failure)

    const result = await generateDouyinASS([{ danmaku_id: 'dm-1', offset_time: 1000, text: '你好[赞]' }], 1920, 1080)

    expect(runtime.emojis).toHaveBeenCalledExactlyOnceWith()
    expect(result.overlays).toEqual([])
    expect(result.ass).toContain('你好[赞]')
    expect(runtime.warn).toHaveBeenCalledWith(expect.any(String), failure)
    expect(runtime.render).not.toHaveBeenCalled()
  })

  it('ByteVC1 弹幕烧录将音轨编码为 AAC-LC', async () => {
    runtime.emojis.mockResolvedValue({
      success: true,
      message: '获取成功',
      data: { emoji_list: [] },
      meta: { requestId: 'danmaku-test', clientId: 'test', platform: 'douyin', endpoint: 'douyin.emojiList', durationMs: 1, attempts: 1 }
    })

    const success = await burnDouyinDanmaku(
      'D:/test/danmaku/source.mp4',
      [{ danmaku_id: 'dm-1', offset_time: 1000, text: '弹幕' }],
      'D:/test/danmaku/result.mp4',
      { videoCodec: 'h264', audioCodec: 'aac-lc' }
    )
    const command = runtime.ffmpeg.mock.calls.find(([value]) => String(value).includes('-vf'))?.[0] as string

    expect(success).toBe(true)
    expect(command).toContain('-c:a aac -profile:a aac_low -b:a 128k')
  })

  it('普通弹幕烧录继续复制原音轨', async () => {
    runtime.emojis.mockResolvedValue({
      success: true,
      message: '获取成功',
      data: { emoji_list: [] },
      meta: { requestId: 'danmaku-test', clientId: 'test', platform: 'douyin', endpoint: 'douyin.emojiList', durationMs: 1, attempts: 1 }
    })

    await burnDouyinDanmaku(
      'D:/test/danmaku/source.mp4',
      [{ danmaku_id: 'dm-1', offset_time: 1000, text: '弹幕' }],
      'D:/test/danmaku/result.mp4',
      { videoCodec: 'h264' }
    )
    const command = runtime.ffmpeg.mock.calls.find(([value]) => String(value).includes('-vf'))?.[0] as string

    expect(command).toContain('-c:a copy')
    expect(command).not.toContain('-profile:a aac_low')
  })
})
