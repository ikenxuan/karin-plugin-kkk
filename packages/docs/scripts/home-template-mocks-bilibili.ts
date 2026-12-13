const BILIBILI_HOME_MOCK_ROUTES = new Set([
  'bilibili/videoInfo',
  'bilibili/bangumi',
  'bilibili/userlist',
  'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE',
  'bilibili/dynamic/DYNAMIC_TYPE_AV',
  'bilibili/dynamic/DYNAMIC_TYPE_DRAW',
  'bilibili/dynamic/DYNAMIC_TYPE_FORWARD',
  'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD',
  'bilibili/dynamic/DYNAMIC_TYPE_WORD'
])

type MockRecord = Record<string, unknown>

const DYNAMIC_COUNTER_FIELDS = new Set([
  'coin',
  'dianzan',
  'danmaku',
  'dynamic',
  'favorite',
  'fans',
  'following_count',
  'like',
  'play',
  'pinglun',
  'reply',
  'share',
  'total_favorited',
  'view',
  'online'
])

const ARTICLE_COUNTER_FIELDS = new Set(['view', 'like', 'favorite', 'reply', 'share', 'coin', 'dynamic'])
const VIDEO_STAT_COUNTER_FIELDS = new Set(['view', 'danmaku', 'reply', 'favorite', 'coin', 'share', 'like', 'dislike'])
const EPISODE_DAY_SECONDS = 24 * 60 * 60
const EPISODE_DATE_ANCHOR = Math.floor(Date.UTC(2026, 11, 10, 12) / 1000)
const BANGUMI_EPISODE_TITLES = ['春日来信', '雨夜来客', '迟到的约定', '窗边的秘密', '新的旅程', '归来的日常']
const USERLIST_NAMES = ['星河漫游者', '山茶同学', '纸飞机工作室', '晚风造物局', '晴天收集者', '窗边观察员']
const VIDEO_STAFF_NAMES = ['星河漫游者', '纸飞机工作室', '晚风造物局', '晴天收集者', '拾光计划', '窗边观察员']
const AV_COPY: Record<string, string> = {
  dynamic_text: '窗边的光落在新叶上，也记录下这周的新作品。',
  text: '把喜欢的日常认真记录下来。',
  desc: '一段关于生活与灵感的短片，欢迎慢慢看。'
}
const FORWARD_COPY = ['这份分享把喜欢的日常，带给更多人看见。', '把这段记录转给你，也分享一点生活灵感。', '喜欢这样的日常，值得再多一个人看见。']
const DECORATION_CARD_COPY = ['让喜欢的日常，被更多人看见。', '把这一刻，留给下一次灵感。', '认真记录，也认真分享。']

function isRecord(value: unknown): value is MockRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function seededInteger(seed: number, salt: number, min: number, max: number) {
  const base = Number.isFinite(seed) ? Math.trunc(seed) : 0
  let value = Math.imul((base ^ salt) >>> 0, 0x45d9f3b)
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b)
  value = (value ^ (value >>> 16)) >>> 0
  return min + (value % (max - min + 1))
}

function parseCounter(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0
  if (typeof value !== 'string') return 0

  const normalized = value.trim().replaceAll(',', '')
  const match = /^(-?\d+(?:\.\d+)?)\s*(万|亿)?$/.exec(normalized)
  if (!match) return 0

  const multiplier = match[2] === '亿' ? 100_000_000 : match[2] === '万' ? 10_000 : 1
  const parsed = Number(match[1]) * multiplier
  return Number.isFinite(parsed) ? parsed : 0
}

function normalizeCounter(value: unknown): unknown {
  const integer = Math.max(0, Math.round(parseCounter(value)))
  return typeof value === 'string' ? String(integer) : integer
}

function normalizeKnownCounters(record: MockRecord, fields: Set<string>) {
  for (const field of fields) {
    if (Object.hasOwn(record, field)) record[field] = normalizeCounter(record[field])
  }
}

function normalizePrimaryCount(record: MockRecord, primaryField: string, interactionFields: string[]) {
  const current = parseCounter(record[primaryField])
  const maxInteraction = Math.max(0, ...interactionFields.map((field) => parseCounter(record[field])))
  const minimum = Math.ceil(maxInteraction * 1.25)
  if (current < minimum) record[primaryField] = typeof record[primaryField] === 'string' ? String(minimum) : minimum
}

function landscapeMediaUrl(value: unknown): unknown {
  if (typeof value !== 'string' || !/^https:\/\/skeleton\.invalid\/\d+\/\d+\//.test(value)) return value
  return value.replace(/^(https:\/\/skeleton\.invalid\/)\d+\/\d+\//, '$11600/1000/')
}

function normalizeImageEntries(value: unknown, limit = 9): unknown {
  if (!Array.isArray(value)) return value
  return value.slice(0, limit).map((image) => {
    if (!isRecord(image) || !Object.hasOwn(image, 'image_src')) return image
    return { ...image, image_src: landscapeMediaUrl(image.image_src) }
  })
}

function normalizeRichTextDocument(document: MockRecord) {
  if (!Array.isArray(document.nodes)) return
  const seen = new Set<string>()
  document.nodes = document.nodes.filter((candidate) => {
    if (!isRecord(candidate) || typeof candidate.text !== 'string' || !candidate.text.trim()) return true
    const key = candidate.text.trim().replaceAll(/\s+/g, ' ')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function normalizeVideoDynamicRichText(documents: Array<{ data: MockRecord; key: string }>) {
  const used = new Set<string>()
  const priority: Record<string, number> = { dynamic_text: 0, text: 1, desc: 2 }
  const ordered = documents
    .filter(({ key }) => Object.hasOwn(AV_COPY, key))
    .sort((left, right) => priority[left.key]! - priority[right.key]!)

  for (const { data, key } of ordered) {
    const nodes = data.nodes as unknown[]
    const uniqueNodes = nodes.filter((candidate) => {
      if (!isRecord(candidate) || typeof candidate.text !== 'string' || !candidate.text.trim()) return true
      const normalized = candidate.text.trim().replaceAll(/\s+/g, ' ')
      if (used.has(normalized)) return false
      used.add(normalized)
      return true
    })
    if (!uniqueNodes.some((candidate) => isRecord(candidate) && typeof candidate.text === 'string' && candidate.text.trim())) {
      data.nodes = [{ type: 'text', text: AV_COPY[key]! }]
      used.add(AV_COPY[key]!)
    } else {
      data.nodes = uniqueNodes
    }
  }
}

function normalizeDynamicRichText(value: unknown, seed: number, route: string) {
  const documents: Array<{ data: MockRecord; key: string }> = []
  const visit = (current: unknown) => {
    if (Array.isArray(current)) {
      current.forEach(visit)
      return
    }
    if (!isRecord(current)) return

    if (current.version === 1 && Array.isArray(current.nodes)) {
      documents.push({ data: current, key: '' })
      return
    }

    for (const [key, child] of Object.entries(current)) {
      if (isRecord(child) && child.version === 1 && Array.isArray(child.nodes)) {
        documents.push({ data: child, key })
      } else {
        visit(child)
      }
    }
  }
  visit(value)

  documents.forEach(({ data }) => normalizeRichTextDocument(data))
  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_AV') normalizeVideoDynamicRichText(documents)

  if (documents.some(({ data }) => Array.isArray(data.nodes) && data.nodes.some((node) => isRecord(node) && node.type !== 'text'))) return

  const priority: Record<string, number> = { dynamic_text: 0, text: 1, body: 2, desc: 3 }
  const target = documents
    .filter(({ data }) => Array.isArray(data.nodes) && data.nodes.some((node) => isRecord(node) && typeof node.text === 'string'))
    .sort((left, right) => (priority[left.key] ?? 10) - (priority[right.key] ?? 10))[0]
  if (!target) return

  const semanticType = seed % 2 === 0 ? 'topic' : 'at'
  const node: MockRecord =
    semanticType === 'topic' ? { type: 'topic', text: '生活记录' } : { type: 'at', text: '山茶同学', userId: '10086' }
  target.data.nodes = [...(target.data.nodes as unknown[]), node]
}

function normalizeDynamicCounters(value: unknown) {
  if (Array.isArray(value)) {
    value.forEach(normalizeDynamicCounters)
    return
  }
  if (!isRecord(value)) return

  normalizeKnownCounters(value, DYNAMIC_COUNTER_FIELDS)
  Object.values(value).forEach(normalizeDynamicCounters)
}

function normalizeCreatorLikeTotal(record: MockRecord) {
  const workLikes = parseCounter(record.dianzan)
  const creatorLikes = parseCounter(record.total_favorited)
  if (creatorLikes < workLikes) {
    const total = Math.ceil(workLikes * 1.4)
    record.total_favorited = typeof record.total_favorited === 'string' ? String(total) : total
  }
}

function setCounter(record: MockRecord, key: string, value: number) {
  record[key] = typeof record[key] === 'string' ? String(value) : value
}

function normalizeDynamicEngagement(record: MockRecord) {
  if (Object.hasOwn(record, 'dianzan') && Object.hasOwn(record, 'pinglun')) {
    const likes = parseCounter(record.dianzan)
    const comments = parseCounter(record.pinglun)
    const balancedLikes = Math.max(likes, Math.ceil(comments * 1.25))
    if (balancedLikes !== likes) setCounter(record, 'dianzan', balancedLikes)

    const shares = parseCounter(record.share)
    const balancedShares = Math.min(shares, Math.floor(balancedLikes * 0.25))
    if (Object.hasOwn(record, 'share') && balancedShares !== shares) setCounter(record, 'share', balancedShares)
  }

  if (Object.hasOwn(record, 'view')) {
    normalizePrimaryCount(record, 'view', ['dianzan', 'pinglun', 'share', 'coin', 'danmaku'])
  }
}

function removeRepeatedForwardText(record: MockRecord, seed: number) {
  const forwarded = isRecord(record.text) && Array.isArray(record.text.nodes) ? record.text.nodes : []
  const forwardedLines = new Set(
    forwarded
      .filter((node): node is MockRecord => isRecord(node) && typeof node.text === 'string')
      .map(({ text }) => String(text).trim().replaceAll(/\s+/g, ' '))
      .filter(Boolean)
  )
  const originalContent = record.original_content
  if (!isRecord(originalContent) || forwardedLines.size === 0) return

  for (const branch of Object.values(originalContent)) {
    if (!isRecord(branch) || !isRecord(branch.text) || !Array.isArray(branch.text.nodes)) continue
    const document = branch.text
    const sourceNodes = document.nodes
    if (!Array.isArray(sourceNodes)) continue
    const nodes = sourceNodes.filter((node: unknown) => {
      if (!isRecord(node) || typeof node.text !== 'string') return true
      return !forwardedLines.has(node.text.trim().replaceAll(/\s+/g, ' '))
    })
    const hasReadableText = nodes.some((node: unknown) => isRecord(node) && typeof node.text === 'string' && node.text.trim())
    document.nodes = hasReadableText ? nodes : [{ type: 'text', text: FORWARD_COPY[seededInteger(seed, 0x6f2, 0, FORWARD_COPY.length - 1)]! }]
  }
}

function normalizeForwardDecorationCard(record: MockRecord, seed: number) {
  if (!isRecord(record.decoration_card)) return
  const card = record.decoration_card
  const renderedTexts: string[] = []
  const collectRenderedTexts = (value: unknown) => {
    if (value === card) return
    if (Array.isArray(value)) {
      value.forEach(collectRenderedTexts)
      return
    }
    if (!isRecord(value)) return

    if (value.version === 1 && Array.isArray(value.nodes)) {
      for (const node of value.nodes) {
        if (isRecord(node) && typeof node.text === 'string') renderedTexts.push(node.text.trim().replaceAll(/\s+/g, ' '))
      }
      return
    }

    if (value.card_url && typeof value.text === 'string') renderedTexts.push(value.text.trim().replaceAll(/\s+/g, ' '))
    Object.values(value).forEach(collectRenderedTexts)
  }
  collectRenderedTexts(record)
  const cardText = typeof card.text === 'string' ? card.text.trim().replaceAll(/\s+/g, ' ') : ''
  if (!cardText || !renderedTexts.some((text) => text && (text === cardText || text.includes(cardText) || cardText.includes(text)))) return
  const availableCopy = DECORATION_CARD_COPY.filter((copy) => !renderedTexts.includes(copy))
  card.text = availableCopy[seededInteger(seed, 0x6f3, 0, availableCopy.length - 1)] ?? '记录这一刻，也留住喜欢。'
}

function normalizeVoteDescriptions(value: unknown, seed: number) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => normalizeVoteDescriptions(item, seed + index))
    return
  }
  if (!isRecord(value)) return

  const additional = value.additional
  if (isRecord(additional) && additional.type === 'ADDITIONAL_TYPE_VOTE' && isRecord(additional.vote)) {
    additional.vote.desc = `${seededInteger(seed, 0x41f, 120, 9800).toLocaleString('en-US')} 人参与`
  }

  Object.values(value).forEach((child, index) => normalizeVoteDescriptions(child, seed + index + 1))
}

function normalizeOriginalContent(record: MockRecord, seed: number) {
  const originalContent = record.original_content
  if (!isRecord(originalContent)) return

  const draw = originalContent.DYNAMIC_TYPE_DRAW
  if (isRecord(draw)) draw.image_url = normalizeImageEntries(draw.image_url, 9)

  const av = originalContent.DYNAMIC_TYPE_AV
  if (isRecord(av)) {
    av.cover = landscapeMediaUrl(av.cover)
    normalizePrimaryCount(av, 'play', ['danmaku'])
  }

  const live = originalContent.DYNAMIC_TYPE_LIVE_RCMD
  if (isRecord(live)) live.cover = landscapeMediaUrl(live.cover)

  const word = originalContent.DYNAMIC_TYPE_WORD
  if (isRecord(word)) normalizeVoteDescriptions(word, seed)

  for (const branch of Object.values(originalContent)) {
    if (isRecord(branch)) normalizeForwardDecorationCard(branch, seed)
  }
}

function normalizeVideoInfo(record: MockRecord) {
  record.pic = landscapeMediaUrl(record.pic)
  if (typeof record.bvid !== 'string' || !/^BV1[0-9A-Za-z]{9}$/.test(record.bvid)) record.bvid = 'BV1Q541167Qg'

  if (isRecord(record.stat)) {
    normalizeKnownCounters(record.stat, VIDEO_STAT_COUNTER_FIELDS)
    normalizePrimaryCount(record.stat, 'view', ['danmaku', 'reply', 'favorite', 'coin', 'share', 'like'])
  }

  if (Array.isArray(record.hotDanmaku)) {
    const unique = new Map<string, { content: string; count: number }>()
    for (const item of record.hotDanmaku) {
      if (!isRecord(item) || typeof item.content !== 'string') continue
      const content = item.content.trim().replaceAll(/\s+/g, ' ')
      if (!content) continue
      const current = unique.get(content)
      const count = Math.max(0, Math.round(parseCounter(item.count)))
      unique.set(content, { content: current?.content ?? content, count: (current?.count ?? 0) + count })
    }
    record.hotDanmaku = [...unique.values()].sort(
      (left, right) => right.count - left.count || left.content.localeCompare(right.content, 'zh-CN')
    )
  }
}

function normalizeDraw(record: MockRecord) {
  const images = record.image_url
  if (!Array.isArray(images)) return

  record.image_url = normalizeImageEntries(images)
  record.imageLayout = images.length > 1 ? 'grid' : 'auto'
}

function normalizeVideoDynamic(record: MockRecord) {
  record.image_url = landscapeMediaUrl(record.image_url)
  if (Object.hasOwn(record, 'page_length')) record.page_length = Math.min(3, Math.max(1, Math.round(parseCounter(record.page_length))))
  normalizePrimaryCount(record, 'view', ['dianzan', 'pinglun', 'share', 'coin'])
}

function normalizeVideoStaff(record: MockRecord, seed: number) {
  if (!Array.isArray(record.staff)) return

  const usernameMeta = isRecord(record.usernameMeta) ? record.usernameMeta : undefined
  const authorName = typeof usernameMeta?.name === 'string' ? usernameMeta.name.trim() : ''
  const authorId = Number(record.user_shortid)
  const usedNames = new Set(authorName ? [authorName] : [])
  const usedIds = new Set(Number.isSafeInteger(authorId) && authorId > 0 ? [authorId] : [])
  const staff: MockRecord[] = []

  for (const [index, value] of record.staff.entries()) {
    if (!isRecord(value)) continue

    const name = typeof value.name === 'string' ? value.name.trim() : ''
    const mid = Number(value.mid)
    if ((authorId > 0 && mid === authorId) || (authorName && name === authorName)) continue

    let uniqueName = name
    if (!uniqueName || usedNames.has(uniqueName)) {
      for (let offset = 0; offset < VIDEO_STAFF_NAMES.length; offset++) {
        const candidate = VIDEO_STAFF_NAMES[seededInteger(seed, 0x6b1 + index + offset, 0, VIDEO_STAFF_NAMES.length - 1)]!
        if (!usedNames.has(candidate)) {
          uniqueName = candidate
          break
        }
      }
      if (!uniqueName || usedNames.has(uniqueName)) uniqueName = `共创者 ${index + 1}`
      while (usedNames.has(uniqueName)) uniqueName += '·'
    }
    usedNames.add(uniqueName)

    let uniqueId = Number.isSafeInteger(mid) && mid > 0 && !usedIds.has(mid) ? mid : seededInteger(seed, 0x71d + index, 100_000_000, 999_999_999)
    while (usedIds.has(uniqueId)) uniqueId = uniqueId >= 999_999_999 ? 100_000_000 : uniqueId + 1
    usedIds.add(uniqueId)
    staff.push({ ...value, mid: uniqueId, name: uniqueName })
  }

  record.staff = staff
}

function normalizeForward(record: MockRecord, seed: number) {
  const text = isRecord(record.text) ? record.text : undefined
  const hasViewPicture = Array.isArray(text?.nodes) && text.nodes.some((node) => isRecord(node) && node.type === 'viewPicture')
  if (Array.isArray(record.imgList) && hasViewPicture) record.imgList = record.imgList.slice(0, 1).map(landscapeMediaUrl)
  else record.imgList = null
  normalizeOriginalContent(record, seed)
  normalizeForwardDecorationCard(record, seed)
  removeRepeatedForwardText(record, seed)
}

function normalizeArticle(record: MockRecord) {
  record.banner_url = landscapeMediaUrl(record.banner_url)
  const summary = typeof record.summary === 'string' ? record.summary.trim() : ''
  const body = isRecord(record.body) ? record.body : undefined
  if (summary && body && Array.isArray(body.nodes)) {
    const escapedSummary = summary.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(/\s+/g, '\\s+')
    const repeatedSummary = new RegExp(escapedSummary, 'g')
    body.nodes = body.nodes.flatMap((candidate) => {
      if (!isRecord(candidate) || typeof candidate.text !== 'string') return [candidate]
      const text = candidate.text.replaceAll(repeatedSummary, '').replaceAll(/\s+/g, ' ').trim()
      return text ? [{ ...candidate, text }] : []
    })
  }
  if (isRecord(record.stats)) {
    normalizeKnownCounters(record.stats, ARTICLE_COUNTER_FIELDS)
    normalizePrimaryCount(record.stats, 'view', ['like', 'favorite', 'reply', 'share', 'coin', 'dynamic'])
  }
}

function normalizeLive(record: MockRecord, seed: number) {
  record.image_url = landscapeMediaUrl(record.image_url)
  const room = seededInteger(seed, 0x5a1, 100_000_000, 999_999_999)
  record.liveinf = `生活 | 房间号 ${room}`
}

function normalizeWord(record: MockRecord, seed: number) {
  normalizeVoteDescriptions(record, seed)
}

function normalizeBangumi(record: MockRecord) {
  if (isRecord(record.Stat)) {
    for (const [key, value] of Object.entries(record.Stat)) {
      if (typeof value === 'number' && key !== 'vt') record.Stat[key] = normalizeCounter(value)
    }
    normalizePrimaryCount(record.Stat, 'views', ['likes', 'favorite', 'coins', 'danmakus', 'reply', 'share'])
  }

  if (Array.isArray(record.Episodes)) {
    const seenTitles = new Set<string>()
    record.Episodes.forEach((episode, index) => {
      if (!isRecord(episode)) return
      episode.pub_time = EPISODE_DATE_ANCHOR - index * EPISODE_DAY_SECONDS

      const sourceTitle = typeof episode.long_title === 'string' ? episode.long_title.trim().replaceAll(/\s+/g, ' ') : ''
      const episodeNumber = Number.isInteger(episode.episode) && Number(episode.episode) > 0 ? Number(episode.episode) : index + 1
      let title = sourceTitle
      if (!title || seenTitles.has(title)) {
        const suffix = BANGUMI_EPISODE_TITLES[index % BANGUMI_EPISODE_TITLES.length]!
        title = `第 ${episodeNumber} 话：${suffix}`
        let duplicateIndex = 2
        while (seenTitles.has(title)) {
          title = `第 ${episodeNumber} 话（${duplicateIndex}）：${suffix}`
          duplicateIndex++
        }
        episode.long_title = title
      } else if (sourceTitle) {
        episode.long_title = sourceTitle
      }
      seenTitles.add(title)
    })
  }
}

function normalizeUserList(record: MockRecord) {
  const renderOpt = record.renderOpt
  if (!Array.isArray(renderOpt)) return

  const usernames = new Set<string>()
  const normalizedUsers = renderOpt.map((user) => {
    if (!isRecord(user)) return user
    let username = typeof user.username === 'string' ? user.username.trim() : ''
    if (!username || usernames.has(username)) {
      const candidate = USERLIST_NAMES.find((name) => !usernames.has(name))
      username = candidate ?? `创作者 ${usernames.size + 1}`
      while (usernames.has(username)) username = `创作者 ${usernames.size + 1}`
      user.username = username
    }
    usernames.add(username)
    normalizeKnownCounters(user, new Set(['fans', 'total_favorited', 'following_count']))
    return user
  })
  record.renderOpt = normalizedUsers
}

/**
 * 对首页展示用的 B 站模板 mock 做语义归一化，返回深拷贝且不依赖主 mock 生成器。
 * `seed` 确定投票人数、直播间号和动态富文本节点类型，使相同输入保持稳定。
 */
export function normalizeBilibiliHomeMock<T>(route: string, data: T, seed = 0): T {
  const normalized = structuredClone(data)
  if (!BILIBILI_HOME_MOCK_ROUTES.has(route) || !isRecord(normalized)) return normalized

  if (route === 'bilibili/videoInfo') {
    normalizeVideoInfo(normalized)
    return normalized as T
  }

  if (route === 'bilibili/bangumi') {
    normalizeBangumi(normalized)
    return normalized as T
  }

  if (route === 'bilibili/userlist') {
    normalizeUserList(normalized)
    return normalized as T
  }

  normalizeDynamicCounters(normalized)
  normalizeDynamicRichText(normalized, seed, route)
  normalizeDynamicEngagement(normalized)
  normalizeCreatorLikeTotal(normalized)

  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_DRAW') normalizeDraw(normalized)
  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_AV') {
    normalizeVideoDynamic(normalized)
    normalizeVideoStaff(normalized, seed)
  }
  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE') normalizeArticle(normalized)
  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_FORWARD') normalizeForward(normalized, seed)
  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD') normalizeLive(normalized, seed)
  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_WORD') normalizeWord(normalized, seed)

  return normalized as T
}
