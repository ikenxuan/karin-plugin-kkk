import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Faker, en, zh_CN } from '@faker-js/faker'
import Ajv from 'ajv'
import { generate, type JsonSchema as FakerSchema } from 'json-schema-faker'
import { createGenerator, type Definition, ts } from 'ts-json-schema-generator'

import corePackage from '../../core/package.json'
import { buildHelpList, buildHelpMenu } from '../../core/src/apps/help-menu'
import { KTR_TEMPLATE_ROUTES } from '../lib/home-data'
import { normalizeBilibiliHomeMock } from './home-template-mocks-bilibili'
import { normalizeDouyinHomeMock } from './home-template-mocks-douyin'

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(CURRENT_DIR, '../../..')
const KTR_TEMPLATE_ROOT = path.join(REPO_ROOT, 'packages/core/ktr/template')
const CORE_TSCONFIG = path.join(REPO_ROOT, 'packages/core/tsconfig.json')
const DEFAULT_SEED = 20261211
const MOCK_TIMESTAMP_SECONDS = Math.floor(Date.UTC(2026, 11, 10, 12) / 1000)

type JsonSchema = Definition
type SchemaValue = JsonSchema | boolean | undefined
type TemplateFixture = { data: Record<string, unknown> }

const validator = new Ajv({ strict: false, allErrors: true })
const schemaCache = new Map<string, Promise<JsonSchema>>()
const fixtureCache = new Map<string, Promise<TemplateFixture>>()

/** Only visual density needs hand-tuning; object fields always come from the template's current Data type. */
const DISPLAY_ARRAY_LENGTHS: Record<string, number> = {
  comments: 4,
  commentsdata: 4,
  replycomment: 2,
  replies: 2,
  renderopt: 4,
  images: 3,
  imageurl: 4,
  imagelist: 4,
  commentimages: 2,
  episodes: 5,
  items: 4,
  list: 4,
  nodes: 2,
  dates: 30,
  trend: 30,
  values: 30,
  weekday: 7,
  hourly: 24,
  topgroups: 5,
  topusers: 5,
  topvideos: 5,
  metrics: 4,
  buckets: 4,
  sizebuckets: 4,
  silencebuckets: 4,
  groupactivity: 4,
  xlabels: 4,
  ylabels: 4,
  platformdata: 4,
  worktypes: 8,
  series: 4
}

const HOME_TEMPLATE_CONTEXT: Record<string, unknown> = {
  scale: 1,
  theme: { mode: 'dark' },
  version: {
    plugin: 'karin-plugin',
    pluginName: 'kkk',
    pluginVersion: corePackage.version,
    releaseType: 'Stable',
    poweredBy: 'Karin',
    frameworkVersion: '1.18.0'
  },
  ambientCover: { coverOpacity: 0.24, overlayEdgeOpacity: 0.28, overlayMiddleOpacity: 0.1 }
}

const TEXT_BANKS: Record<string, string[]> = {
  title: ['把日常，收进一页', '窗边新绿，刚好遇见春天', '这一刻，值得慢慢看', '沿着光，发现生活的小变化'],
  nickname: ['晚风造物局', '山茶同学', '星河漫游者', '纸飞机工作室', '晴天收集者'],
  username: ['晚风造物局', '山茶同学', '星河漫游者', '纸飞机工作室', '晴天收集者'],
  uname: ['晚风造物局', '山茶同学', '星河漫游者', '纸飞机工作室', '晴天收集者'],
  comment: [
    '这个细节也太用心了，先收藏起来。',
    '光线和颜色都很舒服，像把春天搬回家。',
    '看完就想试试，步骤讲得很清楚。',
    '原来还可以这样布置，学到了！'
  ],
  message: [
    '这个细节也太用心了，先收藏起来。',
    '光线和颜色都很舒服，像把春天搬回家。',
    '看完就想试试，步骤讲得很清楚。',
    '原来还可以这样布置，学到了！'
  ],
  description: [
    '整理好每一处细节，让喜欢的内容一眼就能看见。',
    '从一束自然光开始，记录日常里新鲜的小变化。',
    '收藏这份灵感清单，下次也试着慢慢完成。'
  ],
  desc: [
    '整理好每一处细节，让喜欢的内容一眼就能看见。',
    '从一束自然光开始，记录日常里新鲜的小变化。',
    '收藏这份灵感清单，下次也试着慢慢完成。'
  ],
  text: [
    '把安静的周末留给窗台上的新叶，也留给慢下来的自己。',
    '阳光刚好落在桌边，生活的小变化也值得认真记录。',
    '从喜欢的一角开始，让每一天都有一点新的灵感。'
  ],
  content: [
    '把安静的周末留给窗台上的新叶，也留给慢下来的自己。',
    '阳光刚好落在桌边，生活的小变化也值得认真记录。',
    '从喜欢的一角开始，让每一天都有一点新的灵感。'
  ],
  label: ['本周精选', '生活记录', '自然灵感', '热门内容'],
  role_title: ['共同创作', '影像记录', '灵感搭档'],
  ip_label: ['浙江', '江苏', '上海', '广东', '四川'],
  location: ['杭州', '苏州', '上海', '成都', '广州'],
  ip_location: ['杭州', '苏州', '上海', '成都', '广州']
}

const HOME_HELP_SETTINGS = {
  platforms: { douyin: true, bilibili: true, kuaishou: true, xiaohongshu: true },
  pushPermissions: { douyin: 'all', bilibili: 'all' }
} as const

const STATISTIC_RANGES = {
  groupSize: ['1–10人', '11–50人', '51–100人', '100人以上'],
  silence: ['1–7天', '8–30天', '31–90天', '90天以上'],
  parseCount: ['1–10次', '11–50次', '51–100次', '100次以上'],
  duration: [
    { label: '0–1s', upper: '≤1s' },
    { label: '1–3s', upper: '≤3s' },
    { label: '3–5s', upper: '≤5s' },
    { label: '5–10s', upper: '≤10s' }
  ]
} as const

function createFaker(seed: number) {
  const faker = new Faker({ locale: [zh_CN, en] })
  faker.seed(seed)
  return faker
}

function getTemplateTypeFile(route: string) {
  if (!KTR_TEMPLATE_ROUTES.some((template) => template.route === route)) throw new Error(`未知首页模板路由：${route}`)
  const file = path.resolve(KTR_TEMPLATE_ROOT, route, 'components/types.ts')
  if (!file.startsWith(`${KTR_TEMPLATE_ROOT}${path.sep}`)) throw new Error(`无效首页模板路由：${route}`)
  if (!ts.sys.fileExists(file)) throw new Error(`首页模板 ${route} 缺少类型文件：${file}`)
  return file
}

function findDataTypeName(file: string) {
  const source = ts.createSourceFile(file, ts.sys.readFile(file) ?? '', ts.ScriptTarget.Latest, true)
  const candidates = source.statements.flatMap((statement) => {
    const isDataType =
      (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) && statement.name.text.endsWith('Data')
    const isExported =
      ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
    return isDataType && isExported ? [statement.name.text] : []
  })

  if (candidates.length !== 1) {
    throw new Error(`首页模板类型文件 ${file} 必须恰好导出一个名称以 Data 结尾的接口/类型，实际找到 ${candidates.length} 个`)
  }
  return candidates[0]!
}

function createDataSchema(route: string): JsonSchema {
  const file = getTemplateTypeFile(route)
  const typeName = findDataTypeName(file)
  const schemaGenerator = createGenerator({
    path: file,
    tsconfig: CORE_TSCONFIG,
    type: typeName,
    expose: 'all',
    topRef: false,
    encodeRefs: false,
    skipTypeCheck: true
  })
  return schemaGenerator.createSchema(typeName) as JsonSchema
}

function hashSeed(value: string) {
  let hash = DEFAULT_SEED
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return hash >>> 0
}

function getDynamicTypeLabel(route: string) {
  const labels: Record<string, string> = {
    'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE': '专栏动态解析',
    'bilibili/dynamic/DYNAMIC_TYPE_AV': '视频动态解析',
    'bilibili/dynamic/DYNAMIC_TYPE_DRAW': '图文动态解析',
    'bilibili/dynamic/DYNAMIC_TYPE_FORWARD': '转发动态解析',
    'bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD': '直播动态解析',
    'bilibili/dynamic/DYNAMIC_TYPE_WORD': '纯文动态解析'
  }
  return labels[route] ?? KTR_TEMPLATE_ROUTES.find((template) => template.route === route)?.label ?? '内容预览'
}

function getStatisticsLabel(key: string, pathParts: string[], itemIndex = 0) {
  const parents = pathParts.map(normalizeKey)
  const bucketIndex = Number(pathParts.at(-1)) || itemIndex
  if (parents.includes('sizebuckets') || parents.includes('groupactivity')) return STATISTIC_RANGES.groupSize[bucketIndex % 4]
  if (parents.includes('silencebuckets')) return STATISTIC_RANGES.silence[bucketIndex % 4]
  if (parents.includes('xlabels')) return STATISTIC_RANGES.groupSize[bucketIndex % 4]
  if (parents.includes('ylabels')) return STATISTIC_RANGES.parseCount[bucketIndex % 4]
  if (parents.includes('metrics')) return STATISTIC_RANGES.duration[bucketIndex % 4][key === 'upper' ? 'upper' : 'label']
  return undefined
}

function schemaObject(schema: SchemaValue): JsonSchema {
  return typeof schema === 'object' && schema !== null ? schema : {}
}

function normalizeKey(key: string) {
  return key.toLowerCase().replaceAll(/[_\s-]/g, '')
}

function resolveReference(schema: SchemaValue, root: JsonSchema): JsonSchema {
  let current = schemaObject(schema)
  const visited = new Set<string>()
  while (typeof current.$ref === 'string' && current.$ref.startsWith('#/definitions/')) {
    const ref = decodeURIComponent(current.$ref.slice('#/definitions/'.length))
    if (visited.has(ref)) break
    visited.add(ref)
    current = schemaObject(root.definitions?.[ref])
  }
  return current
}

function applyDisplayRules(schema: JsonSchema) {
  // Keep rich text finite without replacing its Data interface with a second hand-written shape.
  // The selected leaf variants are still derived and generated from the real shared node types.
  const richNodes = schemaObject(schema.definitions?.RichTextNode)
  const inlineNodes = schemaObject(schema.definitions?.RichTextInlineNode)
  const readableLeaves = inlineNodes.anyOf?.filter((branch) => {
    const type = schemaObject(resolveReference(branch, schema).properties?.type).const
    return type === 'text' || type === 'mention' || type === 'topic' || type === 'searchKeyword'
  })
  if (richNodes.anyOf && readableLeaves?.length) richNodes.anyOf = readableLeaves

  const visit = (node: SchemaValue, key = '', parentDescription = '') => {
    if (!node || typeof node !== 'object') return
    if ((node.type === 'number' || node.type === 'integer') && node.const === undefined && !node.enum) {
      node.minimum ??= 0
      node.maximum ??= Math.max(1000, node.minimum)
      node.multipleOf ??= 1
    }
    if (node.type === 'array' && !Array.isArray(node.items)) {
      const keyName = normalizeKey(key)
      const length =
        keyName === 'values' && /24.*小时/.test(`${node.description} ${parentDescription}`) ? 24 : DISPLAY_ARRAY_LENGTHS[keyName]
      const displayLength = Math.min(node.maxItems ?? Infinity, Math.max(node.minItems ?? 0, length ?? 3))
      node.minItems = displayLength
      node.maxItems = displayLength
    }
    for (const [property, child] of Object.entries(node.properties ?? {})) {
      visit(child, property, node.description)
    }
    if (Array.isArray(node.items)) node.items.forEach((item) => visit(item, key))
    else if (node.items) visit(node.items, key, parentDescription)
    for (const definition of Object.values(node.definitions ?? {})) visit(definition)
    for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
      for (const branch of node[keyword as 'allOf' | 'anyOf' | 'oneOf'] ?? []) visit(branch, key, parentDescription)
    }
  }
  visit(schema)
  return schema
}

function pickText(faker: Faker, key: string) {
  const normalized = normalizeKey(key)
  const bank = TEXT_BANKS[normalized]
  if (bank) return faker.helpers.arrayElement(bank)
  if (/^(?:user)?name$|nickname|username|uname|author|creator/.test(normalized)) return faker.person.fullName()
  if (/title|caption|headline/.test(normalized)) return faker.helpers.arrayElement(TEXT_BANKS.title!)
  if (/comment|message|reply/.test(normalized)) return faker.helpers.arrayElement(TEXT_BANKS.comment!)
  if (/suggestword|searchword/.test(normalized)) return faker.helpers.arrayElement(TEXT_BANKS.title!)
  if (/description|summary|intro|content|markdown|text|detail/.test(normalized)) return faker.helpers.arrayElement(TEXT_BANKS.text!)
  if (/label|location|region|area/.test(normalized)) return faker.helpers.arrayElement(TEXT_BANKS.label!)
  return faker.word.words({ count: { min: 2, max: 4 } })
}

function getMediaUrl(faker: Faker, route: string, key: string, description: string, parent: Record<string, unknown>, pathParts: string[]) {
  const isArrayItem = /^\d+$/.test(key)
  const normalized = normalizeKey(isArrayItem ? (pathParts.at(-1) ?? key) : key)
  const avatar = /avatar|avater|face|userimage|portrait/.test(normalized) || /头像/.test(description)
  const qr = /qrcode/.test(normalized)
  const semanticField = /layout|mode|count|length|size|status|type|version|resolution|ratio/.test(normalized)
  const mediaField =
    /image|img|picture|photo|cover|poster|pic|thumb|sticker|logo|frame|origin|resize|markdownurl|banner/.test(normalized) && !semanticField
  const mediaDescription = !semanticField && /图片|封面|头像|表情包链接/.test(description)
  const genericMedia =
    /^(?:url|src|sameurl)$/.test(normalized) && (parent.type === 'image' || pathParts.some((part) => /image|picture|photo/i.test(part)))
  if (!avatar && !qr && !mediaField && !mediaDescription && !genericMedia) return undefined
  const width = qr ? 1024 : avatar ? 128 : /landscape|wide/.test(normalized) ? 1600 : 1080
  const height = qr ? 1024 : avatar ? 128 : /landscape|wide/.test(normalized) ? 1000 : 1600
  const slug = `${route.replaceAll('/', '-')}-${pathParts.join('-')}-${key}-${faker.string.alphanumeric({ length: 6, casing: 'lower' })}`
  return `https://skeleton.invalid/${width}/${height}/${slug}`
}

function currentSchema(schema: SchemaValue, value: unknown, root: JsonSchema): JsonSchema {
  let result = resolveReference(schema, root)
  for (const keyword of ['oneOf', 'anyOf']) {
    const branches = result[keyword as 'oneOf' | 'anyOf']
    if (!branches?.length) continue
    const matching = branches.find((branch) => {
      const resolved = resolveReference(branch, root)
      if (resolved.enum && !resolved.enum.some((candidate) => candidate === value)) return false
      if (resolved.const !== undefined && resolved.const !== value) return false
      if (resolved.type === 'null') return value === null
      if (resolved.type === 'array') return Array.isArray(value)
      if (resolved.type === 'object') return typeof value === 'object' && value !== null && !Array.isArray(value)
      if (resolved.type === 'integer' || resolved.type === 'number') return typeof value === 'number'
      if (resolved.type === 'string') return typeof value === 'string'
      if (resolved.type === 'boolean') return typeof value === 'boolean'
      return true
    })
    if (matching) result = currentSchema(matching, value, root)
  }
  return result
}

function enrichValue(
  value: unknown,
  schema: SchemaValue,
  key: string,
  parent: Record<string, unknown>,
  pathParts: string[],
  route: string,
  faker: Faker,
  root: JsonSchema
): unknown {
  const resolved = currentSchema(schema, value, root)
  const valuePath = [...pathParts, key]
  const keyName = normalizeKey(/^\d+$/.test(key) ? (pathParts.at(-1) ?? key) : key)
  const description = resolved.description ?? ''

  if (typeof value === 'string') {
    if (resolved.enum || resolved.const !== undefined || resolved.pattern || resolved.format) return value
    if (keyName === 'dynamictype') return getDynamicTypeLabel(route)
    if (keyName === 'durationtext') {
      const seconds = faker.number.int({ min: 38, max: 589 })
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
    }
    if (keyName === 'name' && pathParts.some((part) => normalizeKey(part) === 'resolution')) return `${Number(parent.height) || 1080}P`
    if (keyName === 'imagelayout') return 'auto'
    if (keyName === 'worktype') return faker.helpers.arrayElement(['video', 'gallery', 'collection', 'article', 'live', 'dynamic'])
    if (/^(?:actors|staff|subtitle|badge|longtitle)$/.test(keyName) && route === 'bilibili/bangumi') {
      if (keyName === 'actors') return '夏目贵志：神谷浩史\n猫咪老师：井上和彦'
      if (keyName === 'staff') return '导演：大森贵弘\n动画制作：朱夏'
      if (keyName === 'subtitle') return '全 12 话 · 已完结'
      if (keyName === 'badge' || keyName === 'longtitle') return keyName === 'badge' ? '正片' : pickText(faker, 'title')
    }
    if (keyName === 'label' || keyName === 'upper' || keyName === 'xlabels' || keyName === 'ylabels') {
      const statisticLabel = getStatisticsLabel(keyName, pathParts, Number(key) || 0)
      if (statisticLabel) return statisticLabel
    }
    const mediaUrl = getMediaUrl(faker, route, key, description, parent, pathParts)
    if (mediaUrl) return mediaUrl
    if (/color/.test(keyName) || /颜色/.test(description)) return faker.color.rgb()
    if (/date|日期/.test(`${keyName} ${description}`) && !/update/.test(keyName)) {
      const index = Number(pathParts.findLast((part) => /^\d+$/.test(part)) ?? (/^\d+$/.test(key) ? key : 0))
      return new Date(Date.UTC(2026, 10, 5 + index)).toISOString().slice(0, 10)
    }
    if (/time|timestamp|generatedat|snapshotat/.test(keyName) && !/timeout|uptime|runtime|duration/.test(keyName)) {
      const date = new Date(Date.UTC(2026, 11, 10, 10, 30) + faker.number.int({ min: 0, max: 43_200_000 }))
      if (keyName === 'buildtime')
        return date
          .toISOString()
          .slice(0, 16)
          .replace(/^(\d{4})-(\d{2})-(\d{2})T/, '$1年$2月$3日 ')
      return date.toISOString().slice(0, 16).replace('T', ' ')
    }
    if (/url|link|href/.test(keyName) || /链接|网址/.test(description)) return 'https://example.invalid/preview'
    if (/version/.test(keyName)) return corePackage.version
    if (/id$|抖音号|快手号|^uid$/.test(keyName)) return faker.string.numeric(9)
    if (/name|nickname|username|uname|author|creator/.test(keyName)) return pickText(faker, 'nickname')
    if (
      /(?:count|number|num|total|amount|digg|like|view|play|share|coin|favorite|reply|danmaku|fans|follow|dianzan|pinglun|shouchang|获赞|关注|粉丝)$/.test(
        keyName
      ) ||
      /数[量目]?$/.test(description)
    ) {
      return String(faker.number.int({ min: 18, max: 98_000 }))
    }
    if (/title|caption|headline|description|summary|comment|message|markdown|^desc$|^text$|content|^label$/.test(keyName)) {
      return pickText(faker, key)
    }
    if (/iplabel|iplocation|location|region/.test(keyName)) return faker.helpers.arrayElement(TEXT_BANKS.location!)
    if (/fontsize/.test(keyName)) return '1em'
    return pickText(faker, keyName)
  }

  if (typeof value === 'number') {
    if (resolved.enum || resolved.const !== undefined) return value
    if (keyName === 'vipstatus' || keyName === 'isfollow' || keyName === 'isnew' || keyName === 'labeltype') {
      return faker.number.int({ min: 0, max: 1 })
    }
    if (keyName === 'maxdepth') return 3
    if (/id$/.test(keyName)) return faker.number.int({ min: 100_000_000, max: 999_999_999 })
    if (/createtime|ctime|timestamp|pubtime/.test(keyName))
      return /毫秒/.test(description) ? MOCK_TIMESTAMP_SECONDS * 1000 : MOCK_TIMESTAMP_SECONDS
    if (/fps/.test(keyName)) return 60
    if (/相对图片/.test(description)) return /^(?:x|y)$/.test(keyName) ? 0.15 : /width/.test(keyName) ? 0.5 : 0.1
    if (/^(?:opacity|scale)$/.test(keyName)) return 1
    if (keyName === 'rotation') return faker.number.int({ min: -8, max: 8 })
    if (keyName === 'fontsize') return 40
    if (keyName === 'fontweight') return 600
    if (keyName === 'width') return 1080
    if (keyName === 'height') return 1600
    if (/count|digg|like|view|play|share|coin|favorite|reply|danmaku|fans|follow|readtime|duration|total/.test(keyName)) {
      const milliseconds = /毫秒/.test(description) || keyName.endsWith('ms')
      const min = /duration/.test(keyName) ? (milliseconds ? 30_000 : 30) : /readtime/.test(keyName) ? 2 : 18
      const max = /duration/.test(keyName) ? (milliseconds ? 180_000 : 180) : /readtime/.test(keyName) ? 8 : 98_000
      return faker.number.int({ min, max })
    }
    return value
  }

  if (Array.isArray(value)) {
    const itemSchema = resolved.items ?? {}
    const items = value.map((item, index) =>
      enrichValue(item, Array.isArray(itemSchema) ? itemSchema[index] : itemSchema, String(index), parent, valuePath, route, faker, root)
    )
    if (keyName === 'box' && items.every((item) => typeof item === 'number')) return items.sort((a, b) => a - b)
    if (keyName === 'cells' && Array.isArray(parent.xLabels) && Array.isArray(parent.yLabels)) {
      const xCount = Math.max(1, parent.xLabels.length)
      const yCount = Math.max(1, parent.yLabels.length)
      return items.map((cell, index) =>
        Array.isArray(cell) && cell.length === 3
          ? [index % xCount, Math.floor(index / xCount) % yCount, Math.max(1, Number(cell[2]))]
          : cell
      )
    }
    return items
  }

  if (typeof value === 'object' && value !== null) {
    const objectValue = value as Record<string, unknown>
    const properties = resolved.properties ?? {}
    for (const [property, propertyValue] of Object.entries(objectValue)) {
      const propertySchema = properties[property] ?? {}
      objectValue[property] = enrichValue(propertyValue, propertySchema, property, objectValue, valuePath, route, faker, root)
    }
    if (objectValue.version === 1 && Object.hasOwn(properties, 'platform')) objectValue.platform = route.split('/')[0]
    if (typeof objectValue.markdown === 'string' && !schemaObject(properties.markdown).const) {
      const images = objectValue.images as Array<{ markdown_url?: string }> | undefined
      const image = images?.[0]?.markdown_url
      objectValue.markdown = `# ${objectValue.title ?? pickText(faker, 'title')}\n\n${pickText(faker, 'text')}\n\n${image ? `![窗边灵感](${image})\n\n` : ''}## 留一点时间给喜欢的事\n\n${pickText(faker, 'description')}`
    }
    if (Array.isArray(objectValue.cells) && typeof objectValue.max === 'number') {
      objectValue.max = Math.max(1, ...objectValue.cells.map((cell) => (Array.isArray(cell) ? Number(cell[2]) : 0)))
    }
    return objectValue
  }

  return value
}

function normalizeRichText(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  if ('version' in value && value.version === 1 && 'nodes' in value && Array.isArray(value.nodes)) {
    const document = value as { version: number; platform?: string; nodes: Array<Record<string, unknown>> }
    const seen = new Set<string>()
    return {
      ...document,
      nodes: document.nodes.flatMap((node) => {
        const text = typeof node.text === 'string' ? node.text : typeof node.name === 'string' ? node.name : ''
        const key = text.trim().replaceAll(/\s+/g, ' ')
        if (!key || seen.has(key)) return []
        seen.add(key)
        return [{ type: 'text', text }]
      })
    }
  }
  if (Array.isArray(value)) return value.map(normalizeRichText)
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, normalizeRichText(child)]))
}

function alignBooleanFlags(images: unknown, flags: unknown) {
  if (!Array.isArray(images) || images.length === 0 || !Array.isArray(flags)) return flags
  return Array.from({ length: images.length }, (_, index) => flags[index] ?? false)
}

function normalizeHomeTemplateMock(route: string, data: Record<string, unknown>, seed: number) {
  const normalized = normalizeRichText(data) as Record<string, unknown>
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }

    const record = value as Record<string, unknown>
    const cooperation = record.cooperation_info
    if (cooperation && typeof cooperation === 'object') {
      const info = cooperation as Record<string, unknown>
      if (Array.isArray(info.co_creators)) info.co_creator_nums = info.co_creators.length
    }

    const imageList = record.image_list
    if (imageList && typeof imageList === 'object') {
      const images = (imageList as Record<string, unknown>).images
      if (Array.isArray(images)) (imageList as Record<string, unknown>).total_count = images.length
    }

    if (route === 'douyin/comment' && Array.isArray(record.commentimages)) {
      record.commentImageLivePhotos = alignBooleanFlags(record.commentimages, record.commentImageLivePhotos)
    }
    if (route === 'douyin/comment' && Array.isArray(record.image_list)) {
      record.imageLivePhotos = alignBooleanFlags(record.image_list, record.imageLivePhotos)
    }

    if (route === 'douyin/comment' && Array.isArray(record.replyComment)) {
      let parentId = String(record.cid ?? '0')
      let parentName = String(record.nickname ?? '创作者')
      for (const reply of record.replyComment) {
        if (!reply || typeof reply !== 'object') continue
        const replyData = reply as Record<string, unknown>
        replyData.reply_to_reply_id = parentId
        replyData.reply_to_username = parentName
        parentId = String(replyData.cid ?? parentId)
        parentName = String(replyData.nickname ?? parentName)
      }
    }

    for (const child of Object.values(record)) visit(child)
  }
  visit(normalized)

  if (route === 'bilibili/dynamic/DYNAMIC_TYPE_FORWARD') {
    const content = normalized.original_content as Record<string, unknown> | undefined
    if (content) {
      const branches = Object.keys(content)
      const branch = branches[Math.abs(seed) % Math.max(branches.length, 1)]
      for (const key of branches) if (key !== branch) delete content[key]
    }
  }

  if (route === 'douyin/mix') {
    const episodes = normalized.episodes as Array<Record<string, unknown>> | undefined
    if (episodes?.length) {
      episodes.forEach((episode, index) => (episode.episode = episodes.length - index))
      normalized.updated_to_episode = episodes.length
      normalized.total_episode = episodes.length
      normalized.posterPage = 1
      normalized.posterPageSize = Math.max(15, episodes.length)
    }
  }

  if (route === 'xiaohongshu/noteInfo') {
    const imageUrl = normalized.image_url
    if (typeof imageUrl === 'string') {
      if (normalized.is_video) normalized.image_list = [imageUrl]
      else {
        const images = Array.isArray(normalized.image_list) ? normalized.image_list : []
        normalized.image_list = images.length > 0 ? [imageUrl, ...images.slice(1)] : [imageUrl]
      }
    }
  }

  if (route === 'douyin/comment') {
    normalized.VideoSize = '18.6'
    normalized.VideoFPS = 60
    normalized.ImageLength = 6
    normalized.Resolution = normalized.Type === '视频' ? '1080P' : null
    normalized.suggestWrod = ['周末去哪儿', '生活记录', '今日份灵感']
    normalized.maxDepth = 3
  }

  if (route === 'douyin/live') {
    normalized.partition_title = '生活分享'
    normalized.room_id = '8123456789'
    normalized.user_count_str = `${normalized.online_viewers} 人正在看`
    normalized.resolution = '1080P'
    normalized.signature = '记录生活里的灵感，也分享每一个认真创作的瞬间。'
    normalized.city = '杭州'
  }

  if (route === 'bilibili/bangumi') {
    const episodes = normalized.Episodes as Array<Record<string, unknown>> | undefined
    if (episodes?.length) {
      episodes.forEach((episode, index) => {
        episode.episode = episodes.length - index
        episode.long_title = pickText(createFaker(seed + index), 'title')
        episode.badge = index === 0 ? '更新中' : '正片'
        const badgeInfo = episode.badge_info as Record<string, unknown> | undefined
        if (badgeInfo) {
          badgeInfo.text = String(episode.badge)
          badgeInfo.bg_color = '#FB7299'
          badgeInfo.bg_color_night = '#C94F76'
        }
      })
      normalized.length = episodes.length
      const latest = episodes[0]!
      normalized.newEP = {
        desc: `更新至第${episodes.length}话`,
        id: Number(latest.episode),
        is_new: 1,
        title: String(latest.long_title)
      }
      normalized.Stat = {
        ...(normalized.Stat as Record<string, unknown>),
        follow_text: '12.8万追番'
      }
    }

    normalized.Actors = '夏目贵志：神谷浩史\n猫咪老师：井上和彦'
    normalized.Evaluate = '温柔细腻的故事，在平凡日常中写下人与妖怪之间的相遇与告别。'
    normalized.Styles = ['奇幻', '治愈', '日常']
    normalized.subtitle = `全 ${episodes?.length ?? 12} 话 · 已完结`
    normalized.Staff = '导演：大森贵弘\n动画制作：朱夏'
    normalized.Copyright = 'dujia'
    normalized.timeoutSeconds = 120
    normalized.posterPage = 1
    normalized.posterPageSize = 15
    const upInfo = normalized.UPInfo as Record<string, unknown> | undefined
    if (upInfo) {
      upInfo.is_follow = 1
      upInfo.theme_type = 0
      upInfo.verify_type = 0
      upInfo.vip_status = 1
      upInfo.vip_type = 1
      const vipLabel = upInfo.vip_label as Record<string, unknown> | undefined
      if (vipLabel) vipLabel.text = '年度大会员'
    }
  }

  if (route === 'douyin/mix') {
    const episodes = normalized.episodes as Array<Record<string, unknown>> | undefined
    if (normalized.kind === 'collection') normalized.desc = ''
    else normalized.desc = '一段关于重逢与成长的故事，正在慢慢展开。'
    if (episodes?.length) {
      episodes.forEach((episode) => (episode.title = pickText(createFaker(seed + Number(episode.episode)), 'title')))
    }
  }

  if (route === 'douyin/favorite-list') {
    normalized.author_douyin_id = '928374651'
    normalized.liker_douyin_id = '135792468'
  }

  return normalized
}

function createHomeHelpData() {
  const menu = buildHelpMenu('master', HOME_HELP_SETTINGS)
  return { title: 'KKK插件帮助页面', role: 'master', menu, list: buildHelpList(menu) }
}

export function getHomeTemplateContext() {
  return structuredClone(HOME_TEMPLATE_CONTEXT)
}

export function getHomeTemplateSchema(route: string): Promise<JsonSchema> {
  let pending = schemaCache.get(route)
  if (!pending) {
    pending = Promise.resolve().then(() => createDataSchema(route))
    schemaCache.set(route, pending)
    void pending.catch(() => schemaCache.delete(route))
  }
  return pending
}

export function generateHomeTemplateMock(route: string, seed = hashSeed(route)) {
  const key = `${route}:${seed}`
  let pending = fixtureCache.get(key)
  if (!pending) {
    pending = (async () => {
      const sourceSchema = await getHomeTemplateSchema(route)
      const schema = applyDisplayRules(structuredClone(sourceSchema))
      const faker = createFaker(seed)
      let enriched: Record<string, unknown>

      if (route === 'other/help') enriched = createHomeHelpData()
      else if (route === 'other/live-photo-tip') enriched = {}
      else {
        const data = await generate(schema as FakerSchema, {
          seed,
          maxDepth: 20,
          maxDefaultItems: 3,
          optionalsProbability: 1,
          alwaysFakeOptionals: true,
          extensions: { faker }
        })
        if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new Error(`首页模板 ${route} 未生成对象数据`)
        enriched = enrichValue(data, schema, '', {}, [], route, faker, schema) as Record<string, unknown>
      }

      const normalized = normalizeHomeTemplateMock(route, enriched, seed)
      const platformNormalized = normalizeBilibiliHomeMock(route, normalized, seed)
      const finalData = normalizeDouyinHomeMock(route, platformNormalized, seed)
      const validate = validator.compile(sourceSchema)
      if (!validate(finalData)) throw new Error(`首页模板 ${route} 的自动数据不符合 Data 类型：${validator.errorsText(validate.errors)}`)
      return { data: finalData }
    })()
    fixtureCache.set(key, pending)
    void pending.catch(() => fixtureCache.delete(key))
  }
  return pending.then(({ data }) => structuredClone(data))
}

export async function generateHomeTemplateFixtures() {
  const fixtures = Object.fromEntries(
    await Promise.all(KTR_TEMPLATE_ROUTES.map(async ({ route }) => [route, { data: await generateHomeTemplateMock(route) }] as const))
  ) as Record<string, TemplateFixture>
  return fixtures
}
