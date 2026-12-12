import karin, { config } from 'node-karin'

import { Render } from '@/module'
import { Config } from '@/module/utils/config/Config'
import { wrapWithErrorHandler } from '@/module/utils/ErrorHandler'
import { collectRuntimeReport, getLocalChangelog } from '@/module/utils/runtime/runtime-report'

import { buildHelpList, buildHelpMenu, type HelpRole } from './help-menu'

// 包装帮助命令
const handleHelp = wrapWithErrorHandler(
  async (e) => {
    const masters = config.master().filter((id) => id !== 'console')
    const isMaster = !!e.sender && masters.includes(e.sender.userId)
    const role: HelpRole = isMaster ? 'master' : 'member'
    const menu = buildHelpMenu(role, {
      platforms: {
        douyin: Boolean(Config.douyin?.switch),
        bilibili: Boolean(Config.bilibili?.switch),
        kuaishou: Boolean(Config.kuaishou?.switch),
        xiaohongshu: Boolean(Config.xiaohongshu?.switch)
      },
      pushPermissions: {
        douyin: Config.douyin.push.permission,
        bilibili: Config.bilibili.push.permission
      }
    })
    const list = buildHelpList(menu)

    const img = await Render(e, 'other/help', {
      title: 'KKK插件帮助页面',
      menu,
      list,
      role
    })
    await e.reply(img)
    return true
  },
  {
    businessName: 'KKK帮助'
  }
)

// 包装版本命令
const handleVersion = wrapWithErrorHandler(
  async (e) => {
    const img = await Render(e, 'other/runtime', collectRuntimeReport(e))
    await e.reply(img)
    return true
  },
  {
    businessName: 'KKK版本'
  }
)

// 包装更新日志命令
const handleChangelog = wrapWithErrorHandler(
  async (e) => {
    const forwardLogs = getLocalChangelog(10)
    if (!forwardLogs) {
      throw new Error('当前构建未携带可用的 CHANGELOG.md')
    }

    const img = await Render(e, 'other/changelog', {
      markdown: forwardLogs,
      Tip: false,
      localVersion: '',
      remoteVersion: ''
    })
    await e.reply(img)
    return true
  },
  {
    businessName: 'KKK更新日志'
  }
)

export const help = karin.command(/^#?kkk帮助$/, handleHelp, { name: 'kkk-帮助' })

export const version = karin.command(/^#?kkk版本$/, handleVersion, { name: 'kkk-版本' })

export const changelog = karin.command(/^#?kkk更新日志$/, handleChangelog, { name: 'kkk-更新日志' })
