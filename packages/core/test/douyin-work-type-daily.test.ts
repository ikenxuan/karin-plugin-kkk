import { describe, expect, it } from 'vitest'

import { DouyinImageSubType, DouyinWorkMainType, getWorkCoverCandidates, getWorkTypeInfo } from '@/platform/douyin/content/workType'
import { buildDouyinWorkDetail } from '@/platform/douyin/types'

// 作品 ID、类型标记、媒体和正文均为合成数据，不来自接口响应。
const DAILY_ID = '1000000000000000404'
const images = [
  { uri: 'daily-first', clip_type: 2, url_list: ['https://fixture.invalid/daily-1.jpg'] },
  { uri: 'daily-second', clip_type: 2, url_list: ['https://fixture.invalid/daily-2.jpg'] }
]

describe('图文限时日常：生命周期与作品媒体形态独立', () => {
  it.each([
    ['无文章字段', undefined],
    ['空对象', {}],
    ['null', null],
    ['数组', []],
    ['非对象', 'article'],
    ['空字符串字段', { article_title: ' ', article_content: '{}', fe_data: '{}' }],
    ['空正文JSON', { article_content: '{"markdown":"","long_article_abstract":""}' }]
  ])('%s不把两图日常变成文章或视频', (_name, article_info) => {
    const data = buildDouyinWorkDetail({ aweme_id: DAILY_ID, aweme_type: 68, is_story: 1, images, article_info })
    const before = structuredClone(data)
    const type = getWorkTypeInfo(data)
    expect(type).toMatchObject({
      mainType: DouyinWorkMainType.IMAGE,
      subType: DouyinImageSubType.GALLERY,
      isArticle: false,
      isVideo: false,
      isImage: true,
      templatePath: 'douyin/image-work'
    })
    expect(getWorkCoverCandidates(type, data)).toEqual(images[0].url_list)
    expect(data).toEqual(before)
  })

  it('is_25_story仅生命周期标记；有两图但aweme_type为0仍按图文模板', () => {
    const data = buildDouyinWorkDetail({ aweme_id: DAILY_ID, aweme_type: 0, is_25_story: 1, images })
    expect(getWorkTypeInfo(data)).toMatchObject({ isArticle: false, isImage: true, isVideo: false, templatePath: 'douyin/image-work' })
  })

  it('aweme_type=68暂无图片时也不能虚构视频类型', () => {
    expect(getWorkTypeInfo(buildDouyinWorkDetail({ aweme_type: 68, is_story: 1, images: [] }))).toMatchObject({
      isImage: true,
      isVideo: false,
      isArticle: false,
      templatePath: 'douyin/image-work'
    })
  })

  it.each([
    { article_title: '真实文章字段（离线占位）', article_content: '{"markdown":"文章正文"}', fe_data: '{}' },
    { article_title: '', article_content: '{"markdown":"文章正文"}', fe_data: '{}' },
    { article_title: '', article_content: '{"long_article_abstract":"文章摘要"}', fe_data: '{}' }
  ])('有效长文章字段仍优先于视频枚举，不污染原对象', (article_info) => {
    const data = buildDouyinWorkDetail({ aweme_type: 0, images: null, article_info })
    const before = structuredClone(data)
    expect(getWorkTypeInfo(data)).toMatchObject({ isArticle: true, isImage: false, isVideo: false, templatePath: 'douyin/article-work' })
    expect(data).toEqual(before)
  })

  it('平台显式163保留文章类型，不能因为正文暂缺改成图文', () => {
    expect(getWorkTypeInfo(buildDouyinWorkDetail({ aweme_type: 163, article_info: {} }))).toMatchObject({
      isArticle: true,
      isImage: false,
      isVideo: false,
      templatePath: 'douyin/article-work'
    })
  })
})

describe('图文日常修正不破坏普通作品类型', () => {
  it.each([0, 4, 55, 61])('aweme_type=%s、无图无文章节点仍保持视频模板', (aweme_type) => {
    expect(getWorkTypeInfo(buildDouyinWorkDetail({ aweme_type, article_info: {}, images: null }))).toMatchObject({
      isVideo: true,
      isImage: false,
      isArticle: false,
      templatePath: 'douyin/video-work'
    })
  })

  it('is_slides保留图文合辑类型而不是改变生命周期', () => {
    expect(
      getWorkTypeInfo(buildDouyinWorkDetail({ aweme_type: 68, images, is_slides: true, is_25_story: 1, article_info: {} }))
    ).toMatchObject({
      subType: DouyinImageSubType.COLLECTION,
      isArticle: false,
      isVideo: false,
      isImage: true,
      isCollection: true
    })
  })
})
