import { describe, expect, it } from 'vitest'

import { getDouyinAuthorDeclaration, getDouyinWorkAiLabel, getDouyinWorkNotice } from '../ktr/template/douyin/components/work-notice'
import { getDouyinAuthorIpLocation } from '../src/platform/douyin/content/authorLocation'

const author = { sec_uid: 'author-sec-uid', uid: '123', nickname: '作品作者', ip_location: '重庆' }

describe('作者属地只来自作品作者或同一作者资料', () => {
  it('作品IP与城市不能替代作者原始属地', () => {
    expect(getDouyinAuthorIpLocation({ author, ip_attribution: '广西', city: '450100', ip_location: '广东' })).toBe('重庆')
  })
  it('可使用匹配作者的既有资料，不新增请求', () => {
    expect(getDouyinAuthorIpLocation({ author, user_info: { user: { ...author, ip_location: '四川' } } })).toBe('四川')
    expect(getDouyinAuthorIpLocation({ author, author_user_info: { user: { ...author, ip_location: '福建' } } })).toBe('福建')
  })
  it('推荐者和点赞者资料不能冒充作品作者', () => {
    const work = { author, user_info: { user: { uid: '456', sec_uid: 'subscriber', ip_location: '美国' } } }
    expect(getDouyinAuthorIpLocation(work)).toBe('重庆')
    expect(getDouyinAuthorIpLocation({ ...work, author: { uid: author.uid, sec_uid: author.sec_uid } })).toBeUndefined()
  })
  it('同昵称、缺身份或任一ID冲突的资料拒绝，保留真实author节点', () => {
    for (const user of [
      { nickname: author.nickname, ip_location: '美国' },
      { uid: author.uid, sec_uid: 'another', ip_location: '美国' },
      { uid: 'different', sec_uid: author.sec_uid, ip_location: '美国' },
      { uid: 'different', sec_uid: 'another', ip_location: '美国' }
    ])
      expect(getDouyinAuthorIpLocation({ author, author_user_info: { user } })).toBe('重庆')
  })
  it('匹配sec_uid或uid单键即可确认，没有共享的另一键不编造冲突', () => {
    expect(getDouyinAuthorIpLocation({ author, user_info: { user: { sec_uid: author.sec_uid, ip_location: '浙江' } } })).toBe('浙江')
    expect(getDouyinAuthorIpLocation({ author, user_info: { user: { uid: author.uid, ip_location: '浙江' } } })).toBe('浙江')
  })
  it.each([
    undefined,
    null,
    {},
    [],
    { ip_location: '广东', city: '441900' },
    { author: { city: '重庆' } },
    { author: { ip_location: '   ' } }
  ])('缺真实作者IP时不显示 %j', (work) => expect(getDouyinAuthorIpLocation(work)).toBeUndefined())
})

describe('通用作品risk原文与作者声明和AI事实独立', () => {
  it('本次个人观点实测节点原文保留，不按351推断AI', () => {
    const work = { risk_infos: { content: '个人观点，仅供参考', type: 351, warn: true }, is_aigc_media: false }
    expect(getDouyinWorkNotice(work)).toBe('个人观点，仅供参考')
    expect(getDouyinAuthorDeclaration(work)).toBeUndefined()
    expect(getDouyinWorkAiLabel(work)).toBeUndefined()
  })
  it('未知类型的合法提示也保留，不硬编码枚举', () => {
    for (const type of [0, 44, 76, 351, 9999]) {
      const work = { risk_infos: { content: '  请勿模仿\n注意安全  ', type, warn: true } }
      expect(getDouyinWorkNotice(work)).toBe('  请勿模仿\n注意安全  ')
      expect(getDouyinWorkAiLabel(work)).toBeUndefined()
    }
  })
  it('作者声明仅进声明行，保留原文空白而不冒充AI', () => {
    const work = { risk_infos: { content: '  作者声明：虚构演绎\n保留原文  ', warn: true, type: 44 }, is_aigc_media: false }
    expect(getDouyinAuthorDeclaration(work)).toBe('  作者声明：虚构演绎\n保留原文  ')
    expect(getDouyinWorkNotice(work)).toBeUndefined()
    expect(getDouyinWorkAiLabel(work)).toBeUndefined()
  })
  it('AI事实仍只认明确boolean或既有精确文案，不从其他提示猜', () => {
    expect(getDouyinWorkNotice({ is_aigc_media: true })).toBeUndefined()
    expect(getDouyinWorkAiLabel({ is_aigc_media: true })).toBe('作品含 AI 生成内容')
    const work = { risk_infos: { content: '作品含 AI 生成内容', warn: true, type: 9999 }, is_aigc_media: false }
    expect(getDouyinWorkNotice(work)).toBe('作品含 AI 生成内容')
    expect(getDouyinWorkAiLabel(work)).toBe('作品含 AI 生成内容')
  })
  it.each([false, undefined, 1, 'true', null])('warn=%j不作为有效平台提示', (warn) => {
    const work = { risk_infos: { content: '个人观点，仅供参考', warn } }
    expect(getDouyinWorkNotice(work)).toBeUndefined()
    expect(getDouyinAuthorDeclaration(work)).toBeUndefined()
  })
  it.each(['', ' \n\t', 42, {}, null])('无效content %j不显示', (content) => {
    expect(getDouyinWorkNotice({ risk_infos: { content, warn: true } })).toBeUndefined()
  })
  it('不从正文、作者、评论或不相关通知节点推断作品提示', () => {
    for (const work of [
      { desc: '个人观点，仅供参考' },
      { author: { risk_infos: { content: '个人观点，仅供参考', warn: true } } },
      { comments: [{ is_ai_image: true }] },
      { item_warn_notification: { content: '个人观点，仅供参考', show: true } }
    ])
      expect(getDouyinWorkNotice(work)).toBeUndefined()
  })
})

describe('长风险提示不再受旧512字符上限过滤', () => {
  it('未知类型的长通用提示保留全部原文', () => {
    const content = `  请注意甄别\n${'长内容'.repeat(250)}  `
    expect(content.length).toBeGreaterThan(512)
    expect(getDouyinWorkNotice({ risk_infos: { content, warn: true, type: 9999 } })).toBe(content)
    expect(getDouyinWorkAiLabel({ risk_infos: { content, warn: true } })).toBeUndefined()
  })
  it('作者长声明仍只传声明，原文空白和末尾均保留', () => {
    const content = `  作者声明：${'演绎内容'.repeat(150)}\n结束  `
    expect(getDouyinAuthorDeclaration({ risk_infos: { content, warn: true, type: 44 } })).toBe(content)
    expect(getDouyinWorkNotice({ risk_infos: { content, warn: true } })).toBeUndefined()
  })
  it('新真实性提示type23不推断AI，原文保留', () => {
    const work = { risk_infos: { content: '内容真实性存疑，请注意甄别', warn: true, type: 23 }, is_aigc_media: false }
    expect(getDouyinWorkNotice(work)).toBe('内容真实性存疑，请注意甄别')
    expect(getDouyinAuthorDeclaration(work)).toBeUndefined()
    expect(getDouyinWorkAiLabel(work)).toBeUndefined()
  })
})
