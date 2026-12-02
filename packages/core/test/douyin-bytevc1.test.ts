import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => {
  const common = {
    tempDri: { video: 'C:/temp/video/' },
    removeFile: vi.fn(async () => true),
    calculateBitrate: vi.fn(() => 1000),
    getVideoFileSize: vi.fn(async () => 4),
    registerVideoPreview: vi.fn(() => ({ token: 'preview-token' })),
    markVideoPreviewRemoved: vi.fn()
  }

  return {
    common,
    config: {
      app: {
        compress: false,
        compresstrigger: 20,
        compressvalue: 10,
        videoSendMode: 'file',
        usegroupfile: false,
        groupfilevalue: 100,
        removeCache: false
      }
    },
    ffmpeg: vi.fn(),
    ffprobe: vi.fn(),
    transcodeVideoToH264: vi.fn(),
    compressVideo: vi.fn(),
    getMediaDuration: vi.fn(async () => 60),
    sendMsg: vi.fn(async () => ({ messageId: 'compression-message' })),
    segment: {
      text: (text: string) => ({ type: 'text', text }),
      reply: (messageId: string) => ({ type: 'reply', messageId }),
      video: (file: string) => ({ type: 'video', file })
    },
    logger: {
      debug: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      mark: vi.fn(),
      warn: vi.fn(),
      blue: (value: string) => value,
      green: (value: string) => value,
      yellow: (value: string) => value
    }
  }
})

vi.mock('node-karin', () => ({
  default: {
    sendMsg: runtime.sendMsg,
    contactGroup: vi.fn(),
    contactFriend: vi.fn()
  },
  segment: runtime.segment,
  ffmpeg: runtime.ffmpeg,
  ffprobe: runtime.ffprobe
}))
vi.mock('@/module/utils', () => ({
  baseHeaders: {},
  Common: runtime.common,
  Root: { pluginName: 'karin-plugin-kkk', pluginPath: 'C:/test/plugin' },
  compressVideo: runtime.compressVideo,
  extractTotalBytesFromHeaders: vi.fn(),
  getMediaDuration: runtime.getMediaDuration,
  Networks: class {},
  transcodeVideoToH264: runtime.transcodeVideoToH264
}))
vi.mock('@/module', () => ({ Root: { pluginName: 'karin-plugin-kkk', pluginPath: 'C:/test/plugin' } }))
vi.mock('@/module/utils/config/Config', () => ({ Config: runtime.config }))
vi.mock('@/module/utils/common/Common', () => ({ Common: runtime.common, Count: (value: number) => String(value) }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: runtime.logger }))
vi.mock('@/module/utils/amagi/client', () => ({
  AmagiBase: class {
    constructor(..._args: unknown[]) {}
  }
}))
vi.mock('../src/module/utils/media/FFmpeg', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/module/utils/media/FFmpeg')>()
  return {
    ...original,
    compressVideo: runtime.compressVideo,
    transcodeVideoToH264: runtime.transcodeVideoToH264,
    getMediaDuration: runtime.getMediaDuration
  }
})

import { uploadFile } from '../src/module/utils/common/Base'

const createEvent = () => ({
  selfId: 'bot-1',
  contact: { scene: 'group', peer: 'group-1' },
  reply: vi.fn(async () => ({ messageId: 'video-message' }))
})

const createFile = (filepath: string, totalBytes = 5) => ({ filepath, totalBytes, originTitle: '作品' })

const importActualFFmpeg = () => vi.importActual<typeof import('../src/module/utils/media/FFmpeg')>('../src/module/utils/media/FFmpeg')

describe('抖音 ByteVC1 视频兼容性转码', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    runtime.ffmpeg.mockReset().mockResolvedValue({ status: true })
    runtime.ffprobe.mockReset().mockResolvedValue({ stdout: '60' })
    runtime.transcodeVideoToH264.mockReset().mockResolvedValue(true)
    runtime.compressVideo.mockReset().mockResolvedValue(true)
    runtime.getMediaDuration.mockReset().mockResolvedValue(60)
    runtime.common.getVideoFileSize.mockReset().mockResolvedValue(4)
    runtime.common.removeFile.mockReset().mockResolvedValue(true)
    runtime.common.registerVideoPreview.mockReset().mockReturnValue({ token: 'preview-token' })
    runtime.config.app.compress = false
    runtime.config.app.compresstrigger = 20
    runtime.config.app.compressvalue = 10
    runtime.config.app.videoSendMode = 'file'
    runtime.config.app.usegroupfile = false
    runtime.config.app.groupfilevalue = 100
    runtime.config.app.removeCache = false
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('使用 H.264/AAC 转码并保留源画面尺寸', async () => {
    const { transcodeVideoToH264 } = await importActualFFmpeg()
    const success = await transcodeVideoToH264({ inputPath: 'C:/temp/source.mp4', outputPath: 'C:/temp/output.mp4' })
    const command = runtime.ffmpeg.mock.calls[0][0] as string

    expect(success).toBe(true)
    expect(command).toContain('-map 0:v:0')
    expect(command).toContain('-map "0:a?"')
    expect(command).toContain('-c:v libx264')
    expect(command).toContain('-pix_fmt yuv420p')
    expect(command).toContain('-c:a aac')
    expect(command).toContain('-profile:a aac_low')
    expect(command).toContain('-movflags +faststart')
    expect(command).not.toMatch(/-vf|scale=/)
  })

  it('转码失败时清理不完整输出并返回失败', async () => {
    runtime.ffmpeg.mockResolvedValue({ status: false, stderr: 'decode failed' })

    const { transcodeVideoToH264 } = await importActualFFmpeg()
    const success = await transcodeVideoToH264({ inputPath: 'C:/temp/source.mp4', outputPath: 'C:/temp/output.mp4' })

    expect(success).toBe(false)
    expect(runtime.common.removeFile).toHaveBeenCalledWith('C:/temp/output.mp4', true)
  })

  it('FFmpeg 执行异常时按转码失败处理并清理输出', async () => {
    runtime.ffmpeg.mockRejectedValue(new Error('ffmpeg unavailable'))

    const { transcodeVideoToH264 } = await importActualFFmpeg()
    const success = await transcodeVideoToH264({ inputPath: 'C:/temp/source.mp4', outputPath: 'C:/temp/output.mp4' })

    expect(success).toBe(false)
    expect(runtime.common.removeFile).toHaveBeenCalledWith('C:/temp/output.mp4', true)
  })

  it('ByteVC1 压缩结果显式输出 H.264 avc1 与 AAC-LC', async () => {
    const { compressVideo } = await importActualFFmpeg()
    await compressVideo({
      inputPath: 'C:/temp/source.mp4',
      outputPath: 'C:/temp/output.mp4',
      targetBitrate: 1000,
      removeSource: false,
      compatibleOutput: true
    })
    const command = runtime.ffmpeg.mock.calls[0][0] as string

    expect(command).toContain('-map 0:v:0 -map "0:a?"')
    expect(command).toContain('-pix_fmt yuv420p -tag:v avc1')
    expect(command).toContain('-c:a aac -profile:a aac_low -b:a 128k')
    expect(command).toContain('-movflags +faststart')
  })

  it('ByteVC1 转码成功后上传转码文件并清理源文件', async () => {
    runtime.transcodeVideoToH264.mockImplementation(async ({ outputPath }: { outputPath: string }) => {
      expect(outputPath).toMatch(/^C:\/temp\/video\/tmp_\d+\.mp4$/)
      return true
    })
    const event = createEvent()
    const source = createFile('C:/temp/source.mp4')

    await uploadFile(event as never, source, '', { forceH264: true })

    expect(runtime.transcodeVideoToH264).toHaveBeenCalledWith({
      inputPath: 'C:/temp/source.mp4',
      outputPath: expect.stringMatching(/^C:\/temp\/video\/tmp_\d+\.mp4$/)
    })
    expect(event.reply).toHaveBeenCalledWith(
      expect.objectContaining({ file: expect.stringMatching(/^file:\/\/C:\/temp\/video\/tmp_\d+\.mp4$/) })
    )
    expect(runtime.logger.debug).toHaveBeenCalledWith(expect.stringContaining('ByteVC1 视频已转为 H.264/AAC'))
    expect(runtime.common.removeFile).toHaveBeenCalledWith('C:/temp/source.mp4', true)
  })

  it('转码文件上传异常时改用原视频重试并保留原文件', async () => {
    const event = createEvent()
    event.reply.mockRejectedValueOnce(new Error('发送失败'))
    const sourcePath = 'C:/temp/source.mp4'

    await uploadFile(event as never, createFile(sourcePath), '', { forceH264: true })

    expect(event.reply).toHaveBeenCalledTimes(2)
    expect(event.reply.mock.calls[0][0]).toEqual(
      expect.objectContaining({ file: expect.stringMatching(/^file:\/\/C:\/temp\/video\/tmp_\d+\.mp4$/) })
    )
    expect(event.reply.mock.calls[1][0]).toEqual({ type: 'video', file: `file://${sourcePath}` })
    expect(runtime.common.removeFile).toHaveBeenCalledWith(expect.stringMatching(/^C:\/temp\/video\/tmp_\d+\.mp4$/), true)
    expect(runtime.common.removeFile).not.toHaveBeenCalledWith(sourcePath, true)
  })

  it('ByteVC1 转码失败后保留并上传原视频', async () => {
    runtime.transcodeVideoToH264.mockResolvedValue(false)
    const event = createEvent()
    const source = createFile('C:/temp/source.mp4')

    await uploadFile(event as never, source, '', { forceH264: true })

    expect(runtime.transcodeVideoToH264).toHaveBeenCalledWith({
      inputPath: 'C:/temp/source.mp4',
      outputPath: expect.stringMatching(/^C:\/temp\/video\/tmp_\d+\.mp4$/)
    })
    expect(event.reply).toHaveBeenCalledWith({ type: 'video', file: 'file://C:/temp/source.mp4' })
    expect(source.filepath).toBe('C:/temp/source.mp4')
    expect(runtime.common.removeFile).not.toHaveBeenCalledWith('C:/temp/source.mp4', true)
  })

  it('压缩条件触发时复用 H.264 压缩输出，不额外转码', async () => {
    runtime.config.app.compress = true
    const event = createEvent()

    await uploadFile(event as never, createFile('C:/temp/source.mp4', 50), '', { forceH264: true })

    expect(runtime.compressVideo).toHaveBeenCalledOnce()
    expect(runtime.compressVideo).toHaveBeenCalledWith(expect.objectContaining({ removeSource: false, compatibleOutput: true }))
    expect(runtime.transcodeVideoToH264).not.toHaveBeenCalled()
    expect(event.reply).toHaveBeenCalledWith(
      expect.objectContaining({ file: expect.stringMatching(/^file:\/\/C:\/temp\/video\/tmp_\d+\.mp4$/) })
    )
    expect(runtime.logger.debug).toHaveBeenCalledWith(expect.stringContaining('原视频文件保留用于发送失败回退'))
  })

  it('ByteVC1 压缩失败后保留并上传原视频', async () => {
    runtime.config.app.compress = true
    runtime.compressVideo.mockResolvedValue(false)
    const event = createEvent()

    await uploadFile(event as never, createFile('C:/temp/source.mp4', 50), '', { forceH264: true })

    expect(runtime.transcodeVideoToH264).not.toHaveBeenCalled()
    expect(event.reply).toHaveBeenCalledWith({ type: 'video', file: 'file://C:/temp/source.mp4' })
  })

  it('ByteVC1 压缩抛错时保留并上传原视频', async () => {
    runtime.config.app.compress = true
    runtime.compressVideo.mockRejectedValue(new Error('ffmpeg unavailable'))
    const event = createEvent()

    await uploadFile(event as never, createFile('C:/temp/source.mp4', 50), '', { forceH264: true })

    expect(event.reply).toHaveBeenCalledWith({ type: 'video', file: 'file://C:/temp/source.mp4' })
  })

  it('未指定 H.264 兼容处理时保持原有上传路径', async () => {
    const event = createEvent()

    await uploadFile(event as never, createFile('C:/temp/source.mp4'), '')

    expect(runtime.transcodeVideoToH264).not.toHaveBeenCalled()
    expect(event.reply).toHaveBeenCalledWith({ type: 'video', file: 'file://C:/temp/source.mp4' })
  })
})
