import { createHash, randomBytes } from 'node:crypto'
import { constants, createReadStream, createWriteStream, lstatSync, fstatSync, openSync, closeSync, readSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import type { RichTextEmojiDefinition } from '@kkk/richtext'

import { extractDouyinEmojiArchive } from './zip'

const FORMAT = 'kkk-douyin-comment-emoji-v1'
const INDEX_LIMIT = 1024 * 1024
const PNG_LIMIT = 1024 * 1024
const ZIP_LIMIT = 32 * 1024 * 1024
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
/** 官方文件扩展名都可能是png，但内容包含WebP；以真实文件头决定data协议。 */
const imageType = (bytes: Buffer): 'png' | 'webp' | undefined =>
  bytes.subarray(0, 8).equals(PNG_MAGIC)
    ? 'png'
    : bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
      ? 'webp'
      : undefined
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const validName = (value: unknown): value is string => typeof value === 'string' && /^\[[^\]\r\n\0[]{1,96}\]$/.test(value)
const validRelative = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 240 &&
  !value.includes('\\') &&
  !value.includes('\0') &&
  value.split('/').every((part) => /^[\p{L}\p{N}_.-]+$/u.test(part) && part !== '.' && part !== '..') &&
  value.endsWith('.png')
const inside = (parent: string, path: string): boolean => path.startsWith(parent + sep)
const assertDirectory = (directory: string): void => {
  const stats = lstatSync(directory)
  if (!stats.isDirectory() || stats.isSymbolicLink() || realpathSync(directory) !== resolve(directory))
    throw new Error('Unsafe emoji data directory')
}
const safeFile = (directory: string, name: string, limit: number): string => {
  const path = join(directory, name)
  if (!inside(directory, path) || realpathSync(path) !== path) throw new Error('Unsafe emoji file path')
  const stats = lstatSync(path)
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size < 1 || stats.size > limit) throw new Error('Invalid emoji file size')
  return path
}
const readBoundedFile = (directory: string, name: string, limit: number): Buffer => {
  const path = safeFile(directory, name, limit)
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stats = fstatSync(descriptor)
    if (!stats.isFile() || stats.size < 1 || stats.size > limit) throw new Error('Invalid emoji open file size')
    const bytes = Buffer.alloc(stats.size)
    let position = 0
    while (position < bytes.length) {
      const count = readSync(descriptor, bytes, position, bytes.length - position, position)
      if (!count) throw new Error('Truncated emoji file')
      position += count
    }
    if (fstatSync(descriptor).size !== bytes.length) throw new Error('Emoji file changed during read')
    return bytes
  } finally {
    closeSync(descriptor)
  }
}
const readSmallJson = (directory: string, name: string, limit = INDEX_LIMIT): unknown =>
  JSON.parse(readBoundedFile(directory, name, limit).toString('utf8'))
export interface DouyinEmojiResourceMetadata {
  md5: string
  url: string
}
interface EmojiFile {
  path: string
  bytes: number
  sha256: string
}
interface EmojiIndex {
  format: typeof FORMAT
  md5: string
  items: Array<{ name: string; file: string }>
  files: EmojiFile[]
}
export interface DouyinEmojiResourceSyncResult {
  status: 'updated' | 'current' | 'fallback'
  activeDirectory: string
  count: number
  md5: string
}
export interface DouyinEmojiResourceSyncOptions {
  dataDirectory: string
  /** 离线验收的公开边界；生产默认使用独立无Cookie SDK资源元信息。 */
  requestMeta?: () => Promise<unknown>
  /** 提供已校验来源的磁盘ZIP用于安装/验收，仍需流式MD5校验，不读取整包。 */
  archivePath?: string
}
let defaultDirectory: string | undefined
export const configureDouyinEmojiDataDirectory = (directory: string): void => {
  defaultDirectory = resolve(directory)
}

export const readDouyinEmojiResourceMetadata = (returned: unknown): DouyinEmojiResourceMetadata => {
  if (!record(returned) || returned.success === false) throw new Error('Emoji metadata failed')
  const outer = record(returned.data) ? returned.data : returned
  if (outer.success === false) throw new Error('Emoji metadata failed')
  const data = record(outer.data) ? outer.data : outer
  if (data.success === false) throw new Error('Emoji metadata failed')
  const resource = data.android_emoji_resource
  if (
    !record(resource) ||
    typeof resource.md5 !== 'string' ||
    !/^[a-f0-9]{32}$/.test(resource.md5) ||
    typeof resource.resource_url !== 'string'
  )
    throw new Error('Invalid emoji metadata')
  const url = new URL(resource.resource_url)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !(url.hostname === 'douyinstatic.com' || url.hostname.endsWith('.douyinstatic.com'))
  )
    throw new Error('Untrusted emoji resource host')
  return { md5: resource.md5, url: url.href }
}
const readIndex = (directory: string): EmojiIndex => {
  assertDirectory(directory)
  const value = readSmallJson(directory, 'index.json')
  if (
    !record(value) ||
    value.format !== FORMAT ||
    typeof value.md5 !== 'string' ||
    !/^[a-f0-9]{32}$/.test(value.md5) ||
    !Array.isArray(value.items) ||
    !value.items.length ||
    value.items.length > 2000 ||
    !Array.isArray(value.files) ||
    value.files.length > 2000
  )
    throw new Error('Invalid emoji disk index')
  const files: EmojiFile[] = [],
    paths = new Set<string>()
  for (const item of value.files) {
    if (
      !record(item) ||
      !validRelative(item.path) ||
      paths.has(item.path) ||
      typeof item.bytes !== 'number' ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes <= 0 ||
      item.bytes > PNG_LIMIT ||
      typeof item.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(item.sha256)
    )
      throw new Error('Invalid emoji disk file metadata')
    paths.add(item.path)
    files.push({ path: item.path, bytes: item.bytes, sha256: item.sha256 })
  }
  const names = new Set<string>(),
    items: EmojiIndex['items'] = []
  for (const item of value.items) {
    if (!record(item) || !validName(item.name) || names.has(item.name) || typeof item.file !== 'string' || !paths.has(item.file))
      throw new Error('Invalid emoji disk name mapping')
    names.add(item.name)
    items.push({ name: item.name, file: item.file })
  }
  return { format: FORMAT, md5: value.md5, items, files }
}
const active = (directory: string): { directory: string; index: EmojiIndex } | undefined => {
  try {
    assertDirectory(directory)
    const pointer = readSmallJson(directory, 'active.json', 4096)
    if (!record(pointer) || typeof pointer.directory !== 'string' || !/^[a-f0-9]{32}-[A-Za-z0-9_-]{6,32}$/.test(pointer.directory))
      return undefined
    const versions = join(directory, 'versions')
    assertDirectory(versions)
    const path = join(versions, pointer.directory),
      index = readIndex(path)
    if (index.md5 !== pointer.directory.slice(0, 32)) return undefined
    return { directory: path, index }
  } catch {
    return undefined
  }
}
const readPng = (directory: string, file: EmojiFile): Buffer => {
  const bytes = readBoundedFile(directory, file.path, PNG_LIMIT)
  if (bytes.length !== file.bytes || !imageType(bytes) || createHash('sha256').update(bytes).digest('hex') !== file.sha256)
    throw new Error('Emoji image checksum failed')
  return bytes
}
const validInstallation = (value: ReturnType<typeof active>): boolean => {
  if (!value) return false
  try {
    for (const file of value.index.files) readPng(value.directory, file)
    return true
  } catch {
    return false
  }
}

const defaultMetadata = async (): Promise<unknown> => {
  const { requestDouyinCommentEmojiMetadata } = await import('./client')
  return requestDouyinCommentEmojiMetadata()
}
const downloadArchive = async (metadata: DouyinEmojiResourceMetadata, destination: string, source?: string): Promise<void> => {
  const md5 = createHash('md5')
  let size = 0
  const bounded = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length
      if (size > ZIP_LIMIT) {
        done(new Error('Emoji archive exceeds disk limit'))
        return
      }
      md5.update(chunk)
      done(null, chunk)
    }
  })
  if (source) {
    const stats = lstatSync(source)
    if (!stats.isFile() || stats.isSymbolicLink() || stats.size < 22 || stats.size > ZIP_LIMIT)
      throw new Error('Invalid local emoji archive')
    await pipeline(
      createReadStream(source, { highWaterMark: 64 * 1024 }),
      bounded,
      createWriteStream(destination, { flags: 'wx', mode: 0o600 })
    )
  } else {
    const response = await fetch(metadata.url, {
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
      headers: { Accept: 'application/zip,application/octet-stream' }
    })
    if (response.status !== 200 || !response.body) throw new Error('Emoji resource download failed')
    const length = response.headers.get('content-length')
    if (length && /^\d+$/.test(length) && Number(length) > ZIP_LIMIT) {
      await response.body.cancel()
      throw new Error('Emoji archive exceeds disk limit')
    }
    await pipeline(response.body, bounded, createWriteStream(destination, { flags: 'wx', mode: 0o600 }))
  }
  if (size < 22 || md5.digest('hex') !== metadata.md5) throw new Error('Emoji archive MD5 mismatch')
}
const makeIndex = async (
  directory: string,
  metadata: DouyinEmojiResourceMetadata,
  extracted: Awaited<ReturnType<typeof extractDouyinEmojiArchive>>
): Promise<EmojiIndex> => {
  const value = readSmallJson(directory, extracted.infoPath)
  if (!record(value) || !Array.isArray(value.stickers) || value.stickers.length > 2000) throw new Error('Invalid official emoji info')
  const names = new Set<string>(),
    items: EmojiIndex['items'] = [],
    paths = new Set<string>()
  for (const item of value.stickers) {
    if (
      !record(item) ||
      !validName(item.display_name) ||
      names.has(item.display_name) ||
      typeof item.uri !== 'string' ||
      !/^[\p{L}\p{N}_.-]+\.png$/u.test(item.uri)
    )
      continue
    const file = extracted.files.get(item.uri)
    if (!validRelative(file)) continue
    // 按显示名称保留别名；不假设time_limited=0一定已由网页接口覆盖。
    names.add(item.display_name)
    paths.add(file)
    items.push({ name: item.display_name, file })
  }
  if (!items.length) throw new Error('No usable comment emojis in resource package')
  const files: EmojiFile[] = []
  for (const path of [...paths].sort()) {
    const file = safeFile(directory, path, PNG_LIMIT)
    const header = Buffer.alloc(16),
      fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const size = readSync(fd, header, 0, 16, 0)
      if (!imageType(header.subarray(0, size))) throw new Error('Invalid resource image format')
    } finally {
      closeSync(fd)
    }
    const sha = createHash('sha256')
    for await (const chunk of createReadStream(file, { highWaterMark: 64 * 1024 })) sha.update(chunk)
    files.push({ path, bytes: lstatSync(file).size, sha256: sha.digest('hex') })
  }
  return { format: FORMAT, md5: metadata.md5, items, files }
}
const synchronize = async (options: DouyinEmojiResourceSyncOptions): Promise<DouyinEmojiResourceSyncResult> => {
  const directory = resolve(options.dataDirectory)
  await mkdir(directory, { recursive: true })
  assertDirectory(directory)
  const versions = join(directory, 'versions')
  await mkdir(versions, { recursive: true })
  assertDirectory(versions)
  const previous = active(directory)
  let staging: string | undefined
  let target: string | undefined
  let pointer: string | undefined
  let published = false
  try {
    const metadata = readDouyinEmojiResourceMetadata(await (options.requestMeta ?? defaultMetadata)())
    if (previous?.index.md5 === metadata.md5 && validInstallation(previous))
      return { status: 'current', activeDirectory: previous.directory, count: previous.index.items.length, md5: metadata.md5 }
    staging = await mkdtemp(join(versions, '.stage-'))
    const archive = join(staging, 'resource.zip')
    await downloadArchive(metadata, archive, options.archivePath)
    const extracted = await extractDouyinEmojiArchive(archive, staging)
    const index = await makeIndex(staging, metadata, extracted)
    const serializedIndex = JSON.stringify(index) + '\n'
    if (Buffer.byteLength(serializedIndex) > INDEX_LIMIT) throw new Error('Emoji index exceeds read limit')
    await writeFile(join(staging, 'index.json'), serializedIndex, { flag: 'wx', mode: 0o600 })
    readIndex(staging)
    await writeFile(
      join(staging, 'SOURCES.txt'),
      'Official Douyin Android comment emoji resources.\nMetadata: https://api.amemv.com/aweme/v1/im/resources/emoji/\nSource host: ' +
        new URL(metadata.url).hostname +
        '\nImages are downloaded assets, not newly licensed plugin artwork.\n',
      { flag: 'wx' }
    )
    // 解包只发生在资源安装阶段，完整ZIP不留常驻内存，也不在评论解析时重新解包。
    await rm(archive)
    const name = metadata.md5 + '-' + randomBytes(8).toString('hex')
    target = join(versions, name)
    await rename(staging, target)
    staging = undefined
    pointer = join(directory, '.active-' + randomBytes(8).toString('hex') + '.json')
    await writeFile(pointer, JSON.stringify({ directory: name }) + '\n', { flag: 'wx', mode: 0o600 })
    await rename(pointer, join(directory, 'active.json'))
    published = true
    pointer = undefined
    return { status: 'updated', activeDirectory: target, count: index.items.length, md5: metadata.md5 }
  } catch (error) {
    if (pointer) await rm(pointer, { force: true })
    if (staging) await rm(staging, { recursive: true, force: true })
    if (target && !published) await rm(target, { recursive: true, force: true })
    if (validInstallation(previous) && previous)
      return { status: 'fallback', activeDirectory: previous.directory, count: previous.index.items.length, md5: previous.index.md5 }
    throw error
  }
}
const queues = new Map<string, Promise<DouyinEmojiResourceSyncResult>>()
/** 同data目录同步单飞，结束释放Promise；不持有整包或base64表情表。 */
export const syncDouyinCommentEmojiResources = async (options: DouyinEmojiResourceSyncOptions): Promise<DouyinEmojiResourceSyncResult> => {
  const key = resolve(options.dataDirectory)
  const pending = queues.get(key)
  if (pending) return pending
  const next = synchronize(options)
  queues.set(key, next)
  try {
    return await next
  } finally {
    if (queues.get(key) === next) queues.delete(key)
  }
}

/** 只补本批主评论/回复真正出现的缺失名称；单张PNG按需读取，不解压、不常驻全包图片。 */
export const completeDouyinCommentEmojis = (
  base: readonly RichTextEmojiDefinition[],
  texts: readonly string[],
  options: { dataDirectory?: string } = {}
): RichTextEmojiDefinition[] => {
  const result = [...base]
  const directory = options.dataDirectory ? resolve(options.dataDirectory) : defaultDirectory
  if (!directory) return result
  const known = new Set(base.filter((item) => item.name && item.url?.trim()).map((item) => item.name))
  const wanted = new Set<string>()
  for (const text of texts) for (const match of text.matchAll(/\[[^\]\r\n\0[]{1,96}\]/g)) if (!known.has(match[0])) wanted.add(match[0])
  if (!wanted.size) return result
  const installed = active(directory)
  if (!installed) return result
  const files = new Map(installed.index.files.map((file) => [file.path, file]))
  const batchImages = new Map<string, string>()
  for (const item of installed.index.items) {
    if (!wanted.has(item.name)) continue
    const file = files.get(item.file)
    if (!file) continue
    try {
      let url = batchImages.get(file.path)
      if (!url) {
        const bytes = readPng(installed.directory, file)
        url = `data:image/${imageType(bytes)};base64,${bytes.toString('base64')}`
        batchImages.set(file.path, url)
      }
      const position = result.findIndex((value) => value.name === item.name && !value.url?.trim())
      const supplement = { name: item.name, url }
      if (position >= 0) result[position] = { ...result[position], ...supplement }
      else result.push(supplement)
      wanted.delete(item.name)
    } catch {
      /* 单图坏了保留原文本；不下载、不阻断其它评论。 */
    }
  }
  return result
}
