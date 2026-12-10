/**
 * 安全的首页模板展示数据。
 *
 * 所有内容均为人工编写的合成样例，媒体地址使用不会解析的 sentinel 域名，
 * 分享二维码使用保留的 example.invalid 域名。这里不读取模板 mock、截图采集或账号数据。
 */
const SHARE_URL = 'https://example.invalid/preview'

const media = (width: number, height: number, slug: string): string => `https://skeleton.invalid/${width}/${height}/${slug}`

const avatar = (slug: string): string => media(128, 128, slug)
const landscape = (slug: string): string => media(1600, 1000, slug)
const square = (slug: string): string => media(1024, 1024, slug)
const portrait = (slug: string): string => media(1000, 1600, slug)

type RichNode = Record<string, unknown>

const document = (platform: string, ...nodes: RichNode[]) => ({ version: 1 as const, platform, nodes })
const paragraph = (...nodes: RichNode[]): RichNode => ({ type: 'paragraph', nodes })
const text = (value: string): RichNode => ({ type: 'text', text: value })
const topic = (value: string): RichNode => ({ type: 'topic', text: value })
const mention = (value: string, userId = 'preview-user'): RichNode => ({ type: 'mention', text: value, userId })
const lineBreak: RichNode = { type: 'lineBreak' }

const douyinUser = {
  avater_url: avatar('douyin-creator-avatar'),
  username: '晚风造物局',
  抖音号: 'demo_studio',
  获赞: '12.8万',
  关注: '128',
  粉丝: '3.6万'
}

const douyinStats = {
  dianzan: '8,420',
  pinglun: '318',
  shouchang: '1,206',
  share: '642'
}

const douyinCommentReply = (index: number, parentId: string, replyTo: string) => ({
  cid: `preview-reply-${index}`,
  reply_to_reply_id: parentId,
  reply_to_username: replyTo,
  create_time: 1_765_000_000 + index * 97,
  nickname: ['纸飞机', '山茶同学', '小岛来信', '晴天收集者', '橙子汽水', '星河漫游者'][index - 1],
  userimageurl: avatar(`douyin-replier-${index}`),
  text: document('douyin', paragraph(text(`第 ${index} 层回复：这个细节很有意思。`), lineBreak, mention('@晚风造物局'))),
  digg_count: 23 + index * 7,
  ip_label: ['浙江', '江苏', '上海', '广东', '四川', '北京'][index - 1],
  text_extra: [],
  label_text: index === 1 ? '作者' : '',
  image_list: index === 2 ? [portrait('douyin-reply-photo-portrait')] : null,
  ...(index === 2 ? { imageLivePhotos: [true] } : {})
})

const bilibiliUserMetadata = {
  name: '星球漫步者',
  vipStatus: 1,
  nicknameColor: '#FB7299'
}

const bilibiliDynamicBase = {
  avatar_url: avatar('bilibili-creator-avatar'),
  usernameMeta: bilibiliUserMetadata,
  create_time: '2026-12-03 18:24',
  dianzan: '2,418',
  pinglun: '126',
  share: '83',
  render_time: '2026-12-04 10:30',
  user_shortid: '4839217',
  total_favorited: '24.3万',
  following_count: '326',
  fans: '6.8万',
  dynamicTYPE: 'DYNAMIC_TYPE_WORD',
  dynamic_id: 'preview-dynamic-20261204',
  share_url: SHARE_URL
}

const bilibiliAdditional = {
  type: 'ADDITIONAL_TYPE_UGC' as const,
  ugc: {
    cover: landscape('bilibili-related-video-cover'),
    title: '窗边的小型植物园｜三分钟布置记录',
    duration: '04:28',
    play: '8.2万',
    danmaku: '1,086'
  }
}

const metricDistribution = {
  metric: 'duration' as const,
  buckets: [
    { label: '0–1 秒', upper: '≤1s', count: 42 },
    { label: '1–3 秒', upper: '≤3s', count: 108 },
    { label: '3–5 秒', upper: '≤5s', count: 157 },
    { label: '5–10 秒', upper: '≤10s', count: 96 },
    { label: '10 秒以上', upper: '>10s', count: 37 }
  ]
}

const days = Array.from({ length: 30 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 10, 5 + index))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
})

const dailyTrend = days.map((date, index) => ({
  date,
  count: [18, 24, 21, 32, 28, 39, 34, 30, 44, 49, 41, 54, 46, 61, 58, 53, 67, 72, 64, 79, 70, 84, 76, 91, 88, 83, 97, 103, 96, 112][index]
}))

const platformData = [
  { platform: 'douyin' as const, count: 12480, groups: 42, users: 206 },
  { platform: 'bilibili' as const, count: 8630, groups: 38, users: 164 },
  { platform: 'xiaohongshu' as const, count: 5170, groups: 29, users: 118 },
  { platform: 'kuaishou' as const, count: 3280, groups: 18, users: 64 }
]

const workTypes = [
  { platform: 'douyin' as const, workType: 'video' as const, count: 7320 },
  { platform: 'douyin' as const, workType: 'gallery' as const, count: 2980 },
  { platform: 'douyin' as const, workType: 'collection' as const, count: 1260 },
  { platform: 'douyin' as const, workType: 'article' as const, count: 920 },
  { platform: 'bilibili' as const, workType: 'video' as const, count: 5140 },
  { platform: 'bilibili' as const, workType: 'dynamic' as const, count: 2410 },
  { platform: 'bilibili' as const, workType: 'bangumi' as const, count: 1080 },
  { platform: 'xiaohongshu' as const, workType: 'gallery' as const, count: 3840 },
  { platform: 'xiaohongshu' as const, workType: 'video' as const, count: 1330 },
  { platform: 'kuaishou' as const, workType: 'video' as const, count: 2210 },
  { platform: 'kuaishou' as const, workType: 'gallery' as const, count: 1070 }
]

const activityHeatmap = {
  xLabels: ['1 次', '2–5 次', '6–15 次', '16–40 次', '41 次以上'],
  yLabels: ['1 个群', '2–3 个群', '4–8 个群', '9 个群以上'],
  cells: [
    [0, 0, 18],
    [1, 0, 32],
    [2, 0, 21],
    [0, 1, 16],
    [1, 1, 43],
    [2, 1, 35],
    [3, 1, 19],
    [1, 2, 24],
    [2, 2, 31],
    [3, 2, 22],
    [2, 3, 13],
    [3, 3, 18],
    [4, 3, 9]
  ] as Array<[number, number, number]>,
  max: 43
}

const groupActivity = [
  { label: '1–10 人', count: 18, box: [3, 18, 42, 86, 134] as [number, number, number, number, number] },
  { label: '11–50 人', count: 27, box: [12, 37, 79, 143, 268] as [number, number, number, number, number] },
  { label: '51–100 人', count: 16, box: [24, 65, 118, 207, 364] as [number, number, number, number, number] },
  { label: '101 人以上', count: 11, box: [31, 88, 169, 315, 522] as [number, number, number, number, number] }
]

const platformWorkTypes = workTypes.map((item) => ({ ...item }))

const groupAvatar = avatar('statistics-group-avatar')

const globalStatistics = {
  generatedAt: '2026-12-04 10:30',
  totalGroups: 126,
  totalUsers: 684,
  totalParses: 29560,
  activePlatforms: 4,
  statsSince: '2026-10-01',
  platformData,
  trend: dailyTrend,
  dailyAverage: 68.4,
  platformTrend: {
    dates: days,
    series: [
      { platform: 'douyin' as const, values: days.map((_, index) => 24 + index * 2 + (index % 4) * 3) },
      { platform: 'bilibili' as const, values: days.map((_, index) => 18 + index * 1.5 + (index % 5) * 2) },
      { platform: 'xiaohongshu' as const, values: days.map((_, index) => 11 + index + (index % 3) * 2) },
      { platform: 'kuaishou' as const, values: days.map((_, index) => 8 + index * 0.6 + (index % 6)) }
    ]
  },
  weekday: [216, 248, 231, 276, 302, 344, 298],
  topGroups: [
    {
      groupId: '100000001',
      name: '纸飞机读书会',
      avatar: groupAvatar,
      totalParses: 1528,
      uniqueUsers: 47,
      segments: [
        { platform: 'douyin' as const, count: 642 },
        { platform: 'bilibili' as const, count: 518 },
        { platform: 'xiaohongshu' as const, count: 368 }
      ]
    },
    {
      groupId: '100000002',
      name: '周末造物社',
      avatar: avatar('statistics-group-makers'),
      totalParses: 1186,
      uniqueUsers: 39,
      segments: [
        { platform: 'douyin' as const, count: 510 },
        { platform: 'bilibili' as const, count: 412 },
        { platform: 'kuaishou' as const, count: 264 }
      ]
    },
    {
      groupId: '100000003',
      name: '山海放映厅',
      avatar: avatar('statistics-group-cinema'),
      totalParses: 974,
      uniqueUsers: 32,
      segments: [
        { platform: 'bilibili' as const, count: 493 },
        { platform: 'douyin' as const, count: 302 },
        { platform: 'xiaohongshu' as const, count: 179 }
      ]
    },
    {
      groupId: '100000004',
      name: '晚风散步团',
      avatar: avatar('statistics-group-walk'),
      totalParses: 836,
      uniqueUsers: 26,
      segments: [
        { platform: 'douyin' as const, count: 401 },
        { platform: 'xiaohongshu' as const, count: 256 },
        { platform: 'kuaishou' as const, count: 179 }
      ]
    }
  ],
  sizeBuckets: [
    { label: '1–10 人', count: 18 },
    { label: '11–50 人', count: 43 },
    { label: '51–100 人', count: 31 },
    { label: '101–300 人', count: 24 },
    { label: '301 人以上', count: 10 }
  ],
  groupGrowth: [
    { date: '2026-10-01', count: 42 },
    { date: '2026-10-08', count: 49 },
    { date: '2026-10-15', count: 58 },
    { date: '2026-10-22', count: 69 },
    { date: '2026-10-29', count: 77 },
    { date: '2026-11-05', count: 91 },
    { date: '2026-11-12', count: 103 },
    { date: '2026-11-19', count: 114 },
    { date: '2026-11-26', count: 121 },
    { date: '2026-12-04', count: 126 }
  ],
  userActivity: activityHeatmap,
  groupActivity,
  silenceBuckets: [
    { label: '0–3 天', count: 46 },
    { label: '4–7 天', count: 28 },
    { label: '8–14 天', count: 22 },
    { label: '15–30 天', count: 17 },
    { label: '30 天以上', count: 13 }
  ],
  workTypes: platformWorkTypes,
  metrics: [metricDistribution]
}

const groupStatistics = {
  groupId: '100000001',
  groupName: '纸飞机读书会',
  groupMemberCount: 86,
  groupAvatar,
  generatedAt: '2026-12-04 10:30',
  groupTotalParses: 1528,
  groupUniqueUsers: 47,
  parsesPerUser: 32.5,
  activeDays: 28,
  topPlatform: 'douyin' as const,
  platformData: platformData.map(({ platform, count, users }) => ({
    platform,
    count: Math.round(count / 26),
    users: Math.max(3, Math.round(users / 6))
  })),
  trend: dailyTrend,
  globalDailyAverage: 68.4,
  topUsers: [
    {
      userId: 'preview-user-01',
      name: '晴天收集者',
      count: 126,
      segments: [
        { platform: 'douyin' as const, count: 56 },
        { platform: 'bilibili' as const, count: 43 },
        { platform: 'xiaohongshu' as const, count: 27 }
      ],
      avatar: avatar('group-statistics-user-01')
    },
    {
      userId: 'preview-user-02',
      name: '橙子汽水',
      count: 104,
      segments: [
        { platform: 'bilibili' as const, count: 59 },
        { platform: 'douyin' as const, count: 31 },
        { platform: 'kuaishou' as const, count: 14 }
      ],
      avatar: avatar('group-statistics-user-02')
    },
    {
      userId: 'preview-user-03',
      name: '山茶同学',
      count: 87,
      segments: [
        { platform: 'douyin' as const, count: 43 },
        { platform: 'xiaohongshu' as const, count: 30 },
        { platform: 'bilibili' as const, count: 14 }
      ],
      avatar: avatar('group-statistics-user-03')
    },
    {
      userId: 'preview-user-04',
      name: '星河漫游者',
      count: 69,
      segments: [
        { platform: 'bilibili' as const, count: 37 },
        { platform: 'douyin' as const, count: 22 },
        { platform: 'kuaishou' as const, count: 10 }
      ],
      avatar: avatar('group-statistics-user-04')
    }
  ],
  hourly: Array.from(
    { length: 24 },
    (_, hour) => [2, 1, 0, 0, 1, 2, 5, 9, 12, 15, 17, 19, 18, 16, 15, 17, 20, 24, 28, 25, 21, 16, 10, 5][hour]
  ),
  weekday: [115, 133, 128, 156, 174, 226, 194],
  platformHourly: [
    { platform: 'douyin' as const, values: Array.from({ length: 24 }, (_, hour) => 1 + ((hour * 3 + 4) % 11)) },
    { platform: 'bilibili' as const, values: Array.from({ length: 24 }, (_, hour) => 1 + ((hour * 5 + 2) % 9)) },
    { platform: 'xiaohongshu' as const, values: Array.from({ length: 24 }, (_, hour) => (hour * 2 + 5) % 8) }
  ],
  workTypes: [
    { workType: 'video' as const, count: 624 },
    { workType: 'gallery' as const, count: 382 },
    { workType: 'dynamic' as const, count: 226 },
    { workType: 'article' as const, count: 181 },
    { workType: 'collection' as const, count: 115 }
  ],
  metrics: [metricDistribution],
  globalTotalGroups: 126,
  globalTotalParses: 29560
}

const bilibiliComment = (index: number, overrides: Record<string, unknown> = {}) => ({
  avatar: avatar(`bilibili-commenter-${index}`),
  uname: ['木棉与雨', '胶片散步', '晚星乘客', '纸船研究员'][index - 1],
  level: 4 + (index % 4),
  message: document('bilibili', paragraph(text(`第 ${index} 条评论：留意到一个很棒的小细节。`), text('  '), mention('@星球漫步者'))),
  pictures:
    index === 1 ? [portrait('bilibili-comment-photo-01'), square('bilibili-comment-photo-02'), landscape('bilibili-comment-photo-03')] : [],
  ctime: 1_765_000_000 + index * 641,
  location: ['浙江', '江苏', '上海', '广东'][index - 1],
  replylength: index === 1 ? 2 : index === 2 ? 1 : 0,
  like: 24 + index * 15,
  isTop: index === 1,
  isUP: index === 2,
  vipstatus: index % 2,
  ...(index === 1
    ? {
        replies: [
          {
            avatar: avatar('bilibili-comment-reply-01'),
            uname: '星球漫步者',
            level: 6,
            message: document('bilibili', paragraph(text('谢谢认真观看，我也最喜欢这一段。'))),
            pictures: [square('bilibili-reply-picture')],
            ctime: 1_765_002_000,
            location: '上海',
            like: 17,
            isUP: true,
            fanCard: {
              image: landscape('bilibili-fan-card'),
              numPrefix: '同行',
              numDesc: '一起创作的第 3 天',
              gradientStyle: 'linear-gradient(90deg, #fb7299, #ffb7ca)'
            }
          },
          {
            avatar: avatar('bilibili-comment-reply-02'),
            uname: '纸船研究员',
            level: 5,
            message: document('bilibili', paragraph(text('时间戳我也记下啦。'))),
            pictures: [],
            ctime: 1_765_002_600,
            location: '江苏',
            like: 8,
            isUP: false,
            fanCard: {
              image: landscape('bilibili-reply-fan-card'),
              numPrefix: '热爱',
              numDesc: '本周一起看过 6 次',
              gradientStyle: 'linear-gradient(90deg, #e77ca8, #f5b873)'
            }
          }
        ]
      }
    : {}),
  ...(index === 3 ? { sticker: square('bilibili-comment-sticker') } : {}),
  ...overrides
})

const xiaohongshuComment = (index: number) => {
  const user = {
    user_id: `preview-note-user-${index}`,
    nickname: ['茶匙与阳光', '山间慢递', '咖啡观察员'][index - 1],
    image: avatar(`xiaohongshu-commenter-${index}`),
    xsec_token: ''
  }

  return {
    id: `preview-note-comment-${index}`,
    note_id: 'preview-note-20261204',
    content: document(
      'xiaohongshu',
      paragraph(text(`第 ${index} 条笔记评论：这个配色思路很适合小空间。`), lineBreak, mention('@晚风造物局'))
    ),
    user_info: user,
    create_time: 1_765_000_000_000 + index * 850_000,
    ip_location: ['杭州', '苏州', '上海'][index - 1],
    like_count: String(31 + index * 18),
    liked: index === 1,
    pictures:
      index === 1
        ? [
            {
              height: 1200,
              width: 900,
              url_pre: portrait('xiaohongshu-comment-portrait'),
              url_default: portrait('xiaohongshu-comment-portrait-full'),
              info_list: [{ image_scene: 'ORIGINAL', url: portrait('xiaohongshu-comment-portrait-original') }]
            }
          ]
        : [],
    sub_comment_count: index === 1 ? '2' : '0',
    sub_comments:
      index === 1
        ? [
            {
              id: 'preview-note-reply-01',
              note_id: 'preview-note-20261204',
              content: document('xiaohongshu', paragraph(text('可以试试用暖白色做补光。'))),
              user_info: {
                user_id: 'preview-note-reply-user-01',
                nickname: '晚风造物局',
                image: avatar('xiaohongshu-reply-user-01'),
                xsec_token: ''
              },
              create_time: 1_765_001_000_000,
              ip_location: '杭州',
              like_count: '8',
              liked: false,
              pictures: [],
              show_tags: ['笔记作者'],
              at_users: [],
              status: 0,
              target_comment: { id: 'preview-note-comment-1', user_info: user }
            },
            {
              id: 'preview-note-reply-02',
              note_id: 'preview-note-20261204',
              content: document('xiaohongshu', paragraph(text('收藏这条了，等周末试做。'))),
              user_info: {
                user_id: 'preview-note-reply-user-02',
                nickname: '山间慢递',
                image: avatar('xiaohongshu-reply-user-02'),
                xsec_token: ''
              },
              create_time: 1_765_001_600_000,
              ip_location: '苏州',
              like_count: '3',
              liked: false,
              pictures: [],
              show_tags: [],
              at_users: [],
              status: 0
            }
          ]
        : [],
    show_tags: index === 1 ? ['is_author', 'user_top'] : [],
    at_users: [],
    status: 0
  }
}

/** ktr SSR 使用的统一展示上下文。 */
export const HOME_TEMPLATE_CONTEXT: Record<string, unknown> = {
  scale: 1,
  theme: { mode: 'dark' },
  version: {
    plugin: 'karin-plugin',
    pluginName: 'kkk',
    pluginVersion: '2.45.3',
    releaseType: 'Stable',
    poweredBy: 'Karin',
    frameworkVersion: '1.18.0'
  },
  ambientCover: { coverOpacity: 0.24, overlayEdgeOpacity: 0.28, overlayMiddleOpacity: 0.1 }
}

/**
 * 每个 key 均与真实注册路由一致。
 * 媒体地址只用于 skeleton SSR 标记，不会发起网络请求。
 */
const templateDataByRoute: Record<string, unknown> = {
  'douyin/video-work': {
    image_url: portrait('douyin-video-cover'),
    title: document('douyin', paragraph(text('把一束晚风，留给窗边的绿意 '), topic('慢慢生活'))),
    desc: document('douyin', paragraph(text('记录一个安静的周末下午。'), lineBreak, mention('@晚风造物局'), text(' 分享桌边的新变化。'))),
    ip_location: '浙江',
    suggest_word: { hint_text: '大家都在搜', word: '低成本植物角布置' },
    music: { author: '海岸线电台', title: '窗边的下午', cover: square('douyin-music-cover') },
    duration: 48_600,
    is_HDR: true,
    resolution: { height: 1920, width: 1080, name: '1080P' },
    ...douyinStats,
    create_time: 1_765_000_000,
    ...douyinUser,
    share_url: SHARE_URL,
    dynamicTYPE: '视频作品',
    cooperation_info: {
      co_creator_nums: 3,
      co_creators: [
        { avatar_url: avatar('douyin-collaborator-01'), nickname: '纸飞机工作室', role_title: '共同创作' },
        { avatar_url: avatar('douyin-collaborator-02'), nickname: '山茶同学', role_title: '影像记录' },
        { nickname: douyinUser.username, role_title: '作者' }
      ],
      subscriber_role: '作者'
    }
  },
  'douyin/image-work': {
    image_list: {
      images: [
        { url: portrait('douyin-gallery-cover-portrait'), media_type: 'static' },
        { url: square('douyin-gallery-detail-square'), media_type: 'live' },
        { url: landscape('douyin-gallery-detail-landscape'), media_type: 'clip' },
        { url: square('douyin-gallery-detail-03'), media_type: 'static' },
        { url: portrait('douyin-gallery-detail-04'), media_type: 'static' }
      ],
      total_count: 7
    },
    title: document('douyin', paragraph(text('给阳台留一块小小的春天 '), topic('我的生活方式'))),
    desc: document('douyin', paragraph(text('五种耐阴植物，按高低错落摆在一起，'), lineBreak, text('每天回家都能看到一点新鲜绿意。'))),
    ip_location: '杭州',
    suggest_word: { hint_text: '热门话题', word: '阳台植物搭配' },
    music: { author: '海岸线电台', title: '光落在叶片上', cover: square('douyin-gallery-music-cover') },
    ...douyinStats,
    create_time: 1_765_000_000,
    ...douyinUser,
    share_url: SHARE_URL,
    dynamicTYPE: '图文作品',
    cooperation_info: {
      co_creator_nums: 3,
      co_creators: [
        { avatar_url: avatar('douyin-image-collaborator-01'), nickname: '纸飞机工作室', role_title: '共同创作' },
        { avatar_url: avatar('douyin-image-collaborator-02'), nickname: '山茶同学', role_title: '摄影' },
        { nickname: douyinUser.username, role_title: '作者' }
      ]
    }
  },
  'douyin/comment': {
    Type: '视频',
    CommentLength: 3,
    VideoSize: '38.6',
    VideoFPS: 30,
    Region: '浙江',
    suggestWrod: ['阳台植物搭配', '窗边补光时间', '小户型绿植'],
    Resolution: '1080 × 1920',
    share_url: SHARE_URL,
    Author: douyinUser.username,
    AuthorAvatar: douyinUser.avater_url,
    Statistics: { digg_count: 8420, comment_count: 318, share_count: 642, collect_count: 1206 },
    CreateTime: 1_765_000_000,
    maxDepth: 6,
    CommentsData: [
      {
        id: 1001,
        cid: 'preview-comment-root-01',
        aweme_id: 'preview-aweme-01',
        userimageurl: avatar('douyin-commenter-01'),
        nickname: '纸飞机',
        label_type: 0,
        text: document('douyin', paragraph(text('这束窗边光也太温柔了！'), lineBreak, text('能不能分享一下花盆的尺寸？'))),
        commentimages: [
          portrait('douyin-comment-photo-portrait'),
          square('douyin-comment-photo-square-02'),
          landscape('douyin-comment-photo-landscape-03'),
          square('douyin-comment-photo-square-04')
        ],
        commentImageLivePhotos: [false, true, false, false],
        create_time: 1_765_003_200,
        ip_label: '浙江',
        digg_count: 184,
        search_text: [{ search_text: '花盆尺寸', search_query_id: 'preview-search-01' }],
        is_At_user_id: false,
        is_author_digged: true,
        replyComment: Array.from({ length: 6 }, (_, index) => {
          const parentId = index === 0 ? 'preview-comment-root-01' : `preview-reply-${index}`
          const replyTo = index === 0 ? '纸飞机' : ['纸飞机', '山茶同学', '小岛来信', '晴天收集者', '橙子汽水', '星河漫游者'][index - 1]
          return douyinCommentReply(index + 1, parentId, replyTo)
        })
      },
      {
        id: 1002,
        cid: 'preview-comment-root-02',
        userimageurl: avatar('douyin-commenter-02'),
        nickname: '晴天收集者',
        label_type: 1,
        status_label: '作者赞过',
        text: document('douyin', paragraph(text('我用的是 18 厘米的陶盆，排水孔下面垫了颗粒土。'))),
        create_time: 1_765_003_800,
        ip_label: '上海',
        digg_count: 63,
        replyComment: [douyinCommentReply(1, 'preview-comment-root-02', '晴天收集者')]
      },
      {
        id: 1003,
        cid: 'preview-comment-root-03',
        userimageurl: avatar('douyin-commenter-03'),
        nickname: '橙子汽水',
        text: document('douyin', paragraph(text('周末准备照着这个布局整理一下阳台。'))),
        sticker: landscape('douyin-comment-sticker-landscape'),
        create_time: 1_765_004_500,
        ip_label: '江苏',
        digg_count: 31,
        replyComment: []
      }
    ]
  },
  'douyin/live': {
    image_url: portrait('douyin-live-poster'),
    text: '窗台改造直播中：一起搭一个小型植物角',
    partition_title: '生活 · 家居',
    room_id: 'preview-50628',
    total_viewers: '12.4万',
    online_viewers: '6,218',
    avater_url: douyinUser.avater_url,
    username: douyinUser.username,
    fans: douyinUser.粉丝,
    dynamicTYPE: '直播进行中',
    share_url: SHARE_URL,
    like_count: '38.6万',
    user_count_str: '12,480',
    resolution: '1080P',
    signature: '用耐心照料一屋绿意，也分享生活里的小灵感。',
    city: '杭州',
    aweme_count: '286',
    following_count: '128',
    total_favorited: '12.8万',
    has_commerce_goods: true
  },
  'douyin/mix': {
    kind: 'playlet',
    mix_name: '窗边四季手记',
    image_url: portrait('douyin-mix-poster-portrait'),
    desc: '从一盆薄荷开始，慢慢整理一方小小阳台。每集记录一种适合城市生活的绿植。',
    total_episode: 8,
    updated_to_episode: 6,
    author: {
      nickname: '晚风造物局',
      avatar: avatar('douyin-mix-author-avatar'),
      short_id: 'demo_studio',
      follower_count: 36000,
      verified: true
    },
    statistics: { play_count: 248000, digg_count: 18600, collect_count: 9230 },
    episodes: [
      {
        episode: 1,
        aweme_id: 'preview-mix-episode-01',
        title: '从一盆薄荷开始',
        duration: 54_000,
        cover: square('douyin-mix-episode-01-square'),
        originCover: portrait('douyin-mix-episode-01-portrait')
      },
      {
        episode: 2,
        aweme_id: 'preview-mix-episode-02',
        title: '窗台的第一束晨光',
        duration: 68_000,
        cover: square('douyin-mix-episode-02-square'),
        originCover: portrait('douyin-mix-episode-02-portrait')
      },
      {
        episode: 3,
        aweme_id: 'preview-mix-episode-03',
        title: '给花盆换个家',
        duration: 82_000,
        cover: square('douyin-mix-episode-03-square'),
        originCover: portrait('douyin-mix-episode-03-portrait')
      },
      {
        episode: 4,
        aweme_id: 'preview-mix-episode-04',
        title: '阴天的补光小技巧',
        duration: 61_000,
        cover: square('douyin-mix-episode-04-square'),
        originCover: portrait('douyin-mix-episode-04-portrait')
      },
      {
        episode: 5,
        aweme_id: 'preview-mix-episode-05',
        title: '一周一次的浇水记录',
        duration: 77_000,
        cover: square('douyin-mix-episode-05-square'),
        originCover: portrait('douyin-mix-episode-05-portrait')
      },
      {
        episode: 6,
        aweme_id: 'preview-mix-episode-06',
        title: '把香草摆在厨房边',
        duration: 72_000,
        cover: square('douyin-mix-episode-06-square'),
        originCover: portrait('douyin-mix-episode-06-portrait')
      },
      {
        episode: 7,
        aweme_id: 'preview-mix-episode-07',
        title: '让叶片舒展一点',
        duration: 66_000,
        cover: square('douyin-mix-episode-07-square'),
        originCover: portrait('douyin-mix-episode-07-portrait')
      },
      {
        episode: 8,
        aweme_id: 'preview-mix-episode-08',
        title: '冬日阳台小结',
        duration: 91_000,
        cover: square('douyin-mix-episode-08-square'),
        originCover: portrait('douyin-mix-episode-08-portrait')
      }
    ],
    timeoutSeconds: 60,
    selectionMode: 'button',
    posterPage: 1,
    posterPageSize: 8
  },
  'douyin/article-work': {
    title: '让一平方米的窗台，住进四季的颜色',
    markdown:
      '# 从一束光开始\n\n整理阳台时，我先把 **最常用的桌面** 留出来。然后按植物高度分层摆放，让每一片叶子都能接住一点自然光。\n\n![窗边植物摆放示意](https://skeleton.invalid/1400/900/douyin-article-inline-window)\n\n## 三个容易上手的小步骤\n\n- 选耐阴的入门植物\n- 每周固定一天检查土壤\n- 用托盘接水，保持桌面整洁\n\n> 从小小的一角开始，也是一种很好的生活练习。\n\n想看更多过程，可以 [打开这份布置清单](https://example.invalid/preview)。',
    cover_url: landscape('douyin-article-cover'),
    images: [
      {
        ai_high_image_url: landscape('douyin-article-image-01-ai'),
        high_image_url: landscape('douyin-article-image-01-high'),
        markdown_url: 'https://skeleton.invalid/1400/900/douyin-article-inline-window',
        origin_image_url: landscape('douyin-article-image-01-origin'),
        resize_url: landscape('douyin-article-image-01-resized'),
        same_url: landscape('douyin-article-image-01-same')
      },
      {
        ai_high_image_url: portrait('douyin-article-image-02-ai'),
        high_image_url: portrait('douyin-article-image-02-high'),
        markdown_url: 'https://skeleton.invalid/1000/1600/douyin-article-inline-detail',
        origin_image_url: portrait('douyin-article-image-02-origin'),
        resize_url: portrait('douyin-article-image-02-resized')
      },
      {
        ai_high_image_url: square('douyin-article-image-03-ai'),
        high_image_url: square('douyin-article-image-03-high'),
        markdown_url: 'https://skeleton.invalid/1024/1024/douyin-article-inline-planter',
        origin_image_url: square('douyin-article-image-03-origin')
      }
    ],
    read_time: 4,
    dianzan: '3,842',
    pinglun: '176',
    shouchang: '925',
    share: '314',
    create_time: '2026-12-03 17:42',
    ...douyinUser,
    share_url: SHARE_URL
  },
  'douyin/dynamic': {
    image_url: landscape('douyin-dynamic-cover'),
    desc: '<p>把一个安静的周末下午，留给窗台上新长出来的叶子。</p><p>今天也记录了一点点生活的小变化。</p>',
    ...douyinStats,
    create_time: '2026-12-03 16:18',
    ...douyinUser,
    share_url: SHARE_URL,
    dynamicTYPE: '日常动态',
    cooperation_info: {
      co_creator_nums: 2,
      co_creators: [
        { avatar_url: avatar('douyin-dynamic-guest-01'), nickname: '纸飞机工作室', role_title: '共同创作' },
        { avatar_url: avatar('douyin-dynamic-guest-02'), nickname: '山茶同学', role_title: '摄影记录' }
      ]
    }
  },
  'douyin/user_profile': {
    user: {
      head_image: landscape('douyin-profile-header'),
      nickname: douyinUser.username,
      short_id: douyinUser.抖音号,
      avatar: douyinUser.avater_url,
      signature: '窗边植物记录员｜分享慢一点的日常。',
      follower_count: 36000,
      following_count: 128,
      total_favorited: 128000,
      verified: true,
      ip_location: '浙江'
    },
    timeoutSeconds: 60,
    videos: [
      {
        aweme_id: 'preview-profile-01',
        index: 1,
        is_top: true,
        title: '一平方米窗台的绿植布局',
        cover: portrait('douyin-profile-cover-01'),
        duration: 49,
        create_time: 1_765_000_000,
        statistics: { like_count: 8420, comment_count: 318, share_count: 642, collect_count: 1206 },
        is_video: true,
        music: { title: '窗边的下午', author: '海岸线电台' }
      },
      {
        aweme_id: 'preview-profile-02',
        index: 2,
        is_top: false,
        title: '五张照片记录薄荷长大',
        cover: landscape('douyin-profile-cover-02'),
        duration: 0,
        create_time: 1_764_910_000,
        statistics: { like_count: 5320, comment_count: 184, share_count: 296, collect_count: 881 },
        is_video: false
      },
      {
        aweme_id: 'preview-profile-03',
        index: 3,
        is_top: false,
        title: '阴天也能拍出通透的叶片',
        cover: portrait('douyin-profile-cover-03'),
        duration: 63,
        create_time: 1_764_820_000,
        statistics: { like_count: 4290, comment_count: 126, share_count: 214, collect_count: 530 },
        is_video: true,
        music: { title: '沿着海岸慢慢走', author: '白昼电台' }
      },
      {
        aweme_id: 'preview-profile-04',
        index: 4,
        is_top: false,
        title: '我的厨房香草角',
        cover: square('douyin-profile-cover-04'),
        duration: 0,
        create_time: 1_764_730_000,
        statistics: { like_count: 3180, comment_count: 97, share_count: 182, collect_count: 461 },
        is_video: false
      },
      {
        aweme_id: 'preview-profile-05',
        index: 5,
        is_top: false,
        title: '给花盆做一次换季整理',
        cover: portrait('douyin-profile-cover-05'),
        duration: 54,
        create_time: 1_764_640_000,
        statistics: { like_count: 2870, comment_count: 83, share_count: 144, collect_count: 368 },
        is_video: true
      }
    ]
  },
  'douyin/userlist': {
    groupInfo: { groupId: '100000001', groupName: '纸飞机读书会 · 关注列表', groupAvatar: avatar('douyin-subscription-group-avatar') },
    renderOpt: [
      {
        avatar_img: avatar('douyin-subscription-user-01'),
        username: '晚风造物局',
        short_id: 'demo_studio',
        fans: '3.6万',
        total_favorited: '12.8万',
        following_count: '128',
        switch: true,
        pushTypes: ['post', 'favorite', 'recommend', 'live']
      },
      {
        avatar_img: avatar('douyin-subscription-user-02'),
        username: '纸飞机工作室',
        short_id: 'paperplane_lab',
        fans: '8,420',
        total_favorited: '4.1万',
        following_count: '306',
        switch: true,
        pushTypes: ['post', 'live']
      },
      {
        avatar_img: avatar('douyin-subscription-user-03'),
        username: '山茶同学',
        short_id: 'camellia_note',
        fans: '1.9万',
        total_favorited: '6.7万',
        following_count: '582',
        switch: false,
        pushTypes: ['post', 'favorite']
      },
      {
        avatar_img: avatar('douyin-subscription-user-04'),
        username: '小岛来信',
        short_id: 'island_letters',
        fans: '5,680',
        total_favorited: '2.8万',
        following_count: '214',
        switch: true,
        pushTypes: ['post', 'recommend']
      }
    ]
  },
  'douyin/favorite-list': {
    image_url: portrait('douyin-favorite-cover'),
    desc: '收藏一段慢慢整理窗边植物的日常。',
    dianzan: '8,420',
    pinglun: '318',
    shouchang: '1,206',
    share: '642',
    tuijian: '286',
    create_time: '2026-12-03 17:42',
    liker_username: '纸飞机',
    liker_avatar: avatar('douyin-favorite-liker'),
    liker_douyin_id: 'paperplane_note',
    author_username: douyinUser.username,
    author_avatar: douyinUser.avater_url,
    author_douyin_id: douyinUser.抖音号,
    share_url: SHARE_URL
  },
  'douyin/recommend-list': {
    image_url: landscape('douyin-recommend-cover'),
    desc: '一张桌子、一束自然光，还有几片刚舒展的叶子。',
    dianzan: '4,860',
    pinglun: '143',
    shouchang: '708',
    tuijian: '192',
    share: '356',
    create_time: '2026-12-02 09:15',
    recommender_username: '晴天收集者',
    recommender_avatar: avatar('douyin-recommender-avatar'),
    recommender_douyin_id: 'sunny_collector',
    author_username: douyinUser.username,
    author_avatar: douyinUser.avater_url,
    author_douyin_id: douyinUser.抖音号,
    share_url: SHARE_URL
  },
  'douyin/musicinfo': {
    image_url: square('douyin-musicinfo-cover'),
    desc: '窗边的下午 · 一首适合慢慢整理房间的轻音乐。',
    music_id: 'preview-music-2026-04',
    create_time: '2026-11-12',
    user_count: '2.4万',
    avater_url: avatar('douyin-music-author-avatar'),
    username: '海岸线电台',
    user_shortid: 'coastline_radio',
    total_favorited: 68000,
    following_count: 418,
    fans: 24000,
    share_url: SHARE_URL
  },
  'douyin/image-sticker': {
    image: portrait('douyin-sticker-photo-original-ratio'),
    width: 1080,
    height: 1728,
    stickers: [
      {
        text: '周末慢慢来',
        x: 0.13,
        y: 0.14,
        width: 0.63,
        height: 0.085,
        rotation: -4,
        scale: 1,
        style: {
          color: '#fffaf0',
          backgroundColor: 'rgba(22, 33, 28, 0.78)',
          borderColor: 'rgba(255, 255, 255, 0.45)',
          borderWidth: 2,
          borderRadius: 28,
          opacity: 0.96,
          fontWeight: 600,
          fontSize: 0.035,
          fontFamily: 'sans-serif',
          indicatorColor: '#a8dfb5'
        }
      },
      {
        text: '窗边小花园',
        x: 0.21,
        y: 0.77,
        width: 0.55,
        height: 0.078,
        rotation: 3,
        scale: 1.02,
        style: {
          color: '#ffffff',
          backgroundColor: 'rgba(42, 54, 46, 0.74)',
          borderColor: 'rgba(255, 255, 255, 0.35)',
          borderWidth: 1,
          borderRadius: 24,
          opacity: 0.93,
          fontWeight: 500,
          fontSize: 0.032,
          indicatorColor: '#f0c976'
        }
      }
    ]
  },
  'douyin/qrcodeImg': { share_url: SHARE_URL, avatarUrl: avatar('douyin-qrcode-avatar') },
  'bilibili/videoInfo': {
    share_url: SHARE_URL,
    title: '窗边植物角：一平方米也能有自己的小花园',
    desc: document(
      'bilibili',
      paragraph(text('分享一次简单的窗台整理。'), lineBreak, topic('阳台植物'), text(' 从几盆耐阴植物开始慢慢尝试。'))
    ),
    stat: {
      aid: 10001001,
      view: 82640,
      danmaku: 1086,
      reply: 236,
      favorite: 8940,
      coin: 5160,
      share: 1320,
      now_rank: 12,
      his_rank: 38,
      like: 12480,
      dislike: 21,
      evaluation: '',
      vt: 0
    },
    bvid: 'BV1PREVIEW01',
    ctime: 1_765_000_000,
    pic: portrait('bilibili-video-poster'),
    owner: {
      mid: 4839217,
      name: '星球漫步者',
      face: avatar('bilibili-video-owner'),
      usernameMeta: bilibiliUserMetadata,
      frame: square('bilibili-avatar-frame')
    },
    hotDanmaku: [
      { content: '窗边的光线太舒服了', count: 125 },
      { content: '这个尺寸的小花盆很适合租房', count: 97 },
      { content: '周末也来试试看', count: 74 },
      { content: '配乐和画面都好治愈', count: 53 },
      { content: '收藏下布置步骤', count: 38 }
    ]
  },
  'bilibili/comment': {
    Type: '视频',
    CommentLength: '1,286',
    VideoSize: '128 MB',
    Clarity: '高清',
    shareurl: SHARE_URL,
    share_url: SHARE_URL,
    Resolution: '1920 × 1080',
    AuthorAvatar: avatar('bilibili-comment-author'),
    CommentsData: [
      bilibiliComment(1, {
        unameColor: '#FB7299',
        label_type: 0,
        status_label: '热评',
        fanCard: {
          image: landscape('bilibili-comment-fan-card'),
          numPrefix: '同行',
          numDesc: '一起创作的第 3 天',
          gradientStyle: 'linear-gradient(90deg, #fb7299, #ffb7ca)'
        },
        fansDetail: {
          uid: 4839217,
          medal_id: 88120,
          medal_name: '星球漫步者',
          score: 2860,
          level: 12,
          intimacy: 940,
          master_status: 1,
          is_receive: 1,
          medal_color: 4278235382,
          medal_color_end: 4291566848,
          medal_color_border: 4282219104,
          medal_color_name: 4294967295,
          medal_color_level: 4294967295,
          guard_level: 0,
          guard_icon: '',
          honor_icon: '',
          first_icon: square('bilibili-fan-first-icon'),
          medal_level_bg_color: 4290756546
        }
      }),
      bilibiliComment(2, { isTop: true, unameColor: '#38A0D8', status_label: 'UP 主回复' }),
      bilibiliComment(3, {
        pictures: [portrait('bilibili-comment-photo-01'), square('bilibili-comment-photo-02'), landscape('bilibili-comment-photo-03')]
      }),
      bilibiliComment(4, { message: document('bilibili', paragraph(text('这个镜头让我想起小时候的夏天。'))), replylength: 0 })
    ]
  },
  'bilibili/bangumi': {
    mainCover: portrait('bilibili-bangumi-poster'),
    Actors: '小林：花音\n悠真：陆川\n其他配音演员：南风、安禾\n导演：林间动画工作室\n动画制作：纸飞机影业',
    Evaluate: '一个关于城市阳台、四季植物与邻里友情的轻松故事。',
    Link: 'https://example.invalid/preview',
    newEP: { desc: '更新至第 6 话, 每周四更新', id: 6, is_new: 1, title: '光落下来的地方' },
    Title: '窗边的四季邮局',
    Styles: ['日常', '治愈', '友情', '原创动画'],
    seasonID: 20426,
    subtitle: '原创短篇动画',
    UPInfo: {
      avatar: avatar('bilibili-bangumi-up-avatar'),
      avatar_subscript_url: '',
      follower: 128000,
      is_follow: 0,
      mid: 4839217,
      nickname_color: '#FB7299',
      pendant: { image: square('bilibili-bangumi-pendant'), name: '春日邮戳', pid: 42 },
      theme_type: 0,
      uname: '纸飞机动画社',
      verify_type: 1,
      vip_label: { bg_color: '#FB7299', bg_style: 1, border_color: '#FB7299', text: '年度大会员', text_color: '#FFFFFF' },
      vip_status: 1,
      vip_type: 2
    },
    Staff: '导演：林间动画工作室\n编剧：山茶同学\n动画制作：纸飞机影业',
    Copyright: 'dujia',
    Stat: {
      coins: 26800,
      danmakus: 18400,
      favorite: 62400,
      favorites: 62400,
      follow_text: '追番 12.8 万',
      likes: 146000,
      reply: 3860,
      share: 9400,
      views: 2680000,
      vt: 0
    },
    Episodes: Array.from({ length: 8 }, (_, index) => ({
      episode: index + 1,
      cover: portrait(`bilibili-bangumi-episode-${index + 1}`),
      bvid: `BV1EPISODE${String(index + 1).padStart(2, '0')}`,
      link: SHARE_URL,
      long_title: [
        '第一封寄往春天的信',
        '阳台上的薄荷香',
        '一起修好的木椅',
        '雨天的玻璃花房',
        '给远方朋友的照片',
        '夏末最后一束光',
        '秋日的旧明信片',
        '冬天也会发芽'
      ][index],
      pub_time: 1_765_000_000 + index * 604_800,
      badge: index === 5 ? '最新' : '',
      badge_info: { bg_color: '#FB7299', bg_color_night: '#8A3650', text: index === 5 ? '最新' : '' }
    })),
    length: 8,
    timeoutSeconds: 60,
    selectionMode: 'button',
    posterPage: 1,
    posterPageSize: 8
  },
  'bilibili/userlist': {
    groupInfo: { groupId: '100000001', groupName: '纸飞机读书会 · UP 主订阅', groupAvatar: avatar('bilibili-subscription-group-avatar') },
    renderOpt: [
      {
        avatar_img: avatar('bilibili-subscription-user-01'),
        username: '星球漫步者',
        host_mid: '4839217',
        fans: '6.8万',
        total_favorited: '24.3万',
        following_count: '326',
        switch: true,
        pushTypes: ['video', 'draw', 'word', 'live', 'forward', 'article']
      },
      {
        avatar_img: avatar('bilibili-subscription-user-02'),
        username: '纸飞机动画社',
        host_mid: '5291048',
        fans: '12.8万',
        total_favorited: '46.1万',
        following_count: '582',
        switch: true,
        pushTypes: ['video', 'draw', 'article']
      },
      {
        avatar_img: avatar('bilibili-subscription-user-03'),
        username: '山茶同学',
        host_mid: '8201374',
        fans: '2.3万',
        total_favorited: '8.7万',
        following_count: '417',
        switch: false,
        pushTypes: ['video', 'word']
      },
      {
        avatar_img: avatar('bilibili-subscription-user-04'),
        username: '城市漫游手记',
        host_mid: '7148263',
        fans: '8,420',
        total_favorited: '3.6万',
        following_count: '246',
        switch: true,
        pushTypes: ['video', 'forward', 'live']
      }
    ]
  },
  'bilibili/qrcodeImg': { share_url: SHARE_URL, avatarUrl: avatar('bilibili-qrcode-avatar') },
  'bilibili/dynamic/DYNAMIC_TYPE_WORD': {
    ...bilibiliDynamicBase,
    text: document(
      'bilibili',
      text('窗台上的新芽又长高了一点。这次整理了一份春日清单，下次换盆前可以对照着看。'),
      lineBreak,
      topic('居家绿植'),
      text(' · '),
      { type: 'at', text: '@纸飞机工作室' }
    ),
    additional: bilibiliAdditional
  },
  'bilibili/dynamic/DYNAMIC_TYPE_DRAW': {
    ...bilibiliDynamicBase,
    dynamicTYPE: 'DYNAMIC_TYPE_DRAW',
    title: '一周的窗边小记录',
    text: document('bilibili', paragraph(text('把这周收集的光影和叶片变化放在一起。'), lineBreak, topic('周末摄影集'))),
    image_url: [
      { image_src: portrait('bilibili-dynamic-draw-portrait') },
      { image_src: square('bilibili-dynamic-draw-square-02') },
      { image_src: landscape('bilibili-dynamic-draw-landscape-03') },
      { image_src: square('bilibili-dynamic-draw-square-04') },
      { image_src: portrait('bilibili-dynamic-draw-portrait-05') },
      { image_src: landscape('bilibili-dynamic-draw-landscape-06') }
    ],
    imageLayout: 'waterfall',
    additional: {
      type: 'ADDITIONAL_TYPE_RESERVE',
      reserve: {
        title: '一起完成春日阳台计划',
        desc1: '活动时间 12 月 04 日',
        desc2: '已有 1,286 人关注',
        desc3: '参与后收到更新提醒',
        buttonText: '预约活动'
      }
    }
  },
  'bilibili/dynamic/DYNAMIC_TYPE_AV': {
    ...bilibiliDynamicBase,
    dynamicTYPE: 'DYNAMIC_TYPE_AV',
    text: document('bilibili', paragraph(text('新的窗台植物布置视频已经发布。'), lineBreak, topic('日常记录'))),
    desc: document('bilibili', paragraph(text('这次按高度和耐阴程度分了三层，最后附上日常养护的小清单。'))),
    dynamic_text: document('bilibili', paragraph(text('更新说明：把之前提到的浇水提醒也加进视频里了。'))),
    image_url: portrait('bilibili-dynamic-av-cover'),
    coin: '2,418',
    view: '6.4万',
    duration_text: '08:36',
    page_length: 2,
    staff: [
      { mid: 4839217, title: '视频作者', name: '星球漫步者', face: avatar('bilibili-dynamic-av-staff-01'), follower: 68000 },
      { mid: 5291048, title: '摄影', name: '纸飞机工作室', face: avatar('bilibili-dynamic-av-staff-02'), follower: 12800 },
      { mid: 8201374, title: '剪辑', name: '山茶同学', face: avatar('bilibili-dynamic-av-staff-03'), follower: 23000 }
    ]
  },
  'bilibili/dynamic/DYNAMIC_TYPE_FORWARD': {
    ...bilibiliDynamicBase,
    dynamicTYPE: 'DYNAMIC_TYPE_FORWARD',
    text: document('bilibili', paragraph(text('把这组四季窗台照片转给大家看看。'), lineBreak, mention('@纸飞机动画社'))),
    imgList: [portrait('bilibili-forward-own-photo-01'), square('bilibili-forward-own-photo-02')],
    original_content: {
      DYNAMIC_TYPE_DRAW: {
        avatar_url: avatar('bilibili-forward-original-avatar'),
        usernameMeta: { name: '纸飞机动画社', vipStatus: 1, nicknameColor: '#FB7299' },
        create_time: '2026-12-03 12:10',
        title: '四季窗台的颜色',
        text: document('bilibili', paragraph(text('用八张照片，记录窗台上一年里的光线变化。'), topic('四季收藏'))),
        image_url: [
          { image_src: portrait('bilibili-forward-original-01') },
          { image_src: square('bilibili-forward-original-02') },
          { image_src: landscape('bilibili-forward-original-03') }
        ]
      }
    }
  },
  'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD': {
    image_url: landscape('bilibili-live-cover'),
    text: document('bilibili', paragraph(text('今晚一起聊聊小空间绿植的补光和养护。'))),
    liveinf: '生活 · 家居分区',
    usernameMeta: bilibiliUserMetadata,
    avatar_url: avatar('bilibili-live-owner-avatar'),
    frame: square('bilibili-live-owner-frame'),
    fans: '6.8万',
    create_time: '2026-12-04 19:00',
    now_time: '今晚 19:30',
    share_url: SHARE_URL,
    dynamicTYPE: 'DYNAMIC_TYPE_LIVE_RCMD'
  },
  'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE': {
    avatar_url: avatar('bilibili-article-author-avatar'),
    usernameMeta: bilibiliUserMetadata,
    frame: square('bilibili-article-author-frame'),
    create_time: '2026-12-03 12:10',
    decoration_card: { card_url: landscape('bilibili-article-decoration'), colors: ['#fb7299', '#ffc8d8'], text: '冬日手记' },
    title: '让植物住得舒服：小空间的光线与摆放',
    summary: '用日照时长、叶片方向和花盆高度来安排窗边空间，整理出一套适合日常维护的小方法。',
    banner_url: landscape('bilibili-article-banner'),
    categories: [
      { id: 15, name: '生活', parent_id: 1 },
      { id: 23, name: '兴趣爱好', parent_id: 1 }
    ],
    words: 1280,
    stats: { view: 18400, like: 932, favorite: 2106, reply: 84, share: 317, coin: 462, dynamic: 125 },
    body: document(
      'bilibili',
      { type: 'heading', level: 2, nodes: [text('从日照开始观察')] },
      paragraph(text('先观察窗户一天里不同时间的光线，再决定植物的摆放顺序。耐阴植物可以放在离窗稍远的位置。')),
      { type: 'image', src: portrait('bilibili-article-body-image-01'), alt: '窗边植物示意', caption: '把高低错落的叶片留在光线里。' },
      paragraph(text('花盆周围留出手掌宽的空间，日常转盆和擦叶片都会更方便。')),
      {
        type: 'list',
        ordered: true,
        items: [
          { type: 'listItem', nodes: [paragraph(text('记录一天里的日照时间'))] },
          { type: 'listItem', nodes: [paragraph(text('按叶片耐阴程度分区摆放'))] },
          { type: 'listItem', nodes: [paragraph(text('定期转动花盆，观察新芽方向'))] }
        ]
      },
      { type: 'blockquote', nodes: [paragraph(text('布置可以很慢，先从一株最喜欢的植物开始。'))] }
    ),
    render_time: '2026-12-04 10:30',
    dynamicTYPE: 'DYNAMIC_TYPE_ARTICLE',
    share_url: SHARE_URL,
    user_shortid: 4839217,
    total_favorited: '24.3万',
    following_count: '326',
    fans: '6.8万'
  },
  'other/handlerError': {
    type: 'business_error',
    platform: 'bilibili',
    error: {
      message: '示例请求遇到短暂的网络波动',
      name: 'PreviewRequestError',
      businessName: 'bilibili.videoInfo',
      stack:
        'PreviewRequestError: 示例请求遇到短暂的网络波动\n    at fetchVideoInfo (packages/amagi/src/platform/bilibili/video.ts:128:16)\n    at async parseSharedLink (packages/core/src/platform/bilibili/parse.ts:74:12)',
      dump: 'PreviewRequestError {\n  code: NETWORK_ERROR,\n  retryable: true\n}'
    },
    amagi: {
      kind: 'network',
      code: 'NETWORK_ERROR',
      reason: '示例网络连接中断，可稍后重新尝试。',
      raw: '人工构造的响应摘要，不含平台账号或请求凭证。',
      retryable: true,
      platformCode: 'PREVIEW_NETWORK_01',
      httpStatus: 503,
      requestId: 'preview-request-20261204-01',
      attempts: 2,
      durationMs: 1860,
      issues: [{ path: 'video.id', message: '已展示一条人工示例字段错误。', received: 'preview-video-id' }],
      trace: [
        {
          url: 'https://example.invalid/api/bilibili/view?bvid=BV1PREVIEW01&source=preview',
          method: 'GET',
          status: 502,
          durationMs: 1230,
          reason: 'initial'
        },
        {
          url: 'https://example.invalid/api/bilibili/view?bvid=BV1PREVIEW01&source=preview',
          method: 'GET',
          status: 503,
          durationMs: 630,
          reason: 'retry',
          retryOf: 'NETWORK_ERROR'
        }
      ]
    },
    method: 'fetchVideoInfo',
    timestamp: '2026-12-04 10:25:00',
    logs: [
      { timestamp: '2026-12-04 10:24:58', level: 'INFO', message: '开始解析人工示例视频链接', raw: '[INFO] 开始解析人工示例视频链接' },
      { timestamp: '2026-12-04 10:24:59', level: 'WARN', message: '示例请求连接重试一次', raw: '[WARN] 示例请求连接重试一次' },
      { timestamp: '2026-12-04 10:25:00', level: 'ERRO', message: '人工示例请求仍未成功', raw: '[ERRO] 人工示例请求仍未成功' }
    ],
    triggerCommand: '#kkk解析 https://example.invalid/preview',
    frameworkVersion: '1.18.0',
    pluginVersion: '2.45.3',
    buildTime: '2026年12月04日 10:30',
    commitHash: 'preview-only',
    adapterInfo: {
      name: 'Lagrange OneBot adapter',
      version: '1.2.0',
      platform: 'qq',
      standard: 'onebot11',
      protocol: 'lagrange',
      communication: 'ws'
    },
    isVerification: true,
    verificationUrl: 'https://example.invalid/manual-verification-preview',
    share_url: SHARE_URL
  },
  'other/help': {
    title: 'KKK PLUGIN · 功能指南',
    role: 'master',
    menu: [
      {
        title: '内容解析',
        items: [
          { title: '解析视频与图文', description: '发送公开分享链接，查看视频封面、图集与文章。', icon: 'ph:link-simple-horizontal-fill' },
          { title: '查看评论', description: '获取作品评论、楼中楼回复与精选图文。', icon: 'ph:chat-circle-dots-fill' }
        ],
        subGroups: [
          {
            title: '支持平台',
            items: [
              { title: '短视频平台', description: '抖音、快手与小红书内容。', icon: 'ph:play-fill' },
              { title: 'Bilibili', description: '视频、动态、评论和番剧。', icon: 'ph:television-fill' }
            ]
          }
        ]
      },
      {
        title: '动态订阅',
        items: [
          { title: '订阅创作者', description: '按平台和内容类型选择更新提醒。', icon: 'ph:bell-ringing-fill' },
          { title: '查看订阅列表', description: '浏览已关注的创作者与推送状态。', icon: 'ph:users-three-fill' }
        ],
        subGroups: [
          {
            title: '管理与支持',
            items: [
              { title: '扫码登录', description: '按照提示在有效时间内完成登录。', icon: 'ph:qr-code-fill' },
              { title: '运行报告', description: '查看经过脱敏的环境和版本信息。', icon: 'ph:chart-line-up-fill' }
            ]
          }
        ]
      }
    ],
    list: [
      { title: '使用帮助', description: '发送 #kkk帮助 查看命令说明。' },
      { title: '功能介绍', description: '发送 #kkk关于 查看支持的平台与能力。' },
      { title: '订阅管理', description: '使用 #kkk订阅 查看当前群组订阅项。' }
    ]
  },
  'other/changelog': {
    Tip: true,
    markdown:
      '## 更细致的模板展示\n\n- 增加 **丰富的动态与评论示例**。\n- 改善统计图表的标签与数据密度。\n- 优化扫码预览说明和错误诊断信息。\n\n```ts\nconst preview = "人工展示样例"\n```',
    localVersion: '2.45.2',
    remoteVersion: '2.45.3',
    lagVersionCount: 1,
    buildTime: '2026年12月04日 10:30',
    channelLabel: '正式版',
    channel: 'Stable',
    share_url: SHARE_URL
  },
  'other/live-photo-tip': { title: '实况照片已准备好', description: '保存图片原图到相册，即可查看动起来的瞬间。' },
  'other/qrlogin': { serverUrl: 'https://example.invalid/karin-preview', share_url: SHARE_URL, avatarUrl: avatar('general-qrcode-avatar') },
  'other/runtime': {
    snapshotAt: '2026-12-04 10:30:00',
    identity: {
      pluginName: 'karin-plugin-kkk',
      pluginVersion: '2.45.3',
      karinVersion: '1.18.0',
      releaseType: 'Stable',
      requiredNodeVersion: '>=18',
      requiredKarinVersion: '>=1.16.0'
    },
    build: { state: 'matched', version: '2.45.3', buildTime: '2026-12-04 10:30', shortCommitHash: 'preview1' },
    runtime: {
      nodeVersion: 'v22.14.0',
      nodeEnv: 'production',
      os: 'Ubuntu 24.04',
      platform: 'linux',
      arch: 'x64',
      timezone: 'Asia/Taipei',
      container: true,
      systemUptime: '12 天 4 小时',
      processUptime: '2 天 6 小时'
    },
    adapter: {
      name: 'Lagrange OneBot adapter',
      version: '1.2.0',
      platform: 'qq',
      protocol: 'lagrange',
      standard: 'onebot11',
      communication: 'ws',
      connectedFor: '18 小时'
    },
    renderer: { scale: '1.0×', timeout: '30 秒', multiPage: true },
    resources: {
      cpuModel: 'Generic 8-core processor',
      cpuCores: 8,
      totalMemory: '16 GB',
      usedMemory: '8.2 GB',
      memoryUsagePercent: '51.3%',
      processRss: '486 MB',
      heapUsed: '212 MB'
    },
    releaseNotes: {
      markdown: '### 本次更新\n\n- 完善运行状态海报。\n- 优化消息卡片布局。\n- 改进平台解析失败时的诊断信息。',
      available: true
    }
  },
  'other/updateHelp': {
    currentVersion: '2.45.2',
    currentChannel: '正式版',
    channels: [
      { label: '正式版', tag: 'latest', command: '#kkk更新', version: '2.45.3', status: 'ok', hasUpdate: true },
      { label: '预览版', tag: 'rc', command: '#kkk更新rc', version: '2.46.0-rc.1', status: 'ok', hasUpdate: true },
      { label: '测试版', tag: 'beta', command: '#kkk更新beta', version: '2.46.0-beta.3', status: 'ok', hasUpdate: true },
      {
        label: '金丝雀',
        tag: 'preview · main',
        version: 'preview-a1b2c3d',
        status: 'canary',
        hasUpdate: true,
        installCommand: 'pnpm add karin-plugin-kkk@preview -w',
        publishedAt: '2026-12-04T09:15:00+08:00',
        commitMessage: 'Improve safe synthetic template showcase fixtures'
      },
      { label: '旧渠道', tag: 'legacy', status: 'missing' }
    ]
  },
  'other/verifyQr': {
    share_url: SHARE_URL,
    platform: '示例平台',
    expiresHint: '人工预览二维码，不用于实际登录。',
    avatarUrl: avatar('verification-qrcode-avatar')
  },
  'other/version_warning': { requireVersion: '1.19.0', currentVersion: '1.18.0' },
  'statistics/global': globalStatistics,
  'statistics/group': groupStatistics,
  'kuaishou/comment': {
    Type: '视频',
    CommentLength: 3,
    VideoSize: '42.8 MB',
    likeCount: 6840,
    viewCount: 96300,
    share_url: SHARE_URL,
    AuthorAvatar: avatar('kuaishou-comment-author'),
    CommentsData: [
      {
        cid: 'preview-ks-comment-01',
        aweme_id: 'preview-ks-video-01',
        nickname: '海边慢跑者',
        userimageurl: avatar('kuaishou-commenter-01'),
        text: document('kuaishou', paragraph(text('这段光影好像电影里的场景。'))),
        digg_count: 208,
        create_time: 1_765_003_200,
        commentimage: portrait('kuaishou-comment-photo-01'),
        reply_comment_total: 2,
        ip_label: '山东'
      },
      {
        cid: 'preview-ks-comment-02',
        aweme_id: 'preview-ks-video-01',
        nickname: '橘子海',
        userimageurl: avatar('kuaishou-commenter-02'),
        text: document('kuaishou', paragraph(text('收藏起来，周末带相机去走走。'))),
        digg_count: 86,
        create_time: 1_765_003_800,
        sticker: square('kuaishou-comment-sticker-02'),
        reply_comment_total: 1,
        ip_label: '青岛'
      },
      {
        cid: 'preview-ks-comment-03',
        aweme_id: 'preview-ks-video-01',
        nickname: '山谷来信',
        userimageurl: avatar('kuaishou-commenter-03'),
        text: document('kuaishou', paragraph(text('配乐也很合适，谢谢分享。'))),
        digg_count: 34,
        create_time: 1_765_004_400,
        ip_label: '烟台'
      }
    ]
  },
  'kuaishou/qrcodeImg': { share_url: SHARE_URL, avatarUrl: avatar('kuaishou-qrcode-avatar') },
  'xiaohongshu/noteInfo': {
    title: '窗台边的一点绿意',
    desc: document(
      'xiaohongshu',
      paragraph(
        text('不大的窗台，也能留出一块舒服的小角落。'),
        lineBreak,
        topic('居家绿植'),
        text(' 从几盆耐阴植物开始，把每天路过的地方布置成喜欢的样子。'),
        { type: 'image', src: landscape('xiaohongshu-note-inline-image'), alt: '窗台植物', caption: '周末的自然光' }
      )
    ),
    statistics: {
      share_count: 218,
      followed: false,
      relation: 'none',
      liked: true,
      liked_count: '6,842',
      collected: false,
      collected_count: '1,206',
      comment_count: '318'
    },
    note_id: 'preview-note-20261204',
    author: { user_id: 'preview-note-author', nickname: '晚风造物局', avatar: avatar('xiaohongshu-note-author') },
    image_url: portrait('xiaohongshu-note-cover'),
    time: 1_765_000_000_000,
    ip_location: '浙江',
    share_url: SHARE_URL,
    image_list: [
      portrait('xiaohongshu-note-gallery-cover'),
      square('xiaohongshu-note-gallery-02'),
      landscape('xiaohongshu-note-gallery-03'),
      square('xiaohongshu-note-gallery-04'),
      portrait('xiaohongshu-note-gallery-05')
    ],
    is_video: false
  },
  'xiaohongshu/comment': {
    Type: '图文',
    CommentLength: 3,
    ImageLength: 5,
    share_url: SHARE_URL,
    AuthorAvatar: avatar('xiaohongshu-comment-author'),
    CommentsData: [xiaohongshuComment(1), xiaohongshuComment(2), xiaohongshuComment(3)]
  },
  'xiaohongshu/qrcodeImg': { share_url: SHARE_URL, avatarUrl: avatar('xiaohongshu-qrcode-avatar') }
}

export const HOME_TEMPLATE_FIXTURES: Record<string, unknown> = Object.fromEntries(
  Object.entries(templateDataByRoute).map(([route, data]) => [route, { data }])
)
