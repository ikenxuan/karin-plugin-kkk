import { describe, expect, it } from 'vitest'

import { getSiteTheme } from '../lib/site-theme'

describe('文档站路由主题隔离', () => {
  it.each(['/docs', '/docs/', '/docs/quick-start', '/docs/usage/push/configuration'])(
    '文档路径 %s 使用用户保存的主题偏好并保留 d 快捷键',
    (pathname) => {
      expect(getSiteTheme(pathname)).toEqual({ forcedTheme: undefined, hotKey: 'd' })
    }
  )

  it.each(['/', '/about', '/documentation', '/docs-old', '/docs2', '/docsify/guide', '/Docs'])(
    '非文档路径 %s 强制深色并禁用主题快捷键',
    (pathname) => {
      expect(getSiteTheme(pathname)).toEqual({ forcedTheme: 'dark', hotKey: false })
    }
  )

  it('从文档往返首页后解除强制主题，让 Provider 恢复保存的偏好', () => {
    expect(['/docs/usage', '/', '/docs/configuration'].map(getSiteTheme)).toEqual([
      { forcedTheme: undefined, hotKey: 'd' },
      { forcedTheme: 'dark', hotKey: false },
      { forcedTheme: undefined, hotKey: 'd' }
    ])
  })
})
