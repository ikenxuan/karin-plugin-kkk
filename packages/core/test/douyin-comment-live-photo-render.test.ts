import React from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { DouyinComment } from '../ktr/template/douyin/comment/components/Comment'
import type { DouyinCommentData } from '../ktr/template/douyin/comment/components/types'
import type { DouyinSubComment } from '../ktr/template/douyin/components/types'

const text = { version: 1 as const, platform: 'douyin' as const, nodes: [] }

const data: DouyinCommentData = {
  Type: '视频',
  CommentLength: 1,
  Region: '未知',
  suggestWrod: [],
  Resolution: null,
  share_url: 'https://www.douyin.com/video/1',
  Author: '测试作者',
  AuthorAvatar: 'data:image/svg+xml,%3Csvg%20xmlns="http://www.w3.org/2000/svg"/%3E',
  Statistics: { digg_count: 0, comment_count: 1, share_count: 0, collect_count: 0 },
  CreateTime: 0,
  CommentsData: [
    {
      cid: 'comment-1',
      nickname: '一级评论用户',
      userimageurl: '',
      text,
      digg_count: 0,
      ip_label: '广东',
      create_time: 0,
      commentimages: [],
      commentImageLivePhotos: [],
      replyComment: []
    }
  ]
}

type Comment = DouyinCommentData['CommentsData'][number]

const renderComment = async (commentOverrides: Partial<Comment> = {}) => {
  const comment: Comment = { ...data.CommentsData[0], ...commentOverrides }
  const stream = await renderToReadableStream(
    React.createElement(DouyinComment, {
      data: { ...data, CommentsData: [comment] },
      ctx: { scale: 1, theme: { mode: 'dark' } }
    })
  )
  await stream.allReady
  return new Response(stream).text()
}

const createReplyChain = (depth: number, imageCount: number): DouyinSubComment[] =>
  Array.from({ length: depth }, (_, index) => {
    const currentDepth = index + 1
    return {
      cid: `reply-${currentDepth}`,
      nickname: `第${currentDepth}层回复用户`,
      userimageurl: '',
      text,
      digg_count: 0,
      ip_label: '广东',
      create_time: 0,
      text_extra: [],
      label_text: '',
      image_list:
        currentDepth === depth
          ? Array.from({ length: imageCount }, (_, imageIndex) => `https://example.test/reply-${currentDepth}-${imageIndex + 1}.jpg`)
          : null,
      imageLivePhotos: currentDepth === depth ? Array.from({ length: imageCount }, (_, imageIndex) => imageIndex === 0) : undefined,
      reply_to_reply_id: index === 0 ? '0' : `reply-${currentDepth - 1}`,
      reply_to_username: ''
    }
  })

const imageCount = (html: string) => [...html.matchAll(/alt="评论图片"/g)].length

describe('抖音评论图片布局', () => {
  it('单张主评论图片保持原有展示宽度，不进入宫格', async () => {
    const html = await renderComment({ commentimages: ['https://example.test/root-single.jpg'] })

    expect(html).toContain('https://example.test/root-single.jpg')
    expect(html).toContain('my-6 shadow-sm rounded-2xl max-w-200')
    expect(html).not.toContain('class="grid grid-cols-3 gap-3 my-6 w-full"')
  })

  it.each([1, 6])('第 %i 层子评论单张图片保持原有展示宽度，不进入宫格', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 1) })

    expect(imageCount(html)).toBe(1)
    expect(html).toContain('my-4 shadow-sm rounded-xl max-w-150')
    expect(html).not.toContain('class="grid grid-cols-3 gap-3 my-6 w-full"')
    expect(html).not.toContain('class="grid grid-cols-2 gap-3 my-6 w-full"')
  })
  it.each([2, 3])('主评论有 %i 张图片时使用占满可用宽度的三列布局', async (count) => {
    const html = await renderComment({
      commentimages: Array.from({ length: count }, (_, index) => `https://example.test/root-${index + 1}.jpg`)
    })

    expect(html).toContain(`class="grid grid-cols-${count} gap-3 my-6 w-full"`)
    expect(imageCount(html)).toBe(count)
  })

  it('主评论刚好 9 张图片时不显示数量遮罩', async () => {
    const html = await renderComment({
      commentimages: Array.from({ length: 9 }, (_, index) => `https://example.test/root-${index + 1}.jpg`)
    })

    expect(imageCount(html)).toBe(9)
    expect(html).not.toContain('>+1</span>')
  })

  it('主评论超过 9 张图片时只展示 9 张，并在第 9 张上显示超出数量', async () => {
    const html = await renderComment({
      commentimages: Array.from({ length: 11 }, (_, index) => `https://example.test/root-${index + 1}.jpg`)
    })

    expect(html).toContain('class="grid grid-cols-3 gap-3 my-6 w-full"')
    expect(imageCount(html)).toBe(9)
    expect(html).toContain('bg-black/50')
    expect(html).toContain('>+2</span>')
    expect(html).not.toContain('https://example.test/root-10.jpg')
  })

  it.each([1, 2])('第 %i 层子评论恰好两张图片时使用占满可用宽度的两列布局', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 2) })

    expect(html).toContain('class="grid grid-cols-2 gap-3 my-6 w-full"')
    expect(imageCount(html)).toBe(2)
  })
  it.each([1, 2])('第 %i 层子评论多图使用三列布局', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 3) })

    expect(html).toContain('class="grid grid-cols-3 gap-3 my-6 w-full"')
    expect(imageCount(html)).toBe(3)
  })

  it.each([3, 4])('第 %i 层子评论多图使用两列布局', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 3) })

    expect(html).toContain('class="grid grid-cols-2 gap-3 my-6 w-full"')
    expect(imageCount(html)).toBe(3)
  })

  it.each([3, 4])('第 %i 层子评论刚好 4 张图片时不显示数量遮罩', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 4) })

    expect(html).toContain('class="grid grid-cols-2 gap-3 my-6 w-full"')
    expect(imageCount(html)).toBe(4)
    expect(html).not.toContain('>+1</span>')
  })

  it.each([3, 4])('第 %i 层子评论超过 4 张时显示剩余数量', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 6) })

    expect(html).toContain('class="grid grid-cols-2 gap-3 my-6 w-full"')
    expect(imageCount(html)).toBe(4)
    expect(html).toContain('bg-black/50')
    expect(html).toContain('>+2</span>')
  })

  it.each([5, 6])('第 %i 层子评论按单列显示全部图片，不使用宫格和数量遮罩', async (depth) => {
    const html = await renderComment({ replyComment: createReplyChain(depth, 3) })

    expect(imageCount(html)).toBe(3)
    expect(html).not.toContain('class="grid grid-cols-3 gap-3 my-6 w-full"')
    expect(html).not.toContain('class="grid grid-cols-2 gap-3 my-6 w-full"')
    expect(html).not.toContain('bg-black/50')
  })
})

describe('抖音评论 Live Photo 标记渲染', () => {
  it.each(['light', 'dark'] as const)('%s 主题：实况图标保持白色并按图片尺寸自适应', async (mode) => {
    const stream = await renderToReadableStream(
      React.createElement(DouyinComment, {
        data: {
          ...data,
          CommentsData: [
            {
              ...data.CommentsData[0],
              commentimages: ['https://example.test/live.jpg', 'https://example.test/plain.jpg'],
              commentImageLivePhotos: [true, false],
              replyComment: createReplyChain(1, 1)
            }
          ]
        },
        ctx: { scale: 1, theme: { mode } }
      })
    )
    await stream.allReady
    const html = await new Response(stream).text()

    const imagesWithIcons = [
      ...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>(<svg\b[^>]*\baria-label="Live Photo"[^>]*>[\s\S]*?<\/svg>)/g)
    ]
    expect(imagesWithIcons.map(([, src]) => src)).toEqual(['https://example.test/live.jpg', 'https://example.test/reply-1-1.jpg'])

    const livePhotoIcons = [...html.matchAll(/<svg\b[^>]*\baria-label="Live Photo"[^>]*>/g)].map(([icon]) => icon)
    expect(livePhotoIcons).toHaveLength(2)
    for (const icon of livePhotoIcons) {
      expect(icon).toContain('width="80"')
      expect(icon).toContain('class="absolute z-10 text-white w-[clamp(24px,20%,80px)] h-auto left-[4%] top-[4%]"')
      expect(icon).toContain('viewBox="0 0 100 100"')
    }
    for (const [, , icon] of imagesWithIcons) {
      expect(icon).toContain('stroke-dasharray="2 9"')
    }
    expect(html).not.toMatch(/bg-black\/70|border-white\/90|backdrop-blur-sm|>LIVE</)
  })
})
