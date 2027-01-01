import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// 仅隔离海报外壳和二维码头像（后者会发起媒体请求）；评论组件、富文本及图片图标仍使用生产实现。
vi.mock('../ktr/template/components/DefaultLayout', () => ({
  DefaultLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
vi.mock('../ktr/template/components/QRCodeWithAvatar', () => ({
  QRCodeWithAvatar: () => <span data-fixture="offline-qrcode" />
}))

import { DouyinComment } from '../ktr/template/douyin/comment/components/Comment'
import type { DouyinCommentData } from '../ktr/template/douyin/comment/components/types'
import type { DouyinSubComment } from '../ktr/template/douyin/components/types'

type Comment = DouyinCommentData['CommentsData'][number]
const text = { version: 1 as const, platform: 'douyin' as const, nodes: [{ type: 'text' as const, text: '原样正文' }] }
const image = 'https://example.test/comment.jpg'
const secondImage = 'https://example.test/second.jpg'
const data: DouyinCommentData = {
  Type: '视频',
  CommentLength: 1,
  Region: '未知',
  suggestWrod: [],
  Resolution: null,
  share_url: 'https://example.test/video/fixture',
  Author: '测试作者',
  AuthorAvatar: 'data:image/svg+xml,%3Csvg%20xmlns="http://www.w3.org/2000/svg"/%3E',
  Statistics: { digg_count: 0, comment_count: 1, share_count: 0, collect_count: 0 },
  CreateTime: 0,
  CommentsData: []
}
const comment = (overrides: Partial<Comment> = {}): Comment => ({
  cid: 'root',
  nickname: '主评论',
  userimageurl: '',
  text,
  digg_count: 3,
  ip_label: '根操作区域',
  create_time: 0,
  ...overrides
})
const reply = (overrides: Partial<DouyinSubComment> = {}): DouyinSubComment => ({
  cid: 'reply',
  nickname: '子评论',
  userimageurl: '',
  text,
  digg_count: 1,
  ip_label: '回复操作区域',
  create_time: 0,
  text_extra: [],
  label_text: '',
  image_list: null,
  reply_to_reply_id: 'root',
  reply_to_username: '',
  ...overrides
})
const render = (overrides: Partial<Comment> = {}, mode: 'light' | 'dark' = 'light') =>
  renderToStaticMarkup(<DouyinComment data={{ ...data, CommentsData: [comment(overrides)] }} ctx={{ scale: 1, theme: { mode } }} />)
const hints = (html: string) => [...html.matchAll(/评论含AI生成图片/g)].length
const imageCount = (html: string) => [...html.matchAll(/alt="评论图片"/g)].length

// React 19 会在最前方插入 preload link；按 <img> 定位，避免把 preload 误认为图片位置。
const imagePosition = (html: string, url: string) =>
  html.indexOf(`<img class=`, html.indexOf('原样正文')) >= 0 ? html.indexOf(`src="${url}"`, html.indexOf('原样正文')) : -1

describe('抖音评论图片 AI 灰色组提示 SSR', () => {
  it('没有下载视频时不展示空MB或Hz，不猜造规格', () => {
    const html = render()
    expect(html).not.toContain('>MB<')
    expect(html).not.toContain('>Hz<')
  })
  it('取得的尺寸和帧率独立显示，缺一个不带空单位', () => {
    const html = renderToStaticMarkup(
      <DouyinComment
        data={{ ...data, VideoSize: '12.5', VideoFPS: 30, CommentsData: [comment()] }}
        ctx={{ scale: 1, theme: { mode: 'dark' } }}
      />
    )
    expect(html).toContain('12.5MB')
    expect(html).toContain('30Hz')
  })
  it.each(['light', 'dark'] as const)('%s主题：提示精确位于图片下方和操作区上方，一组只显示一次', (mode) => {
    const html = render({ commentimages: [image, secondImage], commentIsAiImage: true, commentImageAiFlags: [false, true] }, mode)
    expect(hints(html)).toBe(1)
    expect(html).toContain('data-ai-comment-notice-icon=""')
    expect(html).toContain('data-work-notice-icon=""')
    const hintRow = html.match(/<div class="mb-4 flex[^>]*>[\s\S]*?评论含AI生成图片<\/span><\/div>/)?.[0] ?? ''
    expect(hintRow).toContain('items-center')
    expect(hintRow).toContain('leading-[1.2]')
    expect(hintRow).not.toContain('mt-[0.225em]')
    expect(html.indexOf('data-ai-comment-notice-icon=""')).toBeLessThan(html.indexOf('评论含AI生成图片'))
    expect(html.indexOf('评论含AI生成图片')).toBeGreaterThan(imagePosition(html, secondImage))
    expect(html.indexOf('评论含AI生成图片')).toBeLessThan(html.indexOf('根操作区域'))
    expect(html).not.toContain('作品含 AI 生成内容')
    expect(imageCount(html)).toBe(2)
  })

  it('comment级true只给图片组提示，不把每张原生图标成AI', () => {
    const html = render({ commentimages: [image, secondImage], commentIsAiImage: true, commentImageAiFlags: [false, false] })
    expect(hints(html)).toBe(1)
    expect(imageCount(html)).toBe(2)
    expect(html).not.toContain('aria-label="AI')
  })

  it('逐图多个true也汇总一条，无需comment级true', () => {
    const html = render({ commentimages: [image, secondImage], commentIsAiImage: false, commentImageAiFlags: [true, true] })
    expect(hints(html)).toBe(1)
  })

  it.each([1, 'true', {}, [], null, undefined, false])('未知或非严格true的原始标记 %j 不显示', (flag) => {
    const html = render({
      commentimages: [image],
      commentIsAiImage: flag,
      commentImageAiFlags: [flag],
      commentImageAiSourceTypes: [1],
      commentImageAiUrls: ['https://example.test/ai-info']
    })
    expect(hints(html)).toBe(0)
    expect(html).not.toContain('ai-info')
  })

  it('单图兼容字段也显示组提示，不需要新多图字段', () => {
    expect(hints(render({ commentimage: image, commentIsAiImage: true }))).toBe(1)
  })

  it('普通无图、贴纸及全部空URL均不显示AI图片提示', () => {
    expect(hints(render({ commentIsAiImage: true }))).toBe(0)
    expect(hints(render({ sticker: image, commentIsAiImage: true, commentImageAiFlags: [true] }))).toBe(0)
    expect(hints(render({ commentimages: [''], commentIsAiImage: true, commentImageAiFlags: [true] }))).toBe(0)
  })

  it('逐图AI或实况数组长度错位时隐藏对应提示，comment级true仍独立有效', () => {
    const overrides = { commentimages: [image, secondImage], commentImageAiFlags: [true], commentImageLivePhotos: [true] }
    const html = render(overrides)
    expect(hints(html)).toBe(0)
    expect(html).not.toContain('aria-label="Live Photo"')
    expect(hints(render({ ...overrides, commentIsAiImage: true }))).toBe(1)
    expect(hints(render({ commentimages: [image], commentImageAiFlags: [false, true] }))).toBe(0)
  })

  it('空URL上的AI标记不污染其他真实图片', () => {
    expect(hints(render({ commentimages: ['', image], commentImageAiFlags: [true, false] }))).toBe(0)
  })

  it('回复只看本条标记，不继承根评论或作品级标记', () => {
    const html = render({
      commentimages: [image],
      commentIsAiImage: true,
      replyComment: [reply({ image_list: [secondImage], imageAiFlags: [false] })]
    })
    expect(hints(html)).toBe(1)
    expect(html.indexOf('评论含AI生成图片')).toBeLessThan(html.indexOf('子评论'))
  })

  it('根评论普通图片不阻止AI回复独立显示', () => {
    const html = render({
      commentimages: [image],
      commentIsAiImage: false,
      commentImageAiFlags: [false],
      replyComment: [reply({ image_list: [secondImage], isAiImage: false, imageAiFlags: [true] })]
    })
    expect(hints(html)).toBe(1)
    expect(html.indexOf('评论含AI生成图片')).toBeGreaterThan(html.indexOf('子评论'))
    expect(html.indexOf('评论含AI生成图片')).toBeLessThan(html.indexOf('回复操作区域'))
  })

  it('回复过滤空URL时AI及实况标记同步过滤，空项标记不泄漏', () => {
    const html = render({
      replyComment: [
        reply({
          image_list: ['', secondImage],
          imageAiFlags: [true, false],
          imageLivePhotos: [true, false]
        })
      ]
    })
    expect(hints(html)).toBe(0)
    expect(imageCount(html)).toBe(1)
    expect(html).not.toContain('aria-label="Live Photo"')
    const aiReplyHtml = render({
      replyComment: [
        reply({
          image_list: ['', secondImage],
          imageAiFlags: [false, true],
          imageLivePhotos: [false, true]
        })
      ]
    })
    expect(hints(aiReplyHtml)).toBe(1)
    expect(aiReplyHtml).toContain('aria-label="Live Photo"')
  })

  it('回复原始数组长度已错位不能因过滤后长度巧合而误用标记', () => {
    const html = render({
      replyComment: [
        reply({
          image_list: ['', secondImage],
          imageAiFlags: [true],
          imageLivePhotos: [true]
        })
      ]
    })
    expect(hints(html)).toBe(0)
    expect(html).not.toContain('aria-label="Live Photo"')
    expect(hints(render({ replyComment: [reply({ image_list: [secondImage], imageAiFlags: [false, true] })] }))).toBe(0)
  })

  it('回复comment级true且有图时仅一条提示，无图不显示', () => {
    expect(
      hints(render({ replyComment: [reply({ image_list: [image, secondImage], isAiImage: true, imageAiFlags: [false, false] })] }))
    ).toBe(1)
    expect(hints(render({ replyComment: [reply({ isAiImage: true })] }))).toBe(0)
    expect(hints(render({ replyComment: [reply({ image_list: [''], isAiImage: true })] }))).toBe(0)
  })

  it('前三图横排右下角剩余角标，完整AI组提示及LivePhoto位置保留', () => {
    const html = render({
      commentimages: Array.from({ length: 11 }, (_, index) => `https://example.test/image-${index}.jpg`),
      commentImageLivePhotos: Array.from({ length: 11 }, (_, index) => index === 1),
      commentImageAiFlags: Array.from({ length: 11 }, (_, index) => index === 10)
    })
    expect(hints(html)).toBe(1)
    expect(imageCount(html)).toBe(3)
    expect(html).toContain('class="grid grid-cols-3 gap-3 my-6 w-full"')
    expect(html).toContain('data-comment-image-overflow="8"')
    expect(html).toContain('>+8</span>')
    expect([...html.matchAll(/aria-label="Live Photo"/g)]).toHaveLength(1)
  })

  it('六层回复树、作者标签和正文不受组提示影响', () => {
    const replies = Array.from({ length: 6 }, (_, index) =>
      reply({
        cid: `reply-${index + 1}`,
        nickname: `层级${index + 1}`,
        label_text: index === 0 ? '作者' : '',
        reply_to_reply_id: index === 0 ? 'root' : `reply-${index}`,
        image_list: index === 5 ? [image, secondImage] : null,
        imageAiFlags: index === 5 ? [false, true] : undefined
      })
    )
    const html = render({ replyComment: replies })
    expect(hints(html)).toBe(1)
    expect(imageCount(html)).toBe(2)
    expect(html).toContain('层级6')
    expect(html).toContain('作者')
    expect([...html.matchAll(/原样正文/g)]).toHaveLength(7)
    expect(html).not.toContain('另外')
  })
})
