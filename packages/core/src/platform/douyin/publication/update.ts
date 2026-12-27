import { createHash } from 'node:crypto'
import { closeSync, createReadStream, lstatSync, openSync, readFileSync, readSync, realpathSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

import { downloadCountries, downloadDomestic, downloadPlaces } from './download'

const FILE_LIMITS: Readonly<Record<string, number>> = {
  'cn-publish-locations.json': 2 * 1024 * 1024,
  'geonames-publish-countries.json': 256 * 1024,
  'geonames-publish-locations.idx': 64 * 1024 * 1024,
  'geonames-publish-locations.ndjson': 128 * 1024 * 1024
}
const MANIFEST_LIMIT = 16384
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

export interface PublicationResourceManifest {
  format: 'kkk-publication-resources-v2'
  files: Array<{ name: string; bytes: number; sha256: string }>
}
export interface PublicationResourceSyncResult {
  status: 'updated' | 'current' | 'fallback'
  activeDirectory: string
}

const assertDirectory = (path: string): void => {
  const stats = lstatSync(path)
  if (!stats.isDirectory() || stats.isSymbolicLink() || realpathSync(path) !== resolve(path))
    throw new Error('Invalid publication resource directory')
}
const readSmallJson = (path: string): unknown => {
  const stats = lstatSync(path)
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size > MANIFEST_LIMIT) throw new Error('Invalid publication manifest file')
  return JSON.parse(readFileSync(path, 'utf8')) as unknown
}

/** 只读小清单，固定文件白名单；不从清单提供的URL取数据、不容许路径穿越。 */
export const readPublicationManifest = (directory: string): PublicationResourceManifest => {
  assertDirectory(directory)
  const value = readSmallJson(join(directory, 'manifest.json'))
  if (
    !record(value) ||
    value.format !== 'kkk-publication-resources-v2' ||
    !Array.isArray(value.files) ||
    value.files.length !== Object.keys(FILE_LIMITS).length
  )
    throw new Error('Invalid publication manifest')
  const names = new Set<string>()
  const files = value.files
    .map((item): PublicationResourceManifest['files'][number] => {
      if (
        !record(item) ||
        typeof item.name !== 'string' ||
        !Object.hasOwn(FILE_LIMITS, item.name) ||
        names.has(item.name) ||
        typeof item.bytes !== 'number' ||
        !Number.isSafeInteger(item.bytes) ||
        item.bytes <= 0 ||
        item.bytes > FILE_LIMITS[item.name]! ||
        typeof item.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(item.sha256)
      )
        throw new Error('Invalid publication manifest entry')
      names.add(item.name)
      return { name: item.name, bytes: item.bytes, sha256: item.sha256 }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
  return { format: 'kkk-publication-resources-v2', files }
}
const versionOf = (manifest: PublicationResourceManifest): string => createHash('sha256').update(JSON.stringify(manifest)).digest('hex')
const validVersion = (version: unknown): version is string => typeof version === 'string' && /^[a-f0-9]{64}$/.test(version)
const pairedDiskIndex = (directory: string): boolean => {
  let fd: number | undefined
  try {
    const index = join(directory, 'geonames-publish-locations.idx')
    const rows = join(directory, 'geonames-publish-locations.ndjson')
    fd = openSync(index, 'r')
    const header = Buffer.alloc(32)
    let offset = 0
    while (offset < header.length) {
      const count = readSync(fd, header, offset, header.length - offset, offset)
      if (count === 0) return false
      offset += count
    }
    return (
      header.subarray(0, 8).toString('ascii') === 'KKKGEO01' &&
      header.readUInt32LE(12) === 24 &&
      header.readBigUInt64LE(24) === 0n &&
      lstatSync(index).size === 32 + header.readUInt32LE(8) * 24 &&
      BigInt(lstatSync(rows).size) === header.readBigUInt64LE(16)
    )
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}
const digest = async (directory: string, name: string) => {
  const path = join(directory, name)
  const stats = lstatSync(path)
  if (!stats.isFile() || stats.size < 1 || stats.size > FILE_LIMITS[name]!) throw new Error(`无效的地名数据文件：${name}`)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return { name, bytes: stats.size, sha256: hash.digest('hex') }
}

const inspect = async (directory: string, version: string) => {
  const valid = new Set<string>()
  const manifest = readPublicationManifest(directory)
  if (versionOf(manifest) !== version) return valid
  for (const file of manifest.files) {
    try {
      const actual = await digest(directory, file.name)
      if (actual.bytes === file.bytes && actual.sha256 === file.sha256) valid.add(file.name)
    } catch {
      // 缺失或损坏的文件由下次同步补齐。
    }
  }
  if (!pairedDiskIndex(directory)) valid.delete('geonames-publish-locations.idx')
  return valid
}

const previousActive = (directory: string) => {
  try {
    assertDirectory(directory)
    const active = readSmallJson(join(directory, 'active.json'))
    if (
      !record(active) ||
      !validVersion(active.version) ||
      typeof active.directory !== 'string' ||
      !/^[a-f0-9]{64}-[A-Za-z0-9_-]{6,}$/.test(active.directory)
    )
      return undefined
    const versions = join(directory, 'versions')
    assertDirectory(versions)
    const target = join(versions, active.directory)
    if (!target.startsWith(versions + sep)) return undefined
    return { directory: target, version: active.version }
  } catch {
    return undefined
  }
}

/** 已完成目录不会原位修改。只在全部流式SHA校验成功后原子切换active指针。 */
const synchronize = async (data: string): Promise<PublicationResourceSyncResult> => {
  await mkdir(data, { recursive: true })
  assertDirectory(data)
  const versions = join(data, 'versions')
  await mkdir(versions, { recursive: true })
  assertDirectory(versions)
  const prior = previousActive(data)
  const valid = prior ? await inspect(prior.directory, prior.version).catch(() => new Set<string>()) : new Set<string>()
  const names = Object.keys(FILE_LIMITS)
  if (prior && valid.size === names.length) return { status: 'current', activeDirectory: prior.directory }

  const staging = await mkdtemp(join(versions, '.stage-'))
  try {
    const domestic = 'cn-publish-locations.json'
    const countries = 'geonames-publish-countries.json'
    const index = 'geonames-publish-locations.idx'
    const rows = 'geonames-publish-locations.ndjson'
    if (!valid.has(index) || !valid.has(rows)) {
      valid.delete(index)
      valid.delete(rows)
    }
    if (prior) for (const name of valid) await copyFile(join(prior.directory, name), join(staging, name))
    if (!valid.has(domestic)) await downloadDomestic(join(staging, domestic))
    if (!valid.has(countries)) await downloadCountries(join(staging, countries))
    if (!valid.has(index)) await downloadPlaces(staging)
    if (!pairedDiskIndex(staging)) throw new Error('地名索引与数据不匹配')
    const manifest: PublicationResourceManifest = { format: 'kkk-publication-resources-v2', files: [] }
    for (const name of names.sort((a, b) => a.localeCompare(b, 'en'))) manifest.files.push(await digest(staging, name))
    const version = versionOf(manifest)
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest))
    await writeFile(
      join(staging, 'SOURCES.txt'),
      [
        'GeoNames (CC BY 4.0) https://download.geonames.org/export/dump/ https://creativecommons.org/licenses/by/4.0/',
        '由 cities500、admin1CodesASCII、admin2Codes、countryInfo、alternateNamesV2 提取地名和中文别名并建立索引。',
        '中文别名补充：Wikidata (CC0) https://www.wikidata.org/wiki/Q1359220',
        '国内省市：modood/Administrative-divisions-of-China (MIT) https://github.com/modood/Administrative-divisions-of-China'
      ].join('\n')
    )
    // 每次得到独有目录；并发启动不会替换正在被解析器使用的index/rows。
    const name = version + '-' + staging.split(sep).at(-1)!.slice('.stage-'.length)
    const target = join(versions, name)
    await rename(staging, target)
    const pointer = join(data, '.active-' + name + '.json')
    await writeFile(pointer, JSON.stringify({ version, directory: name }) + '\n', { flag: 'wx', mode: 0o600 })
    await rename(pointer, join(data, 'active.json'))
    return { status: 'updated', activeDirectory: target }
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    const backups = await readdir(versions)
    for (const name of backups.reverse()) {
      if (!/^[a-f0-9]{64}-[A-Za-z0-9_-]{6,}$/.test(name)) continue
      const directory = join(versions, name)
      if (directory === prior?.directory) continue
      const files = await inspect(directory, name.slice(0, 64)).catch(() => undefined)
      if (files?.size === names.length) return { status: 'fallback', activeDirectory: directory }
    }
    throw error
  }
}

const queues = new Map<string, Promise<PublicationResourceSyncResult>>()
/** 每进程串行化同data目录的启动同步；结束清理队列，不常驻字典或文件句柄。 */
export const syncPublicationResources = async ({ dataDirectory }: { dataDirectory: string }): Promise<PublicationResourceSyncResult> => {
  const key = resolve(dataDirectory)
  const previous = queues.get(key)
  const next = previous ? previous.catch(() => undefined).then(() => synchronize(key)) : synchronize(key)
  queues.set(key, next)
  try {
    return await next
  } finally {
    if (queues.get(key) === next) queues.delete(key)
  }
}
