import { describe, expect, it } from 'vitest'

import type { BilibiliDynamicData } from '../../core/ktr/template/bilibili/dynamic/DYNAMIC_TYPE_DRAW/components/types'
import type { BilibiliUserListData } from '../../core/ktr/template/bilibili/userlist/components/types'
import type { BilibiliVideoInfoData } from '../../core/ktr/template/bilibili/videoInfo/components/types'
import type { DouyinCommentData } from '../../core/ktr/template/douyin/comment/components/types'
import type { DouyinMixData } from '../../core/ktr/template/douyin/mix/components/types'
import type { DouyinUserVideoListData } from '../../core/ktr/template/douyin/user_profile/components/types'
import type { DouyinUserListData } from '../../core/ktr/template/douyin/userlist/components/types'
import { generateHomeTemplateMock } from '../scripts/home-template-mocks'

describe('integrated homepage KTR mock data', () => {
  it('applies route-aware semantics before returning a generated Bilibili video canvas', async () => {
    const video = (await generateHomeTemplateMock('bilibili/videoInfo')) as unknown as BilibiliVideoInfoData
    const counts = video.hotDanmaku?.map(({ count }) => Number(count)) ?? []

    expect(video.bvid).toMatch(/^BV1[0-9A-Za-z]{9}$/)
    expect(counts.every((count) => Number.isInteger(count) && count >= 0)).toBe(true)
    expect(counts).toEqual([...counts].sort((left, right) => right - left))
  }, 30_000)

  it('normalizes generated Douyin profile units and countdown to match the real Core consumer', async () => {
    const profile = (await generateHomeTemplateMock('douyin/user_profile')) as unknown as DouyinUserVideoListData

    expect(profile.videos.map(({ index }) => index)).toEqual(profile.videos.map((_, index) => index + 1))
    expect(profile.videos.every(({ duration }) => Number.isInteger(duration) && duration >= 1000)).toBe(true)
    expect(profile.timeoutSeconds).toBe(120)
    expect(profile.user.signature).toMatch(/[\u3400-\u9fff]/)
  })

  it('keeps generated numeric creation timestamps within the current homepage sample date', async () => {
    const video = (await generateHomeTemplateMock('bilibili/videoInfo')) as unknown as BilibiliVideoInfoData
    const comment = (await generateHomeTemplateMock('douyin/comment')) as unknown as DouyinCommentData
    const dates = [
      video.ctime,
      comment.CreateTime,
      ...comment.CommentsData.map(({ create_time }) => create_time),
      ...comment.CommentsData.flatMap(({ replyComment }) => replyComment?.map(({ create_time }) => create_time) ?? [])
    ].map((timestamp) => new Date(timestamp * 1000).toISOString().slice(0, 10))

    expect(dates.every((date) => date === '2026-12-10')).toBe(true)
  })

  it('returns only supported, active Douyin push types in the generated subscription list', async () => {
    const list = (await generateHomeTemplateMock('douyin/userlist')) as unknown as DouyinUserListData
    const allowed = new Set(['post', 'favorite', 'recommend', 'live'])

    expect(list.renderOpt.length).toBeGreaterThan(0)
    expect(list.renderOpt.every(({ pushTypes }) => pushTypes.some((type) => allowed.has(type)))).toBe(true)
    expect(list.renderOpt.every(({ pushTypes }) => pushTypes.every((type) => allowed.has(type)))).toBe(true)
  })

  it('generates four distinct Bilibili subscribers for the two-column showcase instead of cloning the last card', async () => {
    const list = (await generateHomeTemplateMock('bilibili/userlist')) as unknown as BilibiliUserListData

    expect(list.renderOpt).toHaveLength(4)
    expect(new Set(list.renderOpt.map(({ username }) => username)).size).toBe(4)
    expect(new Set(list.renderOpt.map(({ host_mid }) => host_mid)).size).toBe(4)
    expect(list.renderOpt.some(({ username }) => username.includes('来访'))).toBe(false)
  })

  it('returns a compact image grid and valid interaction counts for generated Bilibili DRAW', async () => {
    const draw = (await generateHomeTemplateMock('bilibili/dynamic/DYNAMIC_TYPE_DRAW')) as unknown as BilibiliDynamicData

    expect(draw.imageLayout).toBe('grid')
    expect(draw.image_url.every(({ image_src }) => /^https:\/\/skeleton\.invalid\/1600\/1000\//.test(image_src))).toBe(true)
    for (const count of [draw.dianzan, draw.pinglun, draw.share]) {
      expect(Number.isInteger(Number(count)) && Number(count) >= 0).toBe(true)
    }
  })

  it('keeps required image_list fields on every generated six-level comment reply', async () => {
    const comment = (await generateHomeTemplateMock('douyin/comment')) as unknown as DouyinCommentData

    for (const root of comment.CommentsData) {
      for (const reply of root.replyComment ?? []) {
        expect(Object.hasOwn(reply, 'image_list')).toBe(true)
        expect(reply.label_text).toBe('')
      }
    }
  })

  it('generates a Douyin mix title rather than reusing a creator nickname', async () => {
    const mix = (await generateHomeTemplateMock('douyin/mix')) as unknown as DouyinMixData

    expect(mix.mix_name).not.toBe(mix.author.nickname)
    expect(mix.mix_name).toMatch(/合集|系列|小剧场/)
    expect(mix.desc).toMatch(/故事|剧情|相遇|旅程/)
  })
})
