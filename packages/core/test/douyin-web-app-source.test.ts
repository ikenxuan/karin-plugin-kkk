import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({
  webWork: vi.fn(),
  appWork: vi.fn(),
  guestWork: vi.fn(),
  guestWebWork: vi.fn(),
  comments: vi.fn(),
  replies: vi.fn(),
  guestComments: vi.fn(),
  guestReplies: vi.fn()
}))
vi.mock('@/module/utils/amagi/client', () => ({
  AmagiError: class extends Error {
    amagiCode: string
    constructor(result: { error: { code: string; message: string } }) {
      super(result.error.message)
      this.amagiCode = result.error.code
    }
  }
}))
vi.mock('@/platform/douyin/content/image', () => ({ getDouyinImageStickerOverlays: () => [], getDouyinImageStickers: () => [] }))
import { fetchDouyinComments, fetchDouyinCommentReplies } from '../src/platform/douyin/content/commentApi'
import { fetchDouyinWork } from '../src/platform/douyin/content/work'
import { configurePublicationDataDirectory } from '../src/platform/douyin/publication'
import { refreshDouyinPushWork } from '../src/platform/douyin/push/work'

const directory = mkdtempSync(join(tmpdir(), 'kkk-web-app-publication-'))
beforeAll(() => {
  writeFileSync(
    join(directory, 'geonames-publish-countries.json'),
    JSON.stringify({
      CN: { name_en: 'China', iso3: 'CHN', geoname_id: '1000000' },
      JP: { name_en: 'Japan', iso3: 'JPN', geoname_id: '1000001' }
    })
  )
  writeFileSync(join(directory, 'cn-publish-locations.json'), '{}')
  configurePublicationDataDirectory(directory)
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))

const id = '1000000000000000101'
const envelope = (work: unknown) => ({ success: true, data: { aweme_detail: work } })
const work = {
  aweme_id: id,
  aweme_type: 0,
  create_time: 1796104342,
  region: 'CN',
  city: '510600',
  ip_attribution: '四川',
  author: { nickname: '清月' },
  statistics: { digg_count: 1 },
  video: { play_addr: { url_list: ['https://example.test/app.mp4'] } }
}
const api = () =>
  ({
    web: {
      work: runtime.webWork,
      comments: runtime.comments,
      commentReplies: runtime.replies,
      guest: {
        webCookieWork: runtime.guestWork,
        work: runtime.guestWebWork,
        comments: runtime.guestComments,
        commentReplies: runtime.guestReplies
      }
    },
    app: { webCookieWork: runtime.appWork }
  }) as unknown as Parameters<typeof fetchDouyinWork>[0]
beforeEach(() => {
  vi.resetAllMocks()
})

describe('Web-App作品来源与同作品合并', () => {
  it('保留App地区和作品提示，Web只补完整视频源', async () => {
    runtime.appWork.mockResolvedValue(
      envelope({ ...work, province: '四川省', ip_attribution: '浙江', author: { nickname: '测试作者', ip_location: '美国' } })
    )
    runtime.webWork.mockResolvedValue(
      envelope({
        ...work,
        region: 'US',
        province: '北京市',
        city: '110100',
        ip_attribution: '北京',
        author: { nickname: '网页作者', ip_location: '日本' },
        video: { bit_rate: [{ play_addr: { url_list: ['https://example.test/web.mp4'] } }] }
      })
    )
    const result = await fetchDouyinWork(api(), id, { webAppSource: 'web-cookie' })
    expect(result.data.aweme_detail).toMatchObject({
      region: 'CN',
      province: '四川省',
      city: '510600',
      ip_attribution: '浙江',
      publication: {
        raw: { region: 'CN', city: '510600', ip_attribution: '浙江' },
        ip_location: '浙江'
      },
      video: { bit_rate: [{ play_addr: { url_list: ['https://example.test/web.mp4'] } }] }
    })
    expect(runtime.appWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: id })
    expect(runtime.webWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: id, preserve_identity: true })
  })
  it.each([
    { label: '缺省', region: undefined, city: undefined, ip_attribution: undefined },
    { label: '空值', region: null, city: null, ip_attribution: null },
    { label: '空文本和零城市码', region: '', city: '0', ip_attribution: '' }
  ])('Web-App 地区$label时保留同作品补充响应的发布地与媒体', async ({ region, city, ip_attribution }) => {
    runtime.appWork.mockResolvedValue(envelope({ ...work, region, city, ip_attribution }))
    runtime.webWork.mockResolvedValue(
      envelope({ ...work, video: { bit_rate: [{ play_addr: { url_list: ['https://example.test/web.mp4'] } }] } })
    )
    const result = await fetchDouyinWork(api(), id, { webAppSource: 'web-cookie' })
    expect(result.data.aweme_detail).toMatchObject({
      region: 'CN',
      city: '510600',
      ip_attribution: '四川',
      publication: expect.objectContaining({ publish_location: '中国', ip_location: '四川' }),
      video: { bit_rate: [{ play_addr: { url_list: ['https://example.test/web.mp4'] } }] }
    })
  })
  it.each(['web-cookie', 'web-guest'] as const)('同 ID 补媒体保留 %s 缺少的作品发布地和 IP 字段', async (source) => {
    const primary = { ...work, region: '', city: '0', ip_attribution: '' }
    const extra = {
      ...work,
      region: 'JP',
      city: '1850147',
      ip_attribution: 'IP属地：日本',
      video: { bit_rate: [{ play_addr: { url_list: ['https://example.test/desktop.mp4'] } }] }
    }
    runtime.appWork.mockResolvedValue(envelope(primary))
    runtime.guestWork.mockResolvedValue(envelope(primary))
    runtime.webWork.mockResolvedValue(envelope(extra))
    runtime.guestWebWork.mockResolvedValue(envelope(extra))

    const result = await fetchDouyinWork(api(), id, { webAppSource: source })

    expect(result.data.aweme_detail).toMatchObject({
      region: 'JP',
      city: '1850147',
      ip_attribution: 'IP属地：日本',
      author: work.author,
      publication: { raw: { region: 'JP', city: '1850147', ip_attribution: 'IP属地：日本' }, ip_location: '日本' }
    })
    expect(result.data.aweme_detail.video?.bit_rate?.[0].play_addr.url_list).toEqual(['https://example.test/desktop.mp4'])
  })
  it('网页游客App图文只用同游客来源，账户通道不调用', async () => {
    runtime.guestWork.mockResolvedValue(envelope({ ...work, aweme_type: 68, images: [{ url_list: ['https://example.test/image.jpg'] }] }))
    const result = await fetchDouyinWork(api(), id, { webAppSource: 'web-guest' })
    expect(result.data.aweme_detail.city).toBe('510600')
    expect(runtime.guestWork).toHaveBeenCalledExactlyOnceWith({ aweme_id: id })
    expect(runtime.appWork).not.toHaveBeenCalled()
    expect(runtime.webWork).not.toHaveBeenCalled()
  })
  it.each([403, 429])('Web-App HTTP%i失败不能切另一身份', async (httpStatus) => {
    const error = Object.assign(new Error('blocked'), { httpStatus, kind: 'risk' })
    runtime.appWork.mockRejectedValue(error)
    await expect(fetchDouyinWork(api(), id, { webAppSource: 'web-cookie', appFallback: true })).rejects.toBe(error)
    expect(runtime.appWork).toHaveBeenCalledTimes(1)
    expect(runtime.webWork).not.toHaveBeenCalled()
    expect(runtime.guestWork).not.toHaveBeenCalled()
  })
  it('推送保留订阅者资料但地区取自作品Web-App', async () => {
    runtime.appWork.mockResolvedValue(envelope({ ...work, aweme_type: 68, images: [{ url_list: ['https://example.test/image.jpg'] }] }))
    const subscriber = { user: { nickname: '订阅者', ip_location: '美国' } }
    const item = {
      pushType: 'favorite',
      Detail_Data: { ...work, city: undefined, ip_attribution: undefined, user_info: subscriber },
      targets: []
    } as unknown as Parameters<typeof refreshDouyinPushWork>[1]
    const result = await refreshDouyinPushWork(api(), item, id, 'web-cookie')
    expect(result.Detail_Data).toMatchObject({ city: '510600', ip_attribution: '四川', user_info: subscriber })
    expect(item.Detail_Data.city).toBeUndefined()
  })
})

describe('Web-App评论根回复使用一致来源', () => {
  it('网页游客主评论与回复不调用账户或原生App接口', async () => {
    runtime.guestComments.mockResolvedValue({ success: true, data: { comments: [] } })
    runtime.guestReplies.mockResolvedValue({ success: true, data: { comments: [] } })
    const page = await fetchDouyinComments(api(), { aweme_id: id, number: 1 }, false, true, 'web-guest')
    await fetchDouyinCommentReplies(api(), { aweme_id: id, comment_id: 'root', number: 1 }, page.options)
    expect(runtime.guestComments).toHaveBeenCalledExactlyOnceWith({ aweme_id: id, number: 1, request_mode: 'web-app' })
    expect(runtime.guestReplies).toHaveBeenCalledExactlyOnceWith({ aweme_id: id, comment_id: 'root', number: 1, request_mode: 'web-app' })
    expect(runtime.comments).not.toHaveBeenCalled()
    expect(runtime.replies).not.toHaveBeenCalled()
  })
  it('游客空响应保留失败，不尝试账户来源', async () => {
    runtime.guestComments.mockResolvedValue({ success: false, error: { code: 'EMPTY_RESPONSE', message: 'empty' } })
    await expect(fetchDouyinComments(api(), { aweme_id: id, number: 1 }, true, true, 'web-guest')).rejects.toMatchObject({
      amagiCode: 'EMPTY_RESPONSE'
    })
    expect(runtime.guestComments).toHaveBeenCalledTimes(1)
    expect(runtime.comments).not.toHaveBeenCalled()
  })
})
