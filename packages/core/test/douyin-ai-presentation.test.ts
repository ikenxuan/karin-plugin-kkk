import { describe, expect, it } from 'vitest'

import { getDouyinWorkAiLabel, hasAiCommentImages } from '../ktr/template/douyin/components/ai'
import { getDouyinAuthorDeclaration } from '../ktr/template/douyin/components/work-notice'

describe('AI 提示只认所属节点的明确证据', () => {
  it('根评论标记表示图片组，不推断所有图片都为AI', () => {
    expect(hasAiCommentImages(['a', 'b'], true, [false, false])).toBe(true)
    expect(hasAiCommentImages([], true, [])).toBe(false)
    expect(hasAiCommentImages([''], true, [true])).toBe(false)
    expect(hasAiCommentImages(null, true)).toBe(false)
  })
  it('逐图标记有明确true且长度对齐才显示，空URL不误标', () => {
    expect(hasAiCommentImages(['a', 'b'], false, [false, true])).toBe(true)
    expect(hasAiCommentImages(['a', 'b'], false, [true])).toBe(false)
    expect(hasAiCommentImages(['', 'b'], false, [true, false])).toBe(false)
    for (const flag of [false, null, undefined, 1, 'true', {}, []]) expect(hasAiCommentImages(['a'], flag, [flag])).toBe(false)
  })
  it('实际risk提示即使is_aigc_media=false也分别保留作者声明和平台原文', () => {
    const declaration = { is_aigc_media: false, risk_infos: { content: '作者声明：内容由 AI 生成', warn: true, type: 44 } }
    expect(getDouyinAuthorDeclaration(declaration)).toBe('作者声明：内容由 AI 生成')
    expect(getDouyinWorkAiLabel(declaration)).toBeUndefined()
    expect(getDouyinAuthorDeclaration({ risk_infos: { content: '作者声明：虚构演绎', warn: true, type: 44 } })).toBe('作者声明：虚构演绎')
    expect(getDouyinWorkAiLabel({ is_aigc_media: false, risk_infos: { content: '作品含 AI 生成内容', warn: true, type: 76 } })).toBe(
      '作品含 AI 生成内容'
    )
    for (const type of [44, 76, 1, 999])
      expect(getDouyinWorkAiLabel({ risk_infos: { type, warn: true, content: '其他提示' } })).toBeUndefined()
    for (const warn of [false, undefined, 1, 'true'])
      expect(getDouyinWorkAiLabel({ risk_infos: { content: '作者声明：内容由 AI 生成', warn } })).toBeUndefined()
    expect(getDouyinWorkAiLabel({ is_aigc_media: true, risk_infos: { content: '作者声明：内容由 AI 生成', warn: true } })).toBe(
      '作品含 AI 生成内容'
    )
    expect(getDouyinAuthorDeclaration({ risk_infos: { content: '作品含 AI 生成内容', warn: true, type: 44 } })).toBeUndefined()
    expect(getDouyinWorkAiLabel({ item_aigc_follow_shot: 1 })).toBeUndefined()
  })

  it('作品AIGC与评论图片AI标记不交叉，不用未知平台标签猜枚举', () => {
    expect(getDouyinWorkAiLabel({ is_aigc_media: true })).toBe('作品含 AI 生成内容')
    for (const value of [false, undefined, null, 'true', 1]) expect(getDouyinWorkAiLabel({ is_aigc_media: value })).toBeUndefined()
    for (const item of [
      { is_ai_image: true },
      { author: { is_aigc_media: true } },
      { comments: [{ is_aigc_media: true }] },
      { desc: '作品含 AI 生成内容' },
      { hybrid_label: [{ text: '内容由AI生成', type: 7 }] }
    ])
      expect(getDouyinWorkAiLabel(item)).toBeUndefined()
    expect(hasAiCommentImages(['a'], undefined, [undefined])).toBe(false)
  })
})
