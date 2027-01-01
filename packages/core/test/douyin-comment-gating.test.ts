import fs from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

const file = new URL('../src/platform/douyin/douyin.ts', import.meta.url)
const source = fs.readFileSync(file, 'utf8')
const start = source.indexOf('const CommentsData =')
const end = source.indexOf('this.is_slides =', start)
// 这里只验证请求开关；目标筛选/异常处理由真实DouYinHandler回归覆盖，不把TS类型送进new Function。
const declaration = source.slice(start, end).split('.then(')[0]
if (start < 0 || end < 0) throw new Error('Cannot locate actual comment request gate')

// 精确执行生产入口的条件表达式；fetch/API与用户配置是边界fixture，非另写一份判定逻辑。
const execute = async (sendContent: string[], isTimeLimitedDaily: boolean) => {
  const call = vi.fn(async () => ({ result: { data: { comments: [] } } }))
  const body = declaration + '\n return CommentsData'
  const run = new Function(
    'Config',
    'isTimeLimitedDaily',
    'fetchDouyinComments',
    'data',
    'preferMobileComments',
    'appFallback',
    'webAppSource',
    'targetCommentId',
    'logger',
    `return (async function () { ${body} }).call(this)`
  )
  const result = await run.call(
    { amagi: { douyin: {} } },
    { douyin: { sendContent, numcomment: 3 } },
    isTimeLimitedDaily,
    call,
    { aweme_id: 'fixture' },
    false,
    false,
    'web-guest',
    undefined,
    { warn: vi.fn() }
  )
  return { call, result }
}

describe('PR393 评论取数开关不拖垮已成功作品', () => {
  it('未配置comment时不请求评论，也不把评论空包当作品失败', async () => {
    const { call, result } = await execute(['info', 'video'], false)
    expect(call).not.toHaveBeenCalled()
    expect(result).toBeUndefined()
  })
  it('配置comment且非日常作品时保留原Web-App评论请求', async () => {
    const { call, result } = await execute(['info', 'comment'], false)
    expect(call).toHaveBeenCalledExactlyOnceWith({}, { aweme_id: 'fixture', number: 3 }, false, false, 'web-guest')
    expect(result).toHaveProperty('result')
  })
  it('日常限时作品不请求评论', async () => {
    const { call } = await execute(['comment'], true)
    expect(call).not.toHaveBeenCalled()
  })
})
