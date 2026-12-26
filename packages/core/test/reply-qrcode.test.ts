import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { generateSync } from '@ikenxuan/qrcode'
import type { Message } from 'node-karin'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Common } from '@/module/utils/common/Common'

const fixture = vi.hoisted(() => ({ temp: '', get: vi.fn() }))
vi.mock('node-karin/root', () => ({
  get karinPathTemp() {
    return fixture.temp
  }
}))
vi.mock('node-karin/axios', () => ({ default: { get: fixture.get } }))
vi.mock('@/root', () => ({ Root: { pluginName: 'karin-plugin-kkk' } }))
vi.mock('@/module/utils/config/Config', () => ({ Config: {} }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const link = 'https://www.bilibili.com/video/BV1SxUZznEWU'
const image = generateSync({ data: link, size: 320 }, 'png')
const filename = '994fdd4c7970de2cefc1.png'
const cache = () => join(fixture.temp, '@karinjs-adapter-qqbot', 'message-media', 'image')
const reply = (elements: unknown[], protocol = 'qqbot') =>
  Common.getReplyMessage({ replyId: 'ref', bot: { adapter: { protocol }, getMsg: async () => ({ elements }) } } as unknown as Message)

beforeEach(() => {
  fixture.get.mockReset()
  fixture.temp = mkdtempSync(join(tmpdir(), 'kkk-reply-qr-'))
  mkdirSync(cache(), { recursive: true })
  writeFileSync(join(cache(), filename), image)
})

afterEach(() => {
  if (fixture.temp) rmSync(fixture.temp, { recursive: true, force: true })
})

describe('引用图片二维码', () => {
  it('从 QQ 官方适配器缓存读取图片并返回单条链接', async () => {
    expect(await reply([{ type: 'image', file: join(cache(), filename) }])).toBe(link)
    expect(fixture.get).not.toHaveBeenCalled()
  })

  it('不允许其他适配器或 Markdown 文本触发本地读取', async () => {
    const file = join(cache(), filename)
    expect(await reply([{ type: 'image', file }], 'onebot')).toBe('')
    const content = `![图片](${file})`
    const text = JSON.stringify({ type: 'markdown', data: { content } })
    expect(await reply([{ type: 'text', text }])).toBe(content)
  })

  it('缓存失效后继续检查下一张公网图片', async () => {
    const url = 'https://example.com/image.png'
    fixture.get.mockResolvedValueOnce({ data: image })
    const missing = join(cache(), '11111111111111111111.png')
    const elements = [missing, url].map((file) => ({ type: 'image', file }))
    expect(await reply(elements)).toBe(link)
    expect(fixture.get).toHaveBeenCalledWith(url, { responseType: 'arraybuffer' })
  })

  it('仍然跳过内网图片地址', async () => {
    expect(await reply([{ type: 'image', file: 'http://127.0.0.1/image.png' }])).toBe('')
    expect(fixture.get).not.toHaveBeenCalled()
  })

  it('拒绝缓存目录外的文件和指向外部目录的链接', async () => {
    const outside = join(fixture.temp, 'other')
    mkdirSync(outside)
    writeFileSync(join(outside, filename), image)
    expect(await reply([{ type: 'image', file: join(outside, filename) }])).toBe('')
    rmSync(cache(), { recursive: true })
    symlinkSync(outside, cache(), 'junction')
    expect(await reply([{ type: 'image', file: join(cache(), filename) }])).toBe('')
  })
})
