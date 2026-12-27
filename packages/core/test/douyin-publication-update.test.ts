import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  configurePublicationDataDirectory,
  createPublishLocationResolver,
  resolveDouyinWorkPublication
} from '../src/platform/douyin/publication'
import { readPublicationManifest, syncPublicationResources } from '../src/platform/douyin/publication/update'
import { fetchFixture } from './douyin-publication-fixture'

const fixture = () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'kkk-publication-data-'))
  temporary.push(dataDirectory)
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(fetchFixture)
  return { dataDirectory, fetch, sync: () => syncPublicationResources({ dataDirectory }) }
}
const temporary: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('启动时从原始数据源补齐属地字典', () => {
  it('首次下载后离线查询；并发启动和再次启动复用完整版本', async () => {
    const { dataDirectory, fetch, sync } = fixture()
    const [first, second] = await Promise.all([sync(), sync()])
    expect(first.status).toBe('updated')
    expect(first.activeDirectory.startsWith(join(dataDirectory, 'versions'))).toBe(true)
    expect(second).toMatchObject({ status: 'current', activeDirectory: first.activeDirectory })
    expect(fetch).toHaveBeenCalledTimes(8)
    const resolve = createPublishLocationResolver({ dataDirectory: first.activeDirectory })
    expect(resolve({ region: 'TH', city: '1606588' }).publish_location).toBe('泰国 · 沙没沙空')
    expect(resolve({ ip_attribution: '广东', city: '441900' }).city_name).toBe('东莞市')
    fetch.mockClear()
    expect((await sync()).status).toBe('current')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('缺失小表只重新请求对应数据源，等长损坏也会修复', async () => {
    const { sync, fetch } = fixture()
    const first = await sync()
    const name = 'geonames-publish-countries.json'
    rmSync(join(first.activeDirectory, name))
    fetch.mockClear()
    const second = await sync()
    expect(second.status).toBe('updated')
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(fetch.mock.calls[0][0])).toContain('countryInfo.txt')
    const table = join(second.activeDirectory, name)
    writeFileSync(table, Buffer.alloc(readFileSync(table).length))
    expect((await sync()).status).toBe('updated')
  })
  it('离线首启保留作品原值，不从 cwd 或随包资源读数据', async () => {
    const { fetch, sync, dataDirectory } = fixture()
    fetch.mockRejectedValue(new Error('offline'))
    await expect(sync()).rejects.toThrow('offline')
    expect(existsSync(join(dataDirectory, 'active.json'))).toBe(false)
    expect(resolveDouyinWorkPublication({ ip_attribution: '广东', city: '441900' })).toMatchObject({
      ip_location: '广东',
      publish_location: null
    })
  })
  it('国家表在完整记录后截断时不激活，下一次启动重新下载', async () => {
    const { dataDirectory, fetch, sync } = fixture()
    fetch.mockImplementation(async (url) => {
      const response = await fetchFixture(url)
      if (!String(url).endsWith('countryInfo.txt')) return response
      const rows = (await response.text()).split('\n')
      return new Response(rows.slice(0, rows.findIndex((line) => line.startsWith('CN\t')) + 1).join('\n'))
    })
    await expect(sync()).rejects.toThrow('国家表不完整')
    expect(existsSync(join(dataDirectory, 'active.json'))).toBe(false)
    fetch.mockImplementation(fetchFixture)
    expect((await sync()).status).toBe('updated')
  })
  it.each(['缺失', '损坏'])('运行时国家表%s不影响作品原始 IP 和时间', async (state) => {
    const { sync } = fixture()
    const { activeDirectory } = await sync()
    configurePublicationDataDirectory(activeDirectory)
    const work = { ip_attribution: '广东', city: '441900', create_time: 1700000000 }
    expect(resolveDouyinWorkPublication(work).location.city_name).toBe('东莞市')
    const path = join(activeDirectory, 'geonames-publish-countries.json')
    if (state === '缺失') rmSync(path)
    else writeFileSync(path, '{')
    expect(resolveDouyinWorkPublication(work)).toMatchObject({ ip_location: '广东', create_time: work.create_time, publish_location: null })
  })
  it('下载中断保留上次完整版本，下次启动重试损坏的索引', async () => {
    const { dataDirectory, fetch, sync } = fixture()
    const first = await sync()
    const active = join(dataDirectory, 'active.json')
    const pointer = readFileSync(active, 'utf8')
    rmSync(join(first.activeDirectory, 'geonames-publish-locations.idx'))
    fetch.mockImplementationOnce(async () => new Response('unavailable', { status: 503 }))
    await expect(sync()).rejects.toThrow(/503/)
    expect(readFileSync(active, 'utf8')).toBe(pointer)
    expect((await sync()).status).toBe('updated')
    expect(existsSync(first.activeDirectory)).toBe(true)
  })
  it('损坏当前版本且下载失败时仍能切回旧的完整版本', async () => {
    const { dataDirectory, sync, fetch } = fixture()
    const first = await sync()
    rmSync(join(dataDirectory, 'active.json'))
    const second = await sync()
    rmSync(join(second.activeDirectory, 'geonames-publish-countries.json'))
    fetch.mockRejectedValue(new Error('offline'))
    expect(await sync()).toMatchObject({ status: 'fallback', activeDirectory: first.activeDirectory })
  })
  it('拒绝截断的压缩包，不激活半成品', async () => {
    const { dataDirectory, fetch, sync } = fixture()
    fetch.mockImplementation(async (url) => (String(url).endsWith('cities500.zip') ? new Response('invalid') : fetchFixture(url)))
    await expect(sync()).rejects.toThrow()
    expect(existsSync(join(dataDirectory, 'active.json'))).toBe(false)
  })
  it('拒绝路径穿越、重复名和声明尺寸越界', async () => {
    const { sync } = fixture()
    const { activeDirectory } = await sync()
    const manifest = readPublicationManifest(activeDirectory)
    for (const change of [{ name: '../outside.json' }, { name: manifest.files[1].name }, { bytes: 2 ** 40 }]) {
      const files = [{ ...manifest.files[0], ...change }, ...manifest.files.slice(1)]
      writeFileSync(join(activeDirectory, 'manifest.json'), JSON.stringify({ ...manifest, files }))
      expect(() => readPublicationManifest(activeDirectory)).toThrow()
    }
  })
  it('拒绝把下载写入符号链接和普通文件', async () => {
    const { dataDirectory, fetch } = fixture()
    const blocked = join(dataDirectory, 'blocked')
    writeFileSync(blocked, 'preserve')
    await expect(syncPublicationResources({ dataDirectory: blocked })).rejects.toThrow()
    expect(readFileSync(blocked, 'utf8')).toBe('preserve')
    const link = join(dataDirectory, 'link')
    symlinkSync(dataDirectory, link, 'junction')
    await expect(syncPublicationResources({ dataDirectory: link })).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })
})
