import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Message } from 'node-karin'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const runtime = vi.hoisted(() => ({ render: vi.fn() }))
vi.mock('@ikenxuan/amagi', () => ({ default: () => ({ douyin: { web: {}, app: {} }, bilibili: {}, kuaishou: {}, xiaohongshu: {} }) }))
vi.mock('@/platform/douyin/content/image', async () => {
  const { pickChromiumImageUrl } = await import('../ktr/utils/imageUrl')
  const { getWorkCoverUrl } = await import('../src/platform/douyin/content/workType')
  return {
    getDouyinImageStickerOverlays: () => [],
    getDouyinImageStickers: () => [],
    pickChromiumImageUrl,
    processDouyinImageUrl: async (url: string) => url,
    resolveDouyinWorkCoverUrl: async (type: Parameters<typeof getWorkCoverUrl>[0], data: Parameters<typeof getWorkCoverUrl>[1]) =>
      getWorkCoverUrl(type, data)
  }
})
vi.mock('@/module/utils/common/Common', () => ({ Count: (value: number) => String(value) }))
vi.mock('@/module/utils/Render', () => ({ Render: runtime.render }))
vi.mock('@/module/utils/config/Config', () => ({ Config: { amagi: {} } }))
vi.mock('@/module/utils/amagi/douyinShare', () => ({ getDouyinAppSignerBaseUrl: vi.fn(), prepareDouyinShareDataFile: vi.fn() }))
vi.mock('@/module/utils/runtime/logger', () => ({ logger: { warn: vi.fn(), debug: vi.fn() } }))

import { configurePublicationDataDirectory } from '../src/platform/douyin/publication'
import { renderFavoriteImage, renderRecommendImage, renderWorkImage } from '../src/platform/douyin/push/render'
import { buildDouyinWorkDetail } from '../src/platform/douyin/types'

const directory = mkdtempSync(join(tmpdir(), 'kkk-work-presentation-'))
beforeAll(() => {
  writeFileSync(
    join(directory, 'geonames-publish-countries.json'),
    JSON.stringify({ CN: { name_en: 'China', iso3: 'CHN', geoname_id: '1814991' } })
  )
  writeFileSync(join(directory, 'cn-publish-locations.json'), JSON.stringify({ '450100': { province: '广西壮族自治区', city: '南宁市' } }))
  configurePublicationDataDirectory(directory)
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))
beforeEach(() => {
  vi.resetAllMocks()
  runtime.render.mockResolvedValue([{ type: 'image', file: 'base64://b2ZmbGluZQ==' }])
})

const author = {
  uid: '123',
  sec_uid: 'author-123',
  nickname: '真实作品作者',
  ip_location: '重庆',
  avatar_thumb: { url_list: ['https://fixture.invalid/avatar.jpg'] }
}
const raw = {
  aweme_id: '1000000000000000211',
  aweme_type: 0,
  desc: '离线作品正文',
  create_time: 1797941700,
  author,
  statistics: { digg_count: 10, comment_count: 2, share_count: 3, collect_count: 4 },
  city: '450100',
  region: 'CN',
  ip_attribution: '广西',
  publication_source: 'web-app' as const,
  risk_infos: { content: '个人观点，仅供参考', type: 351, warn: true },
  is_aigc_media: false
}
const options = (work: Parameters<typeof buildDouyinWorkDetail>[0]): Parameters<typeof renderWorkImage>[0] => ({
  e: {} as Message,
  Detail_Data: buildDouyinWorkDetail(work),
  create_time: raw.create_time,
  shareLink: 'https://www.douyin.com/video/1000000000000000211'
})

const cases = [
  { route: 'douyin/video-work', work: { ...raw, video: { cover: { url_list: ['https://fixture.invalid/cover.jpg'] } } } },
  {
    route: 'douyin/image-work',
    work: { ...raw, aweme_type: 68, images: [{ url_list: ['https://fixture.invalid/image.jpg'], clip_type: 2 }] }
  },
  {
    route: 'douyin/article-work',
    work: { ...raw, aweme_type: 163, article_info: { article_title: '文章', article_content: '{"markdown":"离线正文"}', fe_data: '{}' } }
  }
]

describe('五类海报数据链真实来源', () => {
  it.each(cases)('$route三项属地与通用提示独立传值', async ({ route, work }) => {
    await renderWorkImage(options(work))
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      route,
      expect.objectContaining({
        author_ip_location: '重庆',
        ip_location: '广西',
        publish_location: '广西壮族自治区 · 南宁市',
        platform_notice: '个人观点，仅供参考',
        ai_label: undefined,
        author_declaration: undefined
      })
    )
  })
  it('同作者资料可恢复旧作者属地，不改作品发布地', async () => {
    const work = buildDouyinWorkDetail(raw, { user_info: { user: { ...author, ip_location: '四川' } } })
    await renderWorkImage({ ...options(raw), Detail_Data: work })
    expect(runtime.render.mock.calls[0]?.[2]).toMatchObject({
      author_ip_location: '四川',
      ip_location: '广西',
      publish_location: '广西壮族自治区 · 南宁市'
    })
  })
  it('作者声明只进独立声明字段，不生成AI', async () => {
    await renderWorkImage(options({ ...raw, risk_infos: { content: '作者声明：内容由 AI 生成', type: 44, warn: true } }))
    expect(runtime.render.mock.calls[0]?.[2]).toMatchObject({
      author_declaration: '作者声明：内容由 AI 生成',
      platform_notice: undefined,
      ai_label: undefined
    })
  })
  it('AI事实字段仍独立，同一提示可由UI去重', async () => {
    await renderWorkImage(options({ ...raw, risk_infos: { content: '作品含 AI 生成内容', warn: true }, is_aigc_media: true }))
    expect(runtime.render.mock.calls[0]?.[2]).toMatchObject({
      platform_notice: '作品含 AI 生成内容',
      ai_label: '作品含 AI 生成内容',
      author_declaration: undefined
    })
  })
  it.each([renderFavoriteImage, renderRecommendImage])('喜欢/推荐只取作品作者，不把订阅者IP当作者', async (render) => {
    const work = buildDouyinWorkDetail(raw, {
      user_info: { user: { uid: '999', sec_uid: 'subscriber', nickname: '订阅者', ip_location: '美国' } },
      author_user_info: { user: { ...author, ip_location: '福建' } }
    })
    await render({
      e: {} as Message,
      Detail_Data: work as Parameters<typeof render>[0]['Detail_Data'],
      create_time: raw.create_time,
      shareLink: 'https://www.douyin.com/video/1000000000000000211',
      remark: '订阅者'
    })
    expect(runtime.render.mock.calls[0]?.[2]).toMatchObject({
      author_ip_location: '福建',
      ip_location: '广西',
      platform_notice: '个人观点，仅供参考'
    })
    expect(runtime.render.mock.calls[0]?.[2].author_ip_location).not.toBe('美国')
  })
})

describe('头部身份与作者属地统一来源', () => {
  const differentUser = {
    uid: '999',
    sec_uid: 'other-author',
    nickname: '错误用户B',
    ip_location: '美国',
    avatar_thumb: { url_list: ['https://fixture.invalid/wrong-user.jpg'] }
  }
  it.each(cases)('$route不同用户资料不能替换作品作者头部', async ({ route, work }) => {
    const detail = buildDouyinWorkDetail(work, { user_info: { user: differentUser } })
    await renderWorkImage({ ...options(work), Detail_Data: detail })
    expect(runtime.render).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      route,
      expect.objectContaining({
        username: author.nickname,
        avater_url: author.avatar_thumb.url_list[0],
        author_ip_location: '重庆'
      })
    )
    expect(JSON.stringify(runtime.render.mock.calls[0]?.[2])).not.toContain('wrong-user.jpg')
    expect(runtime.render.mock.calls[0]?.[2].username).not.toBe(differentUser.nickname)
  })
  it.each([renderFavoriteImage, renderRecommendImage])('推荐喜欢的错误author_user_info不能污染头像账号', async (render) => {
    const detail = buildDouyinWorkDetail(raw, { user_info: { user: differentUser }, author_user_info: { user: differentUser } })
    await render({
      e: {} as Message,
      Detail_Data: detail as Parameters<typeof render>[0]['Detail_Data'],
      create_time: raw.create_time,
      shareLink: 'https://www.douyin.com/video/1000000000000000211',
      remark: '订阅者B'
    })
    expect(runtime.render.mock.calls[0]?.[2]).toMatchObject({
      author_username: author.nickname,
      author_avatar: author.avatar_thumb.url_list[0],
      author_ip_location: '重庆'
    })
    expect(runtime.render.mock.calls[0]?.[2].author_avatar).not.toBe(differentUser.avatar_thumb.url_list[0])
  })
  it('长平台提示经过真实消费者仍完整，没有512字符静默丢失', async () => {
    const content = `内容真实性存疑，请注意甄别\n${'平台长原文'.repeat(150)}`
    await renderWorkImage(options({ ...raw, risk_infos: { content, type: 23, warn: true } }))
    expect(runtime.render.mock.calls[0]?.[2]).toMatchObject({
      platform_notice: content,
      ai_label: undefined,
      author_declaration: undefined
    })
  })
})
