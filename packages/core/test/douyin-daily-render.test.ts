import type { Message } from 'node-karin'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { buildDouyinWorkDetail } from '@/platform/douyin/types'

const runtime = vi.hoisted(() => ({ render: vi.fn(), web: { userProfile: vi.fn() } }))
vi.mock('@/module/utils/amagi/client', () => ({ douyinWebApi: runtime.web }))
vi.mock('@/module/utils/common/Common', () => ({ Count: (value: number) => String(value) }))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))
vi.mock('@/module/utils/config/Config', () => ({ Config: { douyin: {}, amagi: { cookies: { douyin: '' } } } }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() } }))
// 图床转换是外部边界；不替换待测renderWorkImage、类型判断或publication模块。
vi.mock('@/platform/douyin/content/image', async () => {
  const { getWorkCoverUrl } = await import('@/platform/douyin/content/workType')
  const { pickChromiumImageUrl } = await import('../ktr/utils/imageUrl')
  return {
    pickChromiumImageUrl,
    processDouyinImageUrl: async (url: string) => url,
    resolveDouyinWorkCoverUrl: async (type: Parameters<typeof getWorkCoverUrl>[0], data: Parameters<typeof getWorkCoverUrl>[1]) =>
      getWorkCoverUrl(type, data)
  }
})
import { renderWorkImage } from '@/platform/douyin/push/render'

const imageResult = [{ type: 'image', file: 'base64://ZGFpbHktb2ZmbGluZQ==' }]
beforeEach(() => {
  vi.clearAllMocks()
  runtime.render.mockResolvedValue(imageResult)
})

describe('图文限时日常真实信息卡模板：离线夹具，不是实网成功', () => {
  it.each(['is_story', 'is_25_story'])('%s两图空article_info走image-work，保留图序及note链接', async (field) => {
    const id = '1000000000000000209'
    const detail = buildDouyinWorkDetail({
      aweme_id: id,
      aweme_type: 68,
      [field]: 1,
      article_info: {},
      desc: '图文限时日常（离线占位文案）',
      create_time: 1767225600,
      author: {
        nickname: '样例丁（离线占位）',
        sec_uid: 'offline-daily',
        unique_id: 'offline-daily',
        avatar_thumb: { url_list: ['https://fixture.invalid/avatar.png'] }
      },
      statistics: { digg_count: 1, comment_count: 0, share_count: 0, collect_count: 0 },
      images: [
        { uri: 'daily-first', clip_type: 2, url_list: ['https://fixture.invalid/daily-1.jpg'] },
        { uri: 'daily-second', clip_type: 2, url_list: ['https://fixture.invalid/daily-2.jpg'] }
      ]
    })
    const before = structuredClone(detail)
    const event = {} as Message
    const shareLink = `https://www.douyin.com/note/${id}`
    expect(
      await renderWorkImage({ e: event, Detail_Data: detail, create_time: detail.create_time, shareLink, dynamicTypeLabel: '图文作品' })
    ).toEqual(imageResult)
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/image-work',
      expect.objectContaining({
        image_list: expect.objectContaining({
          total_count: 2,
          images: [
            expect.objectContaining({ url: 'https://fixture.invalid/daily-1.jpg', media_type: 'static' }),
            expect.objectContaining({ url: 'https://fixture.invalid/daily-2.jpg', media_type: 'static' })
          ]
        }),
        share_url: shareLink,
        dynamicTYPE: '图文作品'
      })
    )
    expect(runtime.web.userProfile).not.toHaveBeenCalled()
    expect(detail).toEqual(before)
  })
})

describe('长文章仍独立：损坏或缺少正文元数据不冒充图文', () => {
  it.each([
    {
      name: '完整正文缺fe_data',
      article: { article_title: '文章标题', article_content: '{"markdown":"取得的文章正文"}' },
      markdown: '取得的文章正文'
    },
    { name: '仅标题', article: { article_title: '文章标题' }, markdown: '正文未取得' },
    { name: '仅摘要', article: { article_content: '{"long_article_abstract":"取得的文章摘要"}' }, markdown: '取得的文章摘要' },
    { name: '损坏正文JSON', article: { article_title: '文章标题', article_content: '{bad', fe_data: 'null' }, markdown: '正文未取得' },
    { name: '显式163空占位', article: {}, markdown: '正文未取得' }
  ])('$name：实际renderWorkImage稳定传string正文和安全空元数据', async ({ article, markdown }) => {
    const detail = buildDouyinWorkDetail({
      aweme_id: '1000000000000000207',
      aweme_type: 163,
      article_info: article,
      desc: '已定位长文章（离线占位）',
      create_time: 1767225600,
      author: {
        nickname: '文章作者（离线占位）',
        sec_uid: 'offline-article',
        avatar_thumb: { url_list: ['https://fixture.invalid/avatar.png'] }
      },
      statistics: { digg_count: 1, comment_count: 0, share_count: 0, collect_count: 0 }
    })
    const before = structuredClone(detail)
    const event = {} as Message
    expect(
      await renderWorkImage({
        e: event,
        Detail_Data: detail,
        create_time: detail.create_time,
        shareLink: 'https://www.douyin.com/article/1000000000000000207'
      })
    ).toEqual(imageResult)
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      event,
      'douyin/article-work',
      expect.objectContaining({ markdown, images: [], read_time: 0 })
    )
    expect(detail).toEqual(before)
  })
})
