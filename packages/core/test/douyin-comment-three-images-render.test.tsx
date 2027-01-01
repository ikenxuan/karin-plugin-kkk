import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
vi.mock('../ktr/template/components/DefaultLayout', () => ({
  DefaultLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))
vi.mock('../ktr/template/components/QRCodeWithAvatar', () => ({ QRCodeWithAvatar: () => <span data-fixture="offline-qr" /> }))
import { DouyinComment } from '../ktr/template/douyin/comment/components/Comment'
import type { DouyinCommentData } from '../ktr/template/douyin/comment/components/types'
import type { DouyinSubComment } from '../ktr/template/douyin/components/types'
const rich = { version: 1 as const, platform: 'douyin' as const, nodes: [{ type: 'text' as const, text: '真实评论布局测试' }] }
const urls = (n: number) => Array.from({ length: n }, (_, i) => `https://fixture.invalid/image-${i}.jpg`)
const root = (images: string[] = []): DouyinCommentData['CommentsData'][number] => ({
  cid: 'root',
  nickname: '主评论',
  text: rich,
  userimageurl: '',
  digg_count: 1,
  create_time: 0,
  ip_label: '河北',
  commentimages: images
})
const reply = (images: string[], cid = 'reply', parent = 'root'): DouyinSubComment => ({
  cid,
  nickname: cid,
  text: rich,
  userimageurl: '',
  digg_count: 1,
  create_time: 0,
  ip_label: '河北',
  text_extra: [],
  label_text: '',
  reply_to_reply_id: parent,
  reply_to_username: '',
  image_list: images
})
const data = (comments: DouyinCommentData['CommentsData']): DouyinCommentData => ({
  Type: '视频',
  CommentLength: comments.length,
  Region: '',
  suggestWrod: [],
  Resolution: null,
  share_url: 'https://fixture.invalid/work',
  Author: '作品作者',
  AuthorAvatar: '',
  Statistics: { digg_count: 1, comment_count: 1, share_count: 0, collect_count: 0 },
  CreateTime: 0,
  CommentsData: comments,
  maxDepth: 6
})
const render = (value: DouyinCommentData, mode: 'light' | 'dark' = 'dark') =>
  renderToStaticMarkup(<DouyinComment data={value} ctx={{ scale: 1, theme: { mode } }} />)
const imagesIn = (html: string) => [...html.matchAll(/<img\b[^>]*alt="评论图片"[^>]*>/g)].map((m) => m[0].match(/src="([^"]+)"/)?.[1])
const badges = (html: string) => [...html.matchAll(/data-comment-image-overflow="(\d+)"/g)].map((m) => Number(m[1]))
describe('App评论多图仅前三张横排', () => {
  it.each([1, 2, 3, 4, 9, 11])('主评论%d图保留原数据，只展示前三张', (n) => {
    const value = data([root(urls(n))]),
      before = structuredClone(value),
      html = render(value)
    expect(imagesIn(html)).toEqual(urls(n).slice(0, 3))
    expect(badges(html)).toEqual(n > 3 ? [n - 3] : [])
    expect(value).toEqual(before)
    if (n > 3) {
      expect(html).toContain('data-comment-overflow-icon=""')
      const third = html.indexOf('src="https://fixture.invalid/image-2.jpg"', html.indexOf('真实评论布局测试'))
      expect(html.indexOf('data-comment-image-overflow=')).toBeGreaterThan(third)
      expect(html).toContain('bottom-2 right-2')
      expect(html).not.toContain('absolute inset-0 z-20')
    }
  })
  it.each(['light', 'dark'] as const)('%s主题九图第三张右下角+6，一行三图', (mode) => {
    const html = render(data([root(urls(9))]), mode)
    expect(imagesIn(html)).toHaveLength(3)
    expect(badges(html)).toEqual([6])
    expect(html).toContain('grid-cols-3')
    expect(html).toContain('>+6</span>')
  })
  it('回复同样三图+剩余，不继承主评论图片', () => {
    const html = render(data([{ ...root(), replyComment: [reply(urls(9))] }]))
    expect(imagesIn(html)).toEqual(urls(9).slice(0, 3))
    expect(badges(html)).toEqual([6])
  })
  it('六层回复仍只前三张横排，不退为逐张纵排', () => {
    const children = Array.from({ length: 6 }, (_, i) => reply(i === 5 ? urls(9) : [], `reply-${i}`, i ? `reply-${i - 1}` : 'root'))
    const html = render(data([{ ...root(), replyComment: children }]))
    expect(imagesIn(html)).toEqual(urls(9).slice(0, 3))
    expect(badges(html)).toEqual([6])
  })
  it('隐藏第九图的AI仍提示整组，实况标记不串位', () => {
    const html = render(
      data([
        {
          ...root(urls(9)),
          commentImageAiFlags: [false, false, false, false, false, false, false, false, true],
          commentImageLivePhotos: [false, true, false, false, false, false, false, false, false]
        }
      ])
    )
    expect(imagesIn(html)).toHaveLength(3)
    expect([...html.matchAll(/评论含AI生成图片/g)]).toHaveLength(1)
    expect([...html.matchAll(/aria-label="Live Photo"/g)]).toHaveLength(1)
    expect(badges(html)).toEqual([6])
  })
  it('空图不计入剩余数量，原数组与逐图标记保持不变', () => {
    const value = data([{ ...root(['', ...urls(4)]), commentImageAiFlags: [true, false, false, false, false] }]),
      before = structuredClone(value)
    const html = render(value)
    expect(imagesIn(html)).toEqual(urls(4).slice(0, 3))
    expect(badges(html)).toEqual([1])
    expect(html).not.toContain('评论含AI生成图片')
    expect(value).toEqual(before)
  })
})
