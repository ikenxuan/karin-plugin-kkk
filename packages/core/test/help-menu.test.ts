import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { buildHelpMenu, type HelpMenuSettings } from '../src/apps/help-menu'

const settings: HelpMenuSettings = {
  platforms: { douyin: true, bilibili: true, kuaishou: true, xiaohongshu: true },
  pushPermissions: { douyin: 'all', bilibili: 'all' }
}

const pushSource = readFileSync(new URL('../src/apps/push.ts', import.meta.url), 'utf8')
const forcePushRegexLiteral = /export const forcePush = karin\.command\((\/[^/]+\/[a-z]*)/.exec(pushSource)?.[1]

if (!forcePushRegexLiteral) {
  throw new Error('无法从 push.ts 读取强制推送命令正则')
}

const [, forcePushPatternSource, forcePushFlags] = /^\/(.*)\/([a-z]*)$/.exec(forcePushRegexLiteral)!
const forcePushPattern = new RegExp(forcePushPatternSource, forcePushFlags)

describe('帮助菜单强制推送命令示例', () => {
  it('展示的全局和当前群命令都能匹配已注册的强制推送正则', () => {
    const forcePushItem = buildHelpMenu('master', settings)
      .flatMap(({ items }) => items)
      .find(({ title }) => title.includes('强制推送'))

    expect(forcePushItem).toBeDefined()

    const title = forcePushItem!.title
    const commands = title.match(/#[^\s]+/g) ?? []
    const matchingCommands = commands.filter((command) => forcePushPattern.test(command))

    expect(matchingCommands).toEqual(['#抖音强制推送', '#抖音全部强制推送'])
    expect(commands).toEqual(matchingCommands)
    expect(title).toContain('当前群')
    expect(title).toContain('全局')
    expect(['#B站强制推送', '#B站全部强制推送'].every((command) => forcePushPattern.test(command))).toBe(true)
  })

  it('换行时保留更新命令的完整写法', () => {
    const updateItem = buildHelpMenu('master', settings)
      .flatMap(({ items }) => items)
      .find(({ title }) => title.includes('#kkk更新日志'))

    expect(updateItem?.title).toBe('「#kkk更新日志」\n「#kkk更新」')
  })
})
