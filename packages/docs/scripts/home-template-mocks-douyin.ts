type MockRecord = Record<string, unknown>

const DEFAULT_SEED = 20261211
const MOCK_TIMESTAMP_SECONDS = Math.floor(Date.UTC(2026, 11, 10, 12) / 1000)
const SEARCH_WORDS = ['周末去哪儿', '生活记录', '今日灵感', '窗边新绿', '慢慢生活']
const MIX_TITLES = ['周末灵感合集', '窗边日常合集', '慢慢生活系列', '春日小剧场']
const CREATOR_NAMES = ['晚风造物局', '纸飞机工作室', '星河漫游者', '晴天收集者', '山茶同学', '拾光计划']
const CREATOR_ROLES = ['共同创作', '摄影', '剪辑', '灵感搭档']
const REPLY_NAMES = ['晚风造物局', '星河漫游者', '纸飞机工作室', '晴天收集者', '拾光计划', '山茶同学', '窗边观察员']
const REPLY_TEXTS = [
  '这个细节也太用心了，先收藏起来。',
  '光线和颜色都很舒服，像把春天搬回家。',
  '看完就想试试，步骤讲得很清楚。',
  '原来还可以这样布置，学到了！',
  '我也准备周末试着做一次。',
  '谢谢分享，已经记进灵感清单了。',
  '这个角度拍出来特别有氛围。',
  '周末正好有空，准备照着试试。',
  '配色很舒服，看起来一点也不复杂。',
  '收藏了，之后布置房间时参考。',
  '原来小空间也能整理得这么清爽。',
  '看完想起家里的那盆绿植了。'
]
const PUSH_TYPES = ['post', 'favorite', 'recommend', 'live']
const USERLIST_NAMES = ['晴天收集者', '星河漫游者', '纸飞机工作室', '晚风造物局', '拾光计划', '窗边观察员']

function asRecord(value: unknown): MockRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as MockRecord) : undefined
}

function asRecords(value: unknown): MockRecord[] {
  return Array.isArray(value) ? value.map(asRecord).filter((item): item is MockRecord => item !== undefined) : []
}

function interactionCount(value: unknown) {
  const match = /^([\d.]+)\s*(万|亿)?$/.exec(
    String(value ?? '')
      .replaceAll(',', '')
      .trim()
  )
  if (!match) return 0
  const count = Number(match[1]) * (match[2] === '亿' ? 100_000_000 : match[2] === '万' ? 10_000 : 1)
  return Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0
}

function normalizeAuthorLikes(data: MockRecord) {
  if (!Object.hasOwn(data, 'dianzan') || !Object.hasOwn(data, '获赞')) return
  const workLikes = interactionCount(data.dianzan)
  if (interactionCount(data.获赞) < workLikes) data.获赞 = String(Math.ceil(workLikes * 1.4))
}

function normalizeMixStatistics(data: MockRecord) {
  const statistics = asRecord(data.statistics)
  if (!statistics) return

  const playCount = interactionCount(statistics.play_count)
  const diggCount = interactionCount(statistics.digg_count)
  const collectCount = interactionCount(statistics.collect_count)
  statistics.digg_count = diggCount
  statistics.collect_count = collectCount
  statistics.play_count = Math.max(playCount, Math.ceil(Math.max(diggCount, collectCount) * 1.25))
  data.statistics = statistics
}

function seedIndex(seed: number, length: number, offset = 0) {
  const value = Number.isFinite(seed) ? Math.trunc(seed) : DEFAULT_SEED
  return (((value + offset) % length) + length) % length
}

function hasChinese(value: string) {
  return /[\u3400-\u9fff]/.test(value)
}

function isReadableSearchWord(value: unknown): value is string {
  return typeof value === 'string' && hasChinese(value) && !/\s/.test(value.trim())
}

function makeSearchWord(value: unknown, seed: number): string {
  return isReadableSearchWord(value) ? value.trim() : SEARCH_WORDS[seedIndex(seed, SEARCH_WORDS.length)]!
}

function normalizeSearchWord(value: unknown, seed: number) {
  const search = asRecord(value)
  const hint = typeof search?.hint_text === 'string' && /搜/.test(search.hint_text) ? search.hint_text : '大家都在搜：'
  return { hint_text: hint, word: makeSearchWord(search?.word, seed) }
}

function normalizeRichTextDocument(value: unknown): unknown {
  const document = asRecord(value)
  if (document?.version !== 1 || !Array.isArray(document.nodes)) return value

  const seen = new Set<string>()
  const nodes = document.nodes.filter((candidate) => {
    const node = asRecord(candidate)
    if (!node) return true
    const text = typeof node.text === 'string' ? node.text : undefined
    if (text === undefined || text.trim() === '') return true
    const key = text.trim().replaceAll(/\s+/g, ' ')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  return { ...document, nodes }
}

function getRichTextNodeKey(node: MockRecord) {
  return typeof node.text === 'string' ? node.text.trim().replaceAll(/\s+/g, ' ') : ''
}

function makeUniqueCommentText(seed: number, index: number, usedTexts: Set<string>) {
  for (let offset = 0; offset < REPLY_TEXTS.length; offset++) {
    const text = REPLY_TEXTS[seedIndex(seed, REPLY_TEXTS.length, index + offset)]!
    const key = text.trim().replaceAll(/\s+/g, ' ')
    if (!usedTexts.has(key)) {
      usedTexts.add(key)
      return text
    }
  }

  const fallback = `补充一个小细节，${index + 1}号方案也很实用。`
  usedTexts.add(fallback)
  return fallback
}

function normalizeUniqueCommentText(value: unknown, usedTexts: Set<string>, seed: number, index: number) {
  const normalized = normalizeRichTextDocument(value)
  const document = asRecord(normalized)
  if (document?.version !== 1 || !Array.isArray(document.nodes)) {
    return {
      version: 1,
      platform: 'douyin',
      nodes: [{ type: 'text', text: makeUniqueCommentText(seed, index, usedTexts) }]
    }
  }

  const seenInDocument = new Set<string>()
  const nodes = document.nodes.filter((candidate) => {
    const node = asRecord(candidate)
    if (!node) return true
    const key = getRichTextNodeKey(node)
    if (!key || seenInDocument.has(key) || usedTexts.has(key)) return false
    seenInDocument.add(key)
    return true
  })

  if (seenInDocument.size === 0) {
    return {
      ...document,
      platform: typeof document.platform === 'string' ? document.platform : 'douyin',
      nodes: [{ type: 'text', text: makeUniqueCommentText(seed, index, usedTexts) }]
    }
  }

  seenInDocument.forEach((text) => usedTexts.add(text))
  return { ...document, nodes }
}

function removeRepeatedCaptionLines(titleValue: unknown, descriptionValue: unknown) {
  const title = asRecord(titleValue)
  const description = asRecord(descriptionValue)
  if (!Array.isArray(title?.nodes) || !Array.isArray(description?.nodes)) return descriptionValue

  const titleLines = new Set(
    asRecords(title.nodes)
      .map((node) => (typeof node.text === 'string' ? node.text.trim() : ''))
      .filter(Boolean)
  )
  return {
    ...description,
    nodes: asRecords(description.nodes).filter((node) => typeof node.text !== 'string' || !titleLines.has(node.text.trim()))
  }
}

function normalizeRoleTitle(value: unknown, isAuthor: boolean, seed: number, offset: number) {
  if (isAuthor) return '作者'
  const raw = typeof value === 'string' ? value.trim() : ''
  if (/摄影|摄像/.test(raw)) return '摄影'
  if (/剪辑|后期/.test(raw)) return '剪辑'
  if (/灵感|策划/.test(raw)) return '灵感搭档'
  if (/共创|合作|共同/.test(raw)) return '共同创作'
  return CREATOR_ROLES[seedIndex(seed, CREATOR_ROLES.length, offset)]!
}

function normalizeCooperation(data: MockRecord, seed: number) {
  const cooperation = asRecord(data.cooperation_info)
  if (!cooperation) return

  const username = typeof data.username === 'string' ? data.username.trim() : ''
  const avatar = typeof data.avater_url === 'string' ? data.avater_url : undefined
  const sourceCreators = asRecords(cooperation.co_creators)
  const creators: MockRecord[] = []
  const seen = new Set<string>()

  const addCreator = (source: MockRecord, index: number) => {
    let nickname = typeof source.nickname === 'string' ? source.nickname.trim() : ''
    if (!nickname || (seen.has(nickname) && nickname !== username)) {
      let attempt = 0
      do {
        nickname = CREATOR_NAMES[seedIndex(seed, CREATOR_NAMES.length, index + attempt)]!
        attempt++
      } while (seen.has(nickname) || (nickname === username && username !== ''))
    }

    if (seen.has(nickname)) return
    seen.add(nickname)
    const isAuthor = username !== '' && nickname === username
    creators.push({
      ...source,
      nickname,
      role_title: normalizeRoleTitle(source.role_title, isAuthor, seed, index)
    })
  }

  sourceCreators.forEach(addCreator)
  if (username && !seen.has(username)) {
    creators.push({
      ...(avatar ? { avatar_url: avatar } : {}),
      nickname: username,
      role_title: '作者'
    })
  }

  cooperation.co_creators = creators
  cooperation.co_creator_nums = creators.length
  if (username && Object.hasOwn(cooperation, 'subscriber_role')) cooperation.subscriber_role = '作者'
  data.cooperation_info = cooperation
}

function normalizeCollaborationRoute(data: MockRecord, seed: number) {
  normalizeCooperation(data, seed)
}

function normalizeArticle(data: MockRecord) {
  const title = typeof data.title === 'string' ? data.title.trim() : ''
  const markdown = typeof data.markdown === 'string' ? data.markdown : ''
  const lines = markdown.split('\n')
  const withoutRepeatedTitle = title
    ? lines.filter((line) => {
        const heading = line
          .match(/^#\s+(.+?)\s*#*\s*$/)?.[1]
          ?.replaceAll(/[*_`~]/g, '')
          .trim()
        return heading !== title
      })
    : lines

  const images = asRecords(data.images)
  const body = withoutRepeatedTitle.join('\n').trim()
  const missingImages = images.flatMap((image, index) => {
    const markdownUrl =
      (typeof image.markdown_url === 'string' && image.markdown_url) ||
      (typeof image.ai_high_image_url === 'string' && image.ai_high_image_url) ||
      (typeof image.high_image_url === 'string' && image.high_image_url) ||
      (typeof image.origin_image_url === 'string' && image.origin_image_url)
    if (!markdownUrl) return []
    image.markdown_url = markdownUrl
    return body.includes(markdownUrl) ? [] : [`![文章图片 ${index + 1}](${markdownUrl})`]
  })

  data.images = images
  data.markdown = [body, ...missingImages].filter(Boolean).join('\n\n')
}

function alignLivePhotoFlags(imageValue: unknown, flagsValue: unknown): boolean[] | undefined {
  if (!Array.isArray(imageValue)) return undefined
  if (imageValue.length === 0) return []
  const flags = Array.isArray(flagsValue) ? flagsValue : []
  return imageValue.map((_, index) => flags[index] === true)
}

function normalizeReplyImages(reply: MockRecord) {
  const images = Array.isArray(reply.image_list) ? reply.image_list : []
  if (images.length > 0) reply.imageLivePhotos = alignLivePhotoFlags(images, reply.imageLivePhotos)
  else delete reply.imageLivePhotos
}

function normalizeCommentImages(comment: MockRecord) {
  const listedImages = Array.isArray(comment.commentimages) ? comment.commentimages : []
  const images =
    listedImages.length > 0 ? listedImages : typeof comment.commentimage === 'string' && comment.commentimage ? [comment.commentimage] : []

  if (images.length > 0) {
    comment.commentimages = images
    comment.commentimage = images[0]
    comment.commentImageLivePhotos = alignLivePhotoFlags(images, comment.commentImageLivePhotos)
  } else {
    delete comment.commentImageLivePhotos
  }
}

function normalizeReplies(comment: MockRecord, commentIndex: number, seed: number, usedTexts: Set<string>) {
  const username = typeof comment.nickname === 'string' ? comment.nickname : '创作者'
  const rootId = typeof comment.cid === 'string' && comment.cid ? comment.cid : `mock-root-${commentIndex + 1}`
  comment.cid = rootId
  const sourceReplies = asRecords(comment.replyComment)
  const replyCount = Math.max(6, sourceReplies.length)
  const replies: MockRecord[] = []
  const usedIds = new Set([rootId])
  const usedNames = new Set([username])
  let parentId = rootId
  let parentName = username

  for (let index = 0; index < replyCount; index++) {
    const source = sourceReplies[index]
    const reply: MockRecord = source ? { ...source } : {}
    let nickname = typeof reply.nickname === 'string' ? reply.nickname.trim() : ''
    if (!nickname || usedNames.has(nickname)) {
      let attempt = 0
      do {
        nickname = REPLY_NAMES[seedIndex(seed, REPLY_NAMES.length, index + attempt)]!
        attempt++
      } while (usedNames.has(nickname))
    }
    usedNames.add(nickname)

    let cid = typeof reply.cid === 'string' && reply.cid ? reply.cid : `mock-reply-${commentIndex + 1}-${index + 1}`
    if (usedIds.has(cid)) cid = `mock-reply-${commentIndex + 1}-${index + 1}`
    while (usedIds.has(cid)) cid = `${cid}-next`
    usedIds.add(cid)

    reply.cid = cid
    reply.nickname = nickname
    reply.reply_to_reply_id = parentId
    reply.reply_to_username = parentName
    reply.create_time =
      Number.isFinite(Number(reply.create_time)) && Number(reply.create_time) > 0
        ? Number(reply.create_time)
        : MOCK_TIMESTAMP_SECONDS + index
    reply.digg_count = Number.isFinite(Number(reply.digg_count)) ? Math.max(0, Math.round(Number(reply.digg_count))) : index + 1
    reply.ip_label = typeof reply.ip_label === 'string' && hasChinese(reply.ip_label) ? reply.ip_label : '杭州'
    reply.userimageurl = typeof reply.userimageurl === 'string' ? reply.userimageurl : 'https://skeleton.invalid/128/128/reply.png'
    reply.text_extra = Array.isArray(reply.text_extra) ? reply.text_extra : []
    reply.label_text = reply.label_text === '作者' ? '作者' : ''
    if (!Array.isArray(reply.image_list)) reply.image_list = null
    reply.text = normalizeUniqueCommentText(reply.text, usedTexts, seed, commentIndex * 12 + index)
    normalizeReplyImages(reply)
    replies.push(reply)
    parentId = cid
    parentName = nickname
  }

  comment.replyComment = replies
}

function uniqueSearchWords(value: unknown, seed: number) {
  const words = Array.isArray(value)
    ? value
        .filter((word): word is string => typeof word === 'string')
        .map((word) => word.trim().replaceAll(/\s+/g, ''))
        .filter((word) => isReadableSearchWord(word))
    : []
  const unique = [...new Set(words)]
  return unique.length > 0 ? unique : [SEARCH_WORDS[seedIndex(seed, SEARCH_WORDS.length)]!]
}

function normalizeComment(data: MockRecord, seed: number) {
  const comments = asRecords(data.CommentsData)
  data.CommentsData = comments
  data.CommentLength = comments.length
  data.maxDepth = 6
  data.suggestWrod = uniqueSearchWords(data.suggestWrod, seed)

  const statistics = asRecord(data.Statistics) ?? {}
  for (const key of ['digg_count', 'comment_count', 'share_count', 'collect_count']) {
    const count = Number(statistics[key])
    statistics[key] = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0
  }
  statistics.comment_count = Math.max(Number(statistics.comment_count), comments.length)
  data.Statistics = statistics

  comments.forEach((comment, index) => {
    if (typeof comment.nickname !== 'string' || !comment.nickname.trim()) comment.nickname = `评论者 ${index + 1}`
    const usedTexts = new Set<string>()
    comment.text = normalizeUniqueCommentText(comment.text, usedTexts, seed, index * 12)
    normalizeCommentImages(comment)
    normalizeReplies(comment, index, seed, usedTexts)
  })
}

function normalizeImageWork(data: MockRecord, seed: number) {
  if (data.suggest_word !== undefined) data.suggest_word = normalizeSearchWord(data.suggest_word, seed)
  const imageList = asRecord(data.image_list)
  if (!imageList) return
  const images = asRecords(imageList.images)
  images.forEach((image) => {
    if (!['static', 'live', 'clip'].includes(String(image.media_type))) image.media_type = 'static'
  })
  imageList.images = images
  imageList.total_count = images.length
  data.image_list = imageList
}

function normalizeUserProfile(data: MockRecord, seed: number) {
  const user = asRecord(data.user)
  if (user) {
    if (typeof user.signature !== 'string' || !/^[\u3400-\u9fff]{8,}$/.test(user.signature.trim())) {
      user.signature = '记录生活里的灵感，也分享每一个认真创作的瞬间。'
    }
    data.user = user
  }

  // The profile poster uses a fixed two-column grid; discard an unmatched final card instead of leaving it alone.
  const videos = asRecords(data.videos)
  if (videos.length % 2 === 1) videos.pop()
  videos.forEach((video, index) => {
    video.index = index + 1
    const duration = Number(video.duration)
    if (!Number.isFinite(duration) || duration <= 0) {
      video.duration = (30 + seedIndex(seed, 151, index)) * 1000
    } else if (duration < 1000) {
      video.duration = Math.round(duration * 1000)
    } else {
      video.duration = Math.round(duration)
    }
  })
  data.videos = videos
  const timeout = Number(data.timeoutSeconds)
  data.timeoutSeconds = Number.isFinite(timeout) && timeout > 0 ? Math.min(120, Math.floor(timeout)) : 120
}

function normalizeUserList(data: MockRecord) {
  const renderOpt = asRecords(data.renderOpt)
  const usernames = new Set<string>()
  renderOpt.forEach((user) => {
    let username = typeof user.username === 'string' ? user.username.trim() : ''
    if (!username || usernames.has(username)) {
      const candidate = USERLIST_NAMES.find((name) => !usernames.has(name))
      username = candidate ?? `创作者 ${usernames.size + 1}`
      while (usernames.has(username)) username = `创作者 ${usernames.size + 1}`
      user.username = username
    }
    usernames.add(username)

    const source = Array.isArray(user.pushTypes) ? user.pushTypes : []
    const normalized = new Set<string>()
    for (const value of source) {
      if (typeof value !== 'string') continue
      if (PUSH_TYPES.includes(value)) normalized.add(value)
      else if (value === 'video' || value === 'draw' || value === 'collection' || value === 'article') normalized.add('post')
    }
    user.pushTypes = normalized.size > 0 ? PUSH_TYPES.filter((type) => normalized.has(type)) : [...PUSH_TYPES]
  })
  data.renderOpt = renderOpt
}

function normalizeMusicInfo(data: MockRecord) {
  data.desc = '窗边的新歌'
  if (typeof data.image_url !== 'string' || !data.image_url.startsWith('https://skeleton.invalid/')) return
  data.image_url = data.image_url.replace(/\/(\d+)\/(\d+)(?=\/)/, (_match, width: string, height: string) => {
    const side = Math.max(Number(width), Number(height))
    return `/${side}/${side}`
  })
}

/**
 * 归一化抖音首页默认画布 mock 的跨字段语义，并始终返回与输入分离的对象。
 * @param route 首页模板路由
 * @param data 根据该路由 Data 类型生成的 mock 数据
 * @param seed 用于生成可复现的补全文案
 */
export function normalizeDouyinHomeMock<T extends object>(route: string, data: T, seed = DEFAULT_SEED): T {
  const normalized = structuredClone(data) as MockRecord

  if (route === 'douyin/video-work') {
    normalized.suggest_word = normalizeSearchWord(normalized.suggest_word, seed)
    normalized.title = normalizeRichTextDocument(normalized.title)
    normalized.desc = normalizeRichTextDocument(normalized.desc)
    normalized.desc = removeRepeatedCaptionLines(normalized.title, normalized.desc)
    normalizeCollaborationRoute(normalized, seed)
  } else if (route === 'douyin/comment') {
    normalizeComment(normalized, seed)
  } else if (route === 'douyin/article-work') {
    normalizeArticle(normalized)
  } else if (route === 'douyin/image-work') {
    normalizeImageWork(normalized, seed)
    normalizeCollaborationRoute(normalized, seed)
  } else if (route === 'douyin/user_profile') {
    normalizeUserProfile(normalized, seed)
  } else if (route === 'douyin/mix') {
    const mixName = typeof normalized.mix_name === 'string' ? normalized.mix_name.trim() : ''
    if (!/合集|系列|小剧场/.test(mixName)) normalized.mix_name = MIX_TITLES[seedIndex(seed, MIX_TITLES.length)]
    normalized.timeoutSeconds = 120
    normalizeMixStatistics(normalized)
  } else if (route === 'douyin/userlist') {
    normalizeUserList(normalized)
  } else if (route === 'douyin/musicinfo') {
    normalizeMusicInfo(normalized)
  }

  if (route.startsWith('douyin/')) normalizeAuthorLikes(normalized)

  return normalized as T
}
