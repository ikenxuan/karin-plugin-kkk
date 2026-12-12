import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'

import type { BangumiBilibiliData } from '../../core/ktr/template/bilibili/bangumi/components/types'
import type { BilibiliDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_DRAW/components/types'
import type { BilibiliForwardDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_FORWARD/components/types'
import type { DouyinArticleWorkData } from '../../core/ktr/template/douyin/article-work/components/types'
import type { DouyinCommentData } from '../../core/ktr/template/douyin/comment/components/types'
import type { DouyinFavoriteListData } from '../../core/ktr/template/douyin/favorite-list/components/types'
import type { DouyinImageStickerData } from '../../core/ktr/template/douyin/image-sticker/components/types'
import type { DouyinImageWorkData } from '../../core/ktr/template/douyin/image-work/components/types'
import type { DouyinMixData } from '../../core/ktr/template/douyin/mix/components/types'
import type { DouyinVideoWorkData } from '../../core/ktr/template/douyin/video-work/components/types'
import type { HelpData } from '../../core/ktr/template/other/help/components/types'
import type { GlobalStatisticsData } from '../../core/ktr/template/statistics/global/components/types'
import type { GroupStatisticsData } from '../../core/ktr/template/statistics/group/components/types'
import type { XiaohongshuNoteInfoData } from '../../core/ktr/template/xiaohongshu/noteInfo/components/types'
import { buildHelpMenu } from '../../core/src/apps/help-menu'
import { KTR_TEMPLATE_ROUTES, SHOWCASE_ITEMS } from '../lib/home-data'
import { renderHomeTemplatePreview } from '../lib/home-template-preview'
import { generateHomeTemplateFixtures, generateHomeTemplateMock, getHomeTemplateSchema } from '../scripts/home-template-mocks'

describe('automatically generated homepage KTR mock data', () => {
  it('derives a route schema from its current TypeScript Data interface', async () => {
    const schema = await getHomeTemplateSchema('douyin/article-work')

    expect(schema).toMatchObject({ type: 'object' })
    expect(schema.required).toEqual(expect.arrayContaining(['title', 'markdown', 'images', 'read_time', 'share_url']))
    expect(schema.properties).toHaveProperty('cover_url')
  }, 30_000)

  it('generates deterministic Chinese article data and safe media URLs', async () => {
    const first = await generateHomeTemplateMock('douyin/article-work', 420)
    const second = await generateHomeTemplateMock('douyin/article-work', 420)

    expect(first).toEqual(second)
    expect(first).toMatchObject({
      title: expect.any(String),
      markdown: expect.any(String),
      images: expect.arrayContaining([expect.objectContaining({ markdown_url: expect.stringContaining('skeleton.invalid') })]),
      share_url: expect.stringContaining('example.invalid')
    })
    expect(first.title).toMatch(/[\u3400-\u9fff]/)
    expect(first.markdown).toMatch(/[\u3400-\u9fff]/)
  })

  it('generates a structurally valid mock for every registered homepage template', async () => {
    const ajv = new Ajv({ strict: false, allErrors: true })
    for (const { route } of KTR_TEMPLATE_ROUTES) {
      const schema = await getHomeTemplateSchema(route)
      const mock = await generateHomeTemplateMock(route, 20261211)
      const validate = ajv.compile(schema)

      expect(validate(mock), `${route}: ${JSON.stringify(validate.errors)}`).toBe(true)
    }
  }, 180_000)

  it('uses the same generated data for build-time fonts and rendered previews', async () => {
    const fixtures = await generateHomeTemplateFixtures()
    for (const { route } of KTR_TEMPLATE_ROUTES) {
      expect(fixtures[route]!.data, route).toEqual(await generateHomeTemplateMock(route))
    }
  }, 120_000)

  it('links article markdown to its generated images and formats string counters as numbers', async () => {
    const data = (await generateHomeTemplateMock('douyin/article-work', 420)) as unknown as DouyinArticleWorkData

    expect(data.markdown).toContain(`](${data.images[0]!.markdown_url})`)
    for (const count of [data.dianzan, data.pinglun, data.shouchang, data.share, data.获赞, data.关注, data.粉丝]) {
      expect(count).toMatch(/^\d[\d,.]*(?:万|亿)?$/)
    }
  })

  it('generates comment photos as media URLs and keeps timestamps in the presentable range', async () => {
    const data = (await generateHomeTemplateMock('douyin/comment', 420)) as unknown as DouyinCommentData

    expect(data.CreateTime).toBeGreaterThan(1_700_000_000)
    expect(data.VideoFPS).toBeGreaterThan(0)
    for (const comment of data.CommentsData) {
      for (const image of comment.commentimages ?? []) expect(image).toMatch(/^https:\/\/skeleton\.invalid\/\d+\/\d+\//)
      expect(JSON.stringify(comment.text)).toMatch(/[\u3400-\u9fff]/)
    }
  })

  it('does not repeat the same text node inside a generated showcase rich-text block', async () => {
    const data = await generateHomeTemplateMock('douyin/image-work')
    const collectDocuments = (value: unknown): Array<{ nodes: Array<{ text?: string }> }> => {
      if (!value || typeof value !== 'object') return []
      if ('version' in value && value.version === 1 && 'nodes' in value && Array.isArray(value.nodes)) {
        return [value as { nodes: Array<{ text?: string }> }]
      }
      return Object.values(value).flatMap(collectDocuments)
    }
    const documents = collectDocuments(data)

    expect(documents.length).toBeGreaterThan(0)
    for (const document of documents) {
      const texts = document.nodes.map(({ text }) => text?.trim()).filter((text): text is string => Boolean(text))
      expect(new Set(texts).size).toBe(texts.length)
    }
  })

  it('keeps statistics dates, axes and nonnegative series consistent', async () => {
    const global = (await generateHomeTemplateMock('statistics/global', 420)) as unknown as GlobalStatisticsData
    const group = (await generateHomeTemplateMock('statistics/group', 420)) as unknown as GroupStatisticsData

    expect(global.platformTrend.dates).toHaveLength(30)
    expect(global.platformTrend.dates).toEqual([...global.platformTrend.dates].sort())
    expect(new Set(global.platformTrend.dates).size).toBe(30)
    expect(global.platformTrend.dates.every((date) => /^2026-\d{2}-\d{2}$/.test(date))).toBe(true)
    for (const { values } of global.platformTrend.series) {
      expect(values).toHaveLength(global.platformTrend.dates.length)
      expect(values.every((value) => Number.isInteger(value) && value >= 0)).toBe(true)
    }
    expect(global.weekday).toHaveLength(7)
    expect(global.weekday.every((value) => value >= 0)).toBe(true)
    expect(group.hourly).toHaveLength(24)
    for (const { values } of group.platformHourly) expect(values).toHaveLength(24)
    for (const [x, y, count] of global.userActivity.cells) {
      expect(x).toBeLessThan(global.userActivity.xLabels.length)
      expect(y).toBeLessThan(global.userActivity.yLabels.length)
      expect(count).toBeGreaterThan(0)
    }
    expect(global.sizeBuckets.map(({ label }) => label)).toEqual(['1–10人', '11–50人', '51–100人', '100人以上'])
    expect(global.silenceBuckets.map(({ label }) => label)).toEqual(['1–7天', '8–30天', '31–90天', '90天以上'])
    expect(global.userActivity.xLabels).toEqual(['1–10人', '11–50人', '51–100人', '100人以上'])
    expect(global.userActivity.yLabels).toEqual(['1–10次', '11–50次', '51–100次', '100次以上'])
    for (const metric of [...global.metrics, ...group.metrics]) {
      expect(metric.buckets.map(({ upper }) => upper)).toEqual(['≤1s', '≤3s', '≤5s', '≤10s'])
    }
    for (const { box } of global.groupActivity) expect(box).toEqual([...box].sort((a, b) => a - b))
  })

  it('keeps sticker placement inside its image and uses a readable font size', async () => {
    const data = (await generateHomeTemplateMock('douyin/image-sticker', 420)) as unknown as DouyinImageStickerData

    expect(data.width).toBeGreaterThan(0)
    expect(data.height).toBeGreaterThan(0)
    for (const sticker of data.stickers) {
      expect(sticker.x).toBeGreaterThanOrEqual(0)
      expect(sticker.x + sticker.width).toBeLessThanOrEqual(1)
      expect(sticker.y + sticker.height).toBeLessThanOrEqual(1)
      expect(sticker.scale).toBeGreaterThan(0)
      expect(sticker.style.opacity).toBeGreaterThanOrEqual(0)
      expect(sticker.style.opacity).toBeLessThanOrEqual(1)
      expect(sticker.style.fontSize).toBeLessThan(100)
    }
  })

  it('keeps generated rich-text nodes within the supported plain-text and Bilibili semantic variants', async () => {
    const routes = [...new Set(SHOWCASE_ITEMS.map(({ templateRoute }) => templateRoute))]
    const collectDocuments = (value: unknown): Array<{ nodes?: Array<Record<string, unknown>> }> => {
      if (!value || typeof value !== 'object') return []
      if ('version' in value && value.version === 1 && 'nodes' in value && Array.isArray(value.nodes)) {
        return [value as { nodes: Array<Record<string, unknown>> }]
      }
      return Object.values(value).flatMap(collectDocuments)
    }

    for (const route of routes) {
      const data = await generateHomeTemplateMock(route)
      for (const document of collectDocuments(data)) {
        for (const node of document.nodes ?? []) {
          expect(node.type, route).toMatch(/^(?:text|topic|at)$/)
          expect(node.text, route).toEqual(expect.any(String))
          expect(node).not.toHaveProperty('style')
        }
      }
    }
  }, 120_000)

  it('generates a compact, semantically correct Bilibili forward dynamic', async () => {
    const data = (await generateHomeTemplateMock('bilibili/dynamic/DYNAMIC_TYPE_FORWARD', 420)) as unknown as BilibiliForwardDynamicData
    const originalBranches = Object.entries(data.original_content).filter(([, value]) => value !== undefined)

    expect(originalBranches).toHaveLength(1)
    expect(data.dynamicTYPE).toMatch(/转发动态/)
    expect(data.imgList === null || data.imgList.every((url) => /^https:\/\/skeleton\.invalid\/\d+\/\d+\//.test(url))).toBe(true)

    if (data.original_content.DYNAMIC_TYPE_AV) {
      expect(data.original_content.DYNAMIC_TYPE_AV.duration_text).toMatch(/^\d{1,2}:\d{2}$/)
    }

    const findNamedValues = (value: unknown, key: RegExp): unknown[] => {
      if (!value || typeof value !== 'object') return []
      return Object.entries(value).flatMap(([name, child]) => [...(key.test(name) ? [child] : []), ...findNamedValues(child, key)])
    }

    expect(findNamedValues(data, /vipstatus/i).every((status) => status === 0 || status === 1)).toBe(true)
    expect(findNamedValues(data, /user_shortid/i).every((id) => /^\d+$/.test(String(id)))).toBe(true)
  })

  it('uses valid Bilibili image layouts and artwork metadata instead of prose', async () => {
    const draw = (await generateHomeTemplateMock('bilibili/dynamic/DYNAMIC_TYPE_DRAW', 420)) as unknown as BilibiliDynamicData
    const video = (await generateHomeTemplateMock('douyin/video-work', 420)) as unknown as DouyinVideoWorkData & { dynamicTYPE: string }

    expect(['auto', 'vertical', 'waterfall', 'grid']).toContain(draw.imageLayout)
    expect(draw.image_url.every((image: { image_src: string }) => image.image_src.startsWith('https://skeleton.invalid/'))).toBe(true)
    expect(video.resolution?.name).toMatch(/^\d{3,4}P$/)
    expect(video.dynamicTYPE).toMatch(/视频作品/)
  })

  it('generates meaningful Bilibili bangumi metadata and a coherent episode list', async () => {
    const data = (await generateHomeTemplateMock('bilibili/bangumi', 420)) as unknown as BangumiBilibiliData

    expect(data.Actors).toContain('：')
    expect(data.Evaluate).toMatch(/故事|日常|相遇/)
    expect(data.Styles).toEqual(['奇幻', '治愈', '日常'])
    expect(data.subtitle).toMatch(/话/)
    expect(data.Stat.follow_text).toMatch(/^\d+(?:\.\d+)?万追番$/)
    expect(data.Episodes.map(({ episode }) => episode)).toEqual(data.Episodes.map((_, index) => data.Episodes.length - index))
    expect(data.length).toBe(data.Episodes.length)
    expect(data.newEP.desc).toBe(`更新至第${data.Episodes.length}话`)
    expect(data.posterPage).toBe(1)
    expect(data.posterPageSize).toBeGreaterThanOrEqual(data.Episodes.length)
  })

  it('generates Douyin live and comment metadata with platform-shaped values', async () => {
    const live = await generateHomeTemplateMock('douyin/live', 420)
    const comment = (await generateHomeTemplateMock('douyin/comment', 420)) as unknown as DouyinCommentData

    expect(live.partition_title).toBe('生活分享')
    expect(live.resolution).toMatch(/^\d{3,4}P$/)
    expect(live.city).toMatch(/杭州|苏州|上海|成都|广州/)
    expect(live.user_count_str).toMatch(/人正在看$/)
    expect(comment.VideoSize).toMatch(/^\d+(?:\.\d+)?$/)
    if (comment.Type === '视频') expect(comment.Resolution).toMatch(/^\d{3,4}P$/)
    expect(comment.maxDepth).toBe(6)
    expect(comment.suggestWrod.every((word) => !/\s/.test(word))).toBe(true)
  })

  it('keeps every Douyin favorite-list account id numeric', async () => {
    const data = (await generateHomeTemplateMock('douyin/favorite-list', 420)) as unknown as DouyinFavoriteListData

    expect(data.liker_username).not.toMatch(/^\d+$/)
    expect(data.author_username).not.toMatch(/^\d+$/)
    expect(data.liker_douyin_id).toMatch(/^\d+$/)
    expect(data.author_douyin_id).toMatch(/^\d+$/)
  })

  it('uses the live-photo tip template defaults without fixture data', async () => {
    const schema = await getHomeTemplateSchema('other/live-photo-tip')
    const data = await generateHomeTemplateMock('other/live-photo-tip')

    expect(schema.required ?? []).not.toEqual(expect.arrayContaining(['title', 'description']))
    expect(data).toEqual({})

    const html = await renderHomeTemplatePreview('other/live-photo-tip')
    expect(html).toContain('实况照片已生成')
    expect(html).toContain('保存原图到相册即可识别为实况图')
  }, 60_000)

  it('builds the help canvas from the real Core command menu, not generated filler', async () => {
    const data = (await generateHomeTemplateMock('other/help')) as unknown as HelpData

    expect(data).toMatchObject({
      title: 'KKK插件帮助页面',
      role: 'master',
      menu: expect.arrayContaining([
        expect.objectContaining({ title: '常用功能' }),
        expect.objectContaining({ title: '推送相关' }),
        expect.objectContaining({ title: '设置相关' }),
        expect.objectContaining({ title: '其他' })
      ])
    })
    const menu = data.menu ?? []
    expect(menu).toHaveLength(4)
    expect(menu[0]?.items[0]).toMatchObject({
      title: '自动识别分享链接进行解析',
      description: '支持「抖音」「哔哩哔哩」「快手」「小红书」',
      icon: 'ph:link-fill'
    })
    expect(data.list).toHaveLength(
      menu.flatMap((group: { items: unknown[]; subGroups?: Array<{ items: unknown[] }> }) => [
        ...group.items,
        ...(group.subGroups?.flatMap(({ items }) => items) ?? [])
      ]).length
    )
  })

  it('keeps Core permission filtering when building the shared help menu', () => {
    const memberMenu = buildHelpMenu('member', {
      platforms: { douyin: true, bilibili: true, kuaishou: true, xiaohongshu: true },
      pushPermissions: { douyin: 'group.owner', bilibili: 'admin' }
    })

    expect(memberMenu.find(({ title }) => title === '推送相关')).toBeUndefined()
  })

  it('keeps the liker name separate from numeric engagement counters', async () => {
    const favorite = (await generateHomeTemplateMock('douyin/favorite-list', 420)) as unknown as DouyinFavoriteListData

    expect(favorite.liker_username).not.toMatch(/^\d+$/)
    for (const key of ['dianzan', 'pinglun', 'shouchang', 'share', 'tuijian'] as const) {
      expect(favorite[key]).toMatch(/^\d[\d,.]*(?:万|亿)?$/)
    }
  })

  it('keeps Douyin artwork counts aligned with the displayed image list', async () => {
    const imageWork = (await generateHomeTemplateMock('douyin/image-work', 420)) as unknown as DouyinImageWorkData

    expect(imageWork.image_list.total_count).toBe(imageWork.image_list.images.length)
  })

  it('keeps collaboration totals aligned with their creator lists', async () => {
    for (const route of ['douyin/video-work', 'douyin/image-work']) {
      const data = (await generateHomeTemplateMock(route, 420)) as unknown as {
        cooperation_info?: { co_creator_nums: number; co_creators: unknown[] }
      }
      const cooperation = data.cooperation_info

      if (cooperation) expect(cooperation.co_creator_nums, route).toBe(cooperation.co_creators.length)
    }
  })

  it('keeps all Douyin comment Live Photo flags aligned with their image lists', async () => {
    const data = (await generateHomeTemplateMock('douyin/comment', 420)) as unknown as DouyinCommentData

    for (const comment of data.CommentsData) {
      if (comment.commentimages && comment.commentImageLivePhotos) {
        expect(comment.commentImageLivePhotos).toHaveLength(comment.commentimages.length)
      }
      for (const reply of comment.replyComment ?? []) {
        if (reply.image_list && reply.imageLivePhotos) expect(reply.imageLivePhotos).toHaveLength(reply.image_list.length)
      }
    }
  })

  it('keeps Xiaohongshu video cover and image list consistent', async () => {
    const data = (await generateHomeTemplateMock('xiaohongshu/noteInfo', 420)) as unknown as XiaohongshuNoteInfoData

    if (data.is_video) expect(data.image_list).toEqual([data.image_url])
    else expect(data.image_list?.[0]).toBe(data.image_url)
  })

  it('keeps Douyin mix episode order, totals, and pagination consistent', async () => {
    const data = (await generateHomeTemplateMock('douyin/mix', 420)) as unknown as DouyinMixData
    const episodeNumbers = data.episodes.map(({ episode }) => episode)

    expect(episodeNumbers).toEqual([...episodeNumbers].sort((a, b) => b - a))
    expect(episodeNumbers).toEqual(Array.from({ length: episodeNumbers.length }, (_, index) => episodeNumbers.length - index))
    expect(data.updated_to_episode).toBe(episodeNumbers[0])
    expect(data.total_episode).toBe(data.updated_to_episode)
    expect(data.posterPage).toBe(1)
    expect(data.posterPageSize).toBeGreaterThanOrEqual(data.episodes.length)
  })

  it('isolates concurrent seeds and does not let a caller corrupt cached mocks', async () => {
    const [first, otherSeed, repeated] = await Promise.all([
      generateHomeTemplateMock('douyin/article-work', 81),
      generateHomeTemplateMock('douyin/article-work', 82),
      generateHomeTemplateMock('douyin/article-work', 81)
    ])
    expect(first).toEqual(repeated)
    expect(first).not.toEqual(otherSeed)
    first.images = []
    expect(await generateHomeTemplateMock('douyin/article-work', 81)).toEqual(repeated)
  })
})
