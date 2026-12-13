export type HelpRole = 'master' | 'member'

export interface HelpMenuSettings {
  platforms: {
    douyin: boolean
    bilibili: boolean
    kuaishou: boolean
    xiaohongshu: boolean
  }
  pushPermissions: {
    douyin: string
    bilibili: string
  }
}

export interface HelpMenuItem {
  title: string
  description: string
  icon?: string | { name: string; color?: string }
}

export interface HelpMenuGroup {
  title: string
  items: HelpMenuItem[]
  subGroups?: { title: string; items: HelpMenuItem[] }[]
}

interface MenuItemDefinition extends HelpMenuItem {
  roles?: HelpRole[]
  visible?: (role: HelpRole, settings: HelpMenuSettings) => boolean
}

interface MenuGroupDefinition {
  title: string
  items: MenuItemDefinition[]
  subGroups?: { title: string; items: MenuItemDefinition[] }[]
}

const HELP_MENU_CONFIG: MenuGroupDefinition[] = [
  {
    title: '常用功能',
    items: [
      {
        title: '自动识别分享链接进行解析',
        description: '支持可用平台',
        icon: 'ph:link-fill',
        roles: ['member', 'master']
      },
      {
        title: '「#解析」「#kkk解析」「#弹幕解析」',
        description: '在解析功能关闭的情况下，可对引用消息进行解析；弹幕解析仅使用于「抖音」「哔哩哔哩」',
        icon: 'ph:magic-wand-fill',
        roles: ['member', 'master']
      },
      {
        title: '#kkk解析统计',
        description: '查看当前群组的解析统计数据，包括各平台解析次数、使用用户数等',
        icon: 'ph:chart-bar-fill',
        roles: ['member', 'master']
      },
      {
        title: '#kkk全局解析统计',
        description: '查看全局解析统计数据，包括所有群组的解析情况、趋势分析和群组排行',
        icon: 'ph:chart-line-up-fill',
        roles: ['master']
      }
    ]
  },
  {
    title: '推送相关',
    items: [
      {
        title: '#抖音/B站推送列表',
        description: '查看当前群的订阅推送列表',
        icon: 'ph:list-checks-fill',
        roles: ['master']
      },
      {
        title: '当前群：#抖音强制推送 | 全局：#抖音全部强制推送',
        description: 'B站同样适用（将「抖音」替换为「B站」）；已推送过的不会再推送',
        icon: 'ph:paper-plane-right-fill',
        roles: ['master']
      },
      {
        title: '#kkk推送全局忽略 + 链接',
        description: '对抖音作品或B站动态进行全局忽略，所有群组的推送标记为已处理',
        icon: 'ph:arrows-clockwise-fill',
        roles: ['master']
      }
    ],
    subGroups: [
      {
        title: '在群聊中再发送一次即可取消订阅',
        items: [
          {
            title: '#设置/订阅抖音推送 + 抖音号',
            description: '在群聊中发送以对该群订阅该抖音博主的作品更新',
            icon: 'ph:bell-fill',
            roles: ['member', 'master'],
            visible: (role, { pushPermissions }) => role === 'master' || pushPermissions.douyin === 'all'
          },
          {
            title: '#设置/订阅B站推送 + UID',
            description: '在群聊中发送以对该群订阅该B站UP主的稿件/动态更新',
            icon: 'ph:bell-fill',
            roles: ['member', 'master'],
            visible: (role, { pushPermissions }) => role === 'master' || pushPermissions.bilibili === 'all'
          }
        ]
      }
    ]
  },
  {
    title: '设置相关',
    items: [
      {
        title: '#抖音登录',
        description: '使用抖音APP扫码登录获取 Cookies',
        icon: 'logos:tiktok-icon',
        roles: ['master']
      },
      {
        title: '#B站登录',
        description: '使用哔哩哔哩APP扫码登录获取 Cookies',
        icon: { name: 'streamline-ultimate:bilibili-logo-bold', color: '#7fe1fa' },
        roles: ['master']
      }
    ]
  },
  {
    title: '其他',
    items: [
      {
        title: '#kkk版本',
        description: '查看插件、Karin、Node.js、适配器与系统资源等运行环境诊断信息',
        icon: 'ph:monitor-fill',
        roles: ['member', 'master']
      },
      {
        title: '#kkk更新帮助',
        description: '查看各渠道版本与更新用法：beta 为开发测试版，rc 为临近正式版的候选版本',
        icon: 'ph:rocket-launch-fill',
        roles: ['master']
      },
      {
        title: '「#kkk更新日志」\n「#kkk更新」',
        description: '查看更新日志或执行插件更新',
        icon: 'ph:arrows-clockwise-fill',
        roles: ['master']
      }
    ]
  }
]

function describeAvailablePlatforms(settings: HelpMenuSettings) {
  const platforms = [
    settings.platforms.douyin && '抖音',
    settings.platforms.bilibili && '哔哩哔哩',
    settings.platforms.kuaishou && '快手',
    settings.platforms.xiaohongshu && '小红书'
  ].filter(Boolean)

  return platforms.length > 0 ? `支持「${platforms.join('」「')}」` : '暂无可用平台'
}

function isVisible(item: MenuItemDefinition, role: HelpRole, settings: HelpMenuSettings) {
  return (!item.roles || item.roles.includes(role)) && (item.visible?.(role, settings) ?? true)
}

export function buildHelpMenu(role: HelpRole, settings: HelpMenuSettings): HelpMenuGroup[] {
  const filterItems = (items: MenuItemDefinition[]) =>
    items
      .filter((item) => isVisible(item, role, settings))
      .map(({ title, description, icon }) => ({
        title,
        description: title === '自动识别分享链接进行解析' ? describeAvailablePlatforms(settings) : description,
        icon
      }))

  return HELP_MENU_CONFIG.map((group) => {
    const items = filterItems(group.items)
    const subGroups = group.subGroups
      ?.map(({ title, items: definitions }) => ({ title, items: filterItems(definitions) }))
      .filter(({ items: groupItems }) => groupItems.length > 0)

    return { title: group.title, items, ...(subGroups ? { subGroups } : {}) }
  }).filter((group) => group.items.length > 0 || (group.subGroups?.length ?? 0) > 0)
}

export function buildHelpList(menu: HelpMenuGroup[]) {
  return menu.flatMap((group) => [
    ...group.items.map(({ title, description }) => ({ title, description })),
    ...(group.subGroups?.flatMap(({ items }) => items.map(({ title, description }) => ({ title, description }))) ?? [])
  ])
}
