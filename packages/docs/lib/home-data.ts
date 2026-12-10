export interface KtrTemplateRoute {
  route: string
  platform: string
  label: string
  accent: string
  secondary: string
}

export interface ShowcaseMediaItem {
  id: string
  templateRoute: string
  templateHeight: number
  label: string
  phrase: string
  platform: string
  colClass: string
  docLink?: { href: string; label: string }
  panels: ShowcaseTemplatePanel[]
}

/** Native 1440px KTR heights measured after each route's original fonts were ready. */
const SHOWCASE_TEMPLATE_HEIGHTS: Record<string, number> = {
  'douyin/video-work': 3995,
  'douyin/comment': 6547,
  'bilibili/videoInfo': 3598,
  'bilibili/dynamic/DYNAMIC_TYPE_DRAW': 4559,
  'douyin/article-work': 4437,
  'douyin/image-work': 4008,
  'bilibili/dynamic/DYNAMIC_TYPE_AV': 4437,
  'douyin/mix': 2762,
  'bilibili/bangumi': 2939,
  'douyin/favorite-list': 1987,
  'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE': 5022,
  'douyin/dynamic': 3175,
  'douyin/user_profile': 4463,
  'bilibili/userlist': 1296,
  'douyin/musicinfo': 3316,
  'bilibili/qrcodeImg': 2502,
  'douyin/userlist': 1284,
  'douyin/live': 3779,
  'douyin/recommend-list': 1364,
  'bilibili/dynamic/DYNAMIC_TYPE_FORWARD': 5369,
  'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD': 2056,
  'bilibili/dynamic/DYNAMIC_TYPE_WORD': 2010,
  'other/live-photo-tip': 1748
}

export interface ShowcaseTemplatePanel {
  templateRoute: string
  label: string
  role: 'primary' | 'secondary' | 'focus' | 'tertiary'
  aspectRatio: number
  depth: number
  webgl: boolean
  focusText?: string
  focusPosition?: number
  focusZoom?: number
  scrubOnHover?: boolean
}

export interface PlatformTickerItem {
  name: string
  en: string
  capabilities: string
  accent: string
}

export interface StatTickerItem {
  value: string
  label: string
}

/** Stable, path-safe static asset name shared by the build script and browser preview. */
export function getHomeTemplatePreviewFilename(route: string, theme: 'light' | 'dark'): string {
  return `${route.replaceAll('/', '--')}.${theme}.html`
}

/** Routes come from packages/core/.ktr/template-registry.ts (41 default-exported KTR templates). */
export const KTR_TEMPLATE_ROUTES: KtrTemplateRoute[] = [
  { route: 'bilibili/bangumi', platform: '哔哩哔哩', label: '番剧详情', accent: '#ff8495', secondary: '#7969d5' },
  { route: 'bilibili/comment', platform: '哔哩哔哩', label: '评论区', accent: '#43b2ec', secondary: '#8298dc' },
  {
    route: 'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE',
    platform: '哔哩哔哩',
    label: '专栏动态',
    accent: '#57b9ed',
    secondary: '#7d9ce7'
  },
  {
    route: 'bilibili/dynamic/DYNAMIC_TYPE_AV',
    platform: '哔哩哔哩',
    label: '投稿动态',
    accent: '#51b7e8',
    secondary: '#7c89eb'
  },
  {
    route: 'bilibili/dynamic/DYNAMIC_TYPE_DRAW',
    platform: '哔哩哔哩',
    label: '图文动态',
    accent: '#58b9ec',
    secondary: '#9d81ec'
  },
  {
    route: 'bilibili/dynamic/DYNAMIC_TYPE_FORWARD',
    platform: '哔哩哔哩',
    label: '转发动态',
    accent: '#50b8e9',
    secondary: '#6c85dc'
  },
  {
    route: 'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD',
    platform: '哔哩哔哩',
    label: '直播动态',
    accent: '#56b6ed',
    secondary: '#aa72d9'
  },
  {
    route: 'bilibili/dynamic/DYNAMIC_TYPE_WORD',
    platform: '哔哩哔哩',
    label: '文字动态',
    accent: '#58b9ec',
    secondary: '#7792db'
  },
  { route: 'bilibili/qrcodeImg', platform: '哔哩哔哩', label: '扫码登录', accent: '#55b8e9', secondary: '#8d79db' },
  { route: 'bilibili/userlist', platform: '哔哩哔哩', label: '用户列表', accent: '#55b8e9', secondary: '#76a4df' },
  { route: 'bilibili/videoInfo', platform: '哔哩哔哩', label: '视频详情', accent: '#53b8ed', secondary: '#8178e7' },
  { route: 'douyin/article-work', platform: '抖音', label: '图文作品', accent: '#fc5b74', secondary: '#6e70e3' },
  { route: 'douyin/comment', platform: '抖音', label: '多层评论', accent: '#fb5572', secondary: '#a56deb' },
  { route: 'douyin/dynamic', platform: '抖音', label: '作品动态', accent: '#fb5d78', secondary: '#866ce8' },
  { route: 'douyin/favorite-list', platform: '抖音', label: '喜欢列表', accent: '#fb5a74', secondary: '#e986a9' },
  { route: 'douyin/image-sticker', platform: '抖音', label: '图集贴纸', accent: '#fb5976', secondary: '#a97beb' },
  { route: 'douyin/image-work', platform: '抖音', label: '图集作品', accent: '#fb5976', secondary: '#f09e91' },
  { route: 'douyin/live', platform: '抖音', label: '直播信息', accent: '#f45a77', secondary: '#b66de5' },
  { route: 'douyin/mix', platform: '抖音', label: '合集详情', accent: '#fb5c76', secondary: '#8f75dc' },
  { route: 'douyin/musicinfo', platform: '抖音', label: '音乐详情', accent: '#f45c78', secondary: '#c97bc4' },
  { route: 'douyin/qrcodeImg', platform: '抖音', label: '扫码登录', accent: '#fb5d75', secondary: '#a56ded' },
  { route: 'douyin/recommend-list', platform: '抖音', label: '推荐列表', accent: '#fa5c74', secondary: '#8a72e9' },
  { route: 'douyin/user_profile', platform: '抖音', label: '用户主页', accent: '#fb5b77', secondary: '#a877e9' },
  { route: 'douyin/userlist', platform: '抖音', label: '用户作品列表', accent: '#fa5d78', secondary: '#d789a8' },
  { route: 'douyin/video-work', platform: '抖音', label: '视频作品', accent: '#fb5975', secondary: '#946be3' },
  { route: 'kuaishou/comment', platform: '快手', label: '评论区', accent: '#ff9d35', secondary: '#f0645c' },
  { route: 'kuaishou/qrcodeImg', platform: '快手', label: '扫码登录', accent: '#ff9b36', secondary: '#f46d5f' },
  { route: 'other/changelog', platform: 'KKK', label: '更新日志', accent: '#f2a983', secondary: '#9f7be4' },
  { route: 'other/handlerError', platform: 'KKK', label: '错误诊断', accent: '#f28a88', secondary: '#8f78de' },
  { route: 'other/help', platform: 'KKK', label: '命令帮助', accent: '#e7a487', secondary: '#8b7ce2' },
  { route: 'other/live-photo-tip', platform: 'KKK', label: '实况图提示', accent: '#eba58f', secondary: '#a37be2' },
  { route: 'other/qrlogin', platform: 'KKK', label: '二维码登录', accent: '#e9a187', secondary: '#8d7be0' },
  { route: 'other/runtime', platform: 'KKK', label: '运行环境', accent: '#e6a78c', secondary: '#8d7de6' },
  { route: 'other/updateHelp', platform: 'KKK', label: '更新指南', accent: '#e8a488', secondary: '#937be2' },
  { route: 'other/verifyQr', platform: 'KKK', label: '扫码验证', accent: '#e8a184', secondary: '#9c79e4' },
  { route: 'other/version_warning', platform: 'KKK', label: '版本提醒', accent: '#e7a487', secondary: '#857de2' },
  { route: 'statistics/global', platform: 'STATISTICS', label: '全局统计', accent: '#49c4c7', secondary: '#9179e8' },
  { route: 'statistics/group', platform: 'STATISTICS', label: '群组统计', accent: '#50c4c1', secondary: '#e5988f' },
  { route: 'xiaohongshu/comment', platform: '小红书', label: '笔记评论', accent: '#f2677c', secondary: '#b66ee2' },
  { route: 'xiaohongshu/noteInfo', platform: '小红书', label: '笔记详情', accent: '#f1657e', secondary: '#e8a277' },
  { route: 'xiaohongshu/qrcodeImg', platform: '小红书', label: '扫码登录', accent: '#f2677d', secondary: '#d18ae0' }
]

function createShowcaseItem({
  route,
  label,
  phrase,
  platform,
  aspectRatio,
  depth,
  colClass,
  docLink
}: {
  route: string
  label: string
  phrase: string
  platform: string
  aspectRatio: number
  depth: number
  colClass: string
  docLink?: ShowcaseMediaItem['docLink']
}): ShowcaseMediaItem {
  return {
    id: route.replaceAll('/', '-').toLowerCase(),
    templateRoute: route,
    templateHeight: SHOWCASE_TEMPLATE_HEIGHTS[route] ?? 0,
    label,
    phrase,
    platform,
    colClass,
    docLink,
    panels: [{ templateRoute: route, label: `${platform} · ${label}`, role: 'primary', aspectRatio, depth, webgl: true }]
  }
}

/** A direct, scroll-only sequence that favours distinctive Douyin/Bilibili templates and staggered desktop columns. */
export const SHOWCASE_ITEMS: ShowcaseMediaItem[] = [
  createShowcaseItem({
    route: 'douyin/video-work',
    label: '视频作品',
    phrase: '每一帧，都有来处',
    platform: '抖音',
    aspectRatio: 0.56,
    depth: -1 / 3,
    colClass: 'md:col-start-1 md:col-span-9'
  }),
  createShowcaseItem({
    route: 'douyin/comment',
    label: '六层评论',
    phrase: '把热闹，完整留下',
    platform: '抖音',
    aspectRatio: 0.68,
    depth: 1 / 3,
    colClass: 'md:col-start-4 md:col-span-9'
  }),
  createShowcaseItem({
    route: 'bilibili/videoInfo',
    label: '视频详情',
    phrase: '信息清晰，主角仍是内容',
    platform: '哔哩哔哩',
    aspectRatio: 0.64,
    depth: -0.4,
    colClass: 'md:col-start-1 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'bilibili/dynamic/DYNAMIC_TYPE_DRAW',
    label: '图文动态',
    phrase: '图文之间，自有节奏',
    platform: '哔哩哔哩',
    aspectRatio: 0.68,
    depth: -0.5,
    colClass: 'md:col-start-4 md:col-span-9',
    docLink: { href: '/docs/features/push-logic', label: '动态订阅说明' }
  }),
  createShowcaseItem({
    route: 'douyin/article-work',
    label: '图文作品',
    phrase: '让灵感，顺着画面展开',
    platform: '抖音',
    aspectRatio: 0.68,
    depth: -1 / 3,
    colClass: 'md:col-start-2 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/image-work',
    label: '图集作品',
    phrase: '一组画面，讲完一个故事',
    platform: '抖音',
    aspectRatio: 0.64,
    depth: -0.35,
    colClass: 'md:col-start-5 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/live',
    label: '直播信息',
    phrase: '此刻，正在发生',
    platform: '抖音',
    aspectRatio: 0.64,
    depth: -0.35,
    colClass: 'md:col-start-2 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'bilibili/dynamic/DYNAMIC_TYPE_AV',
    label: '投稿动态',
    phrase: '更新抵达时，故事继续',
    platform: '哔哩哔哩',
    aspectRatio: 0.68,
    depth: -0.5,
    colClass: 'md:col-start-1 md:col-span-9'
  }),
  createShowcaseItem({
    route: 'bilibili/dynamic/DYNAMIC_TYPE_FORWARD',
    label: '转发动态',
    phrase: '让值得的内容继续流动',
    platform: '哔哩哔哩',
    aspectRatio: 0.68,
    depth: -0.45,
    colClass: 'md:col-start-4 md:col-span-9'
  }),
  createShowcaseItem({
    route: 'douyin/mix',
    label: '合集',
    phrase: '把片刻，收进同一页',
    platform: '抖音',
    aspectRatio: 0.68,
    depth: -0.3,
    colClass: 'md:col-start-4 md:col-span-9',
    docLink: { href: '/docs/guide/quick-start', label: '快速开始' }
  }),
  createShowcaseItem({
    route: 'bilibili/bangumi',
    label: '番剧详情',
    phrase: '下一集，仍值得期待',
    platform: '哔哩哔哩',
    aspectRatio: 0.64,
    depth: -0.4,
    colClass: 'md:col-start-2 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/favorite-list',
    label: '喜欢列表',
    phrase: '喜欢过的，都替你记得',
    platform: '抖音',
    aspectRatio: 0.64,
    depth: -1 / 3,
    colClass: 'md:col-start-5 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/recommend-list',
    label: '推荐列表',
    phrase: '下一条，恰好合心意',
    platform: '抖音',
    aspectRatio: 0.64,
    depth: -0.35,
    colClass: 'md:col-start-2 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE',
    label: '专栏动态',
    phrase: '长文，也能被好好看见',
    platform: '哔哩哔哩',
    aspectRatio: 0.68,
    depth: -0.5,
    colClass: 'md:col-start-1 md:col-span-9'
  }),
  createShowcaseItem({
    route: 'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD',
    label: '直播动态',
    phrase: '开播消息，不错过此刻',
    platform: '哔哩哔哩',
    aspectRatio: 0.68,
    depth: -0.45,
    colClass: 'md:col-start-5 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'bilibili/dynamic/DYNAMIC_TYPE_WORD',
    label: '文字动态',
    phrase: '几行字，也有完整表达',
    platform: '哔哩哔哩',
    aspectRatio: 0.68,
    depth: -0.45,
    colClass: 'md:col-start-3 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/dynamic',
    label: '作品动态',
    phrase: '新作品，准时相见',
    platform: '抖音',
    aspectRatio: 0.68,
    depth: -0.35,
    colClass: 'md:col-start-4 md:col-span-9',
    docLink: { href: '/docs/guide/usage', label: '查看使用示例' }
  }),
  createShowcaseItem({
    route: 'douyin/user_profile',
    label: '用户主页',
    phrase: '沿着主页，遇见更多作品',
    platform: '抖音',
    aspectRatio: 0.64,
    depth: -0.3,
    colClass: 'md:col-start-2 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'bilibili/userlist',
    label: '关注列表',
    phrase: '熟悉的创作者，一页看全',
    platform: '哔哩哔哩',
    aspectRatio: 0.64,
    depth: -0.4,
    colClass: 'md:col-start-5 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/musicinfo',
    label: '音乐作品',
    phrase: '让声音，拥有自己的封面',
    platform: '抖音',
    aspectRatio: 0.68,
    depth: -1 / 3,
    colClass: 'md:col-start-1 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'bilibili/qrcodeImg',
    label: '扫码登录',
    phrase: '扫码即连，轻松续看',
    platform: '哔哩哔哩',
    aspectRatio: 0.64,
    depth: -0.4,
    colClass: 'md:col-start-4 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'douyin/userlist',
    label: '作品列表',
    phrase: '从一件作品，到持续更新',
    platform: '抖音',
    aspectRatio: 0.64,
    depth: -1 / 3,
    colClass: 'md:col-start-2 md:col-span-8'
  }),
  createShowcaseItem({
    route: 'other/live-photo-tip',
    label: '实况照片',
    phrase: '让一刻，保持鲜活',
    platform: 'KKK',
    aspectRatio: 0.72,
    depth: -0.3,
    colClass: 'md:col-start-5 md:col-span-8'
  })
]

export function findTemplateRoute(route: string): KtrTemplateRoute | undefined {
  return KTR_TEMPLATE_ROUTES.find((template) => template.route === route)
}

export const PLATFORM_TICKER: PlatformTickerItem[] = [
  { name: '抖音', en: 'DOUYIN', capabilities: '解析 · 6层热评 · 推送 · 扫码 · 弹幕', accent: '#FE2C55' },
  { name: '哔哩哔哩', en: 'BILIBILI', capabilities: '解析 · 评论 · 推送 · 扫码 · 弹幕', accent: '#00A1D6' },
  { name: '快手', en: 'KUAISHOU', capabilities: '链接/口令解析 · 评论渲染', accent: '#FF6600' },
  { name: '小红书', en: 'XIAOHONGSHU', capabilities: '图文/视频解析 · LivePhoto · 评论', accent: '#FF2442' }
]

export const CAPABILITY_STATS: StatTickerItem[] = [
  { value: '4', label: '主流内容平台' },
  { value: String(KTR_TEMPLATE_ROUTES.length), label: '原始 KTR 模板' },
  { value: '6层', label: '抖音楼中楼还原' },
  { value: '100%', label: '开源免费 · GPL-3.0' }
]

export const CORE_CAPABILITIES_LIST = [
  '链接与口令自动识别',
  `${KTR_TEMPLATE_ROUTES.length} 个原生页面模板`,
  '动态订阅、过滤与去重',
  '弹幕处理与实况图转换',
  '扫码登录、统计与异常诊断'
]
