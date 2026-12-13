import { describe, expect, it } from 'vitest'

import { getDisabledTooltip } from '../../web/src/config/disabledRules'
import type { ConfigType } from '../../web/src/types/config'
import defaultConfig from '../config/default_config/config.json'

const createConfig = (): ConfigType => structuredClone(defaultConfig) as unknown as ConfigType

describe('抖音 App 实验室开关依赖', () => {
  it.each(['commandParse', 'dailyWork', 'appComments', 'imageStickerOverlay'] as const)(
    '签名地址为空时仍可使用 %s 的免签能力',
    (feature) => {
      const config = createConfig()
      config.douyin.switch = true
      config.douyin.sendContent = ['comment']
      config.laboratory.douyinApp.dailyWork = true
      expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', feature])).toBe('')
    }
  )

  it('未启用抖音解析时禁用所有 App 实验室功能', () => {
    const config = createConfig()
    config.laboratory.douyinApp.signUrl = 'http://127.0.0.1:8787'
    config.douyin.switch = false

    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'commandParse'])).toContain('解析开关')
    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'dailyWork'])).toContain('解析开关')
    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'appComments'])).toContain('解析开关')
    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'imageStickerOverlay'])).toContain('解析开关')
  })

  it('未开启日常作品解析时禁用渲染图片贴字，开启后解除禁用', () => {
    const config = createConfig()
    config.laboratory.douyinApp.signUrl = 'http://127.0.0.1:8787'
    config.douyin.switch = true
    config.laboratory.douyinApp.dailyWork = false

    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'imageStickerOverlay'])).toContain('日常作品解析')

    config.laboratory.douyinApp.dailyWork = true
    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'imageStickerOverlay'])).toBe('')
  })

  it('未勾选「评论图」时禁用 App 评论区，恢复选项后解除禁用', () => {
    const config = createConfig()
    config.laboratory.douyinApp.signUrl = 'http://127.0.0.1:8787'
    config.douyin.sendContent = ['info', 'video']

    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'appComments'])).toContain('评论图')

    config.douyin.sendContent = ['info', 'comment', 'video']
    expect(getDisabledTooltip(config, ['laboratory', 'douyinApp', 'appComments'])).toBe('')
  })
})
