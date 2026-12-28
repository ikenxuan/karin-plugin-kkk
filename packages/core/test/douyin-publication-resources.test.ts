import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { createPublishLocationResolver } from '../src/platform/douyin/publication'
import { usePublicationFixture } from './douyin-publication-fixture'

const source = usePublicationFixture()
const writeDiskFixture = (dir: string, code: string, place: readonly unknown[]): void => {
  const row = Buffer.from(JSON.stringify([code, place]) + '\n')
  const index = Buffer.alloc(56)
  index.write('KKKGEO01', 0, 'ascii')
  index.writeUInt32LE(1, 8)
  index.writeUInt32LE(24, 12)
  index.writeBigUInt64LE(BigInt(row.length), 16)
  index.writeBigUInt64LE(BigInt(code), 32)
  index.writeBigUInt64LE(0n, 40)
  index.writeUInt32LE(row.length, 48)
  writeFileSync(join(dir, 'geonames-publish-locations.ndjson'), row)
  writeFileSync(join(dir, 'geonames-publish-locations.idx'), index)
}
const temporary: string[] = []
const directory = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'amagi-publish-location-test-'))
  temporary.push(dir)
  for (const name of ['cn-publish-locations.json', 'geonames-publish-countries.json']) copyFileSync(join(source(), name), join(dir, name))
  return dir
}

afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('独立解析器资源生命周期（全程离线）', () => {
  it('创建解析器或无证据输入不读取任何字典', () => {
    const resolve = createPublishLocationResolver({ dataDirectory: join(source(), 'does-not-exist') })
    expect(resolve({}).downgrade_reason).toBe('no-work-fields')
    expect(resolve({ author: { region: 'TH' } }).country_code).toBeNull()
  })

  it('国内、仅国家、冲突、孤码不会读取损坏的全球磁盘索引', () => {
    const dir = directory()
    writeFileSync(join(dir, 'geonames-publish-locations.idx'), 'invalid index')
    writeFileSync(join(dir, 'geonames-publish-locations.ndjson'), 'invalid row')
    const resolve = createPublishLocationResolver({ dataDirectory: dir })
    expect(resolve({ ip_attribution: '广东', city: '441900', region: 'CN' }).city_name).toBe('东莞市')
    expect(resolve({ region: 'TH' }).publish_location).toBe('泰国')
    expect(resolve({ city: '1606588' }).country_code).toBeNull()
    expect(resolve({ ip_attribution: '泰国', city: '1606588', region: 'US' }).downgrade_reason).toBe('country-conflict')
    expect(resolve({ ip_attribution: '未知', city: '1606588', region: 'TH' }).downgrade_reason).toBe('unrecognized-ip-attribution')
    expect(() => resolve({ region: 'TH', city: '1606588' })).toThrow()
  })

  it('缺可选全球包降级到国家但保留码和原因，必需小表缺失明确报错', () => {
    const resolve = createPublishLocationResolver({ dataDirectory: directory() })
    expect(resolve({ region: 'TH', city: '1606588' })).toMatchObject({
      country_code: 'TH',
      publish_location: '泰国',
      city_code: '1606588',
      city_name: null,
      downgrade_reason: 'global-data-unavailable'
    })
    const missing = createPublishLocationResolver({ dataDirectory: join(source(), 'does-not-exist') })
    expect(() => missing({ region: 'TH' })).toThrow()
  })

  it('全球查询不缓存全表，每次按ID读取磁盘并释放句柄', () => {
    const dir = directory()
    for (const name of ['geonames-publish-locations.idx', 'geonames-publish-locations.ndjson'])
      copyFileSync(join(source(), name), join(dir, name))
    const resolve = createPublishLocationResolver({ dataDirectory: new URL(`file://${dir}/`) })
    expect(resolve({ region: 'TH', city: '1606588' }).city_name).toBe('沙没沙空')
    // 改写已查询的数据文件，下一查询应读取新内容而非旧常驻对象。
    writeDiskFixture(dir, '1606588', ['TH', 'Updated', '更新城市', 'P.PPLA', null, null])
    expect(resolve({ region: 'TH', city: '1606588' }).city_name).toBe('更新城市')
  })

  it('国家正确但不支持的 GeoNames 特征只返回国家，不把地理对象当城市', () => {
    const dir = directory()
    writeDiskFixture(dir, '123', ['TH', 'Mountain', null, 'T.MT', null, null])
    const resolve = createPublishLocationResolver({ dataDirectory: dir })
    expect(resolve({ region: 'TH', city: '123' })).toMatchObject({
      publish_location: '泰国',
      city_name: null,
      area_name: null,
      downgrade_reason: 'unsupported-feature'
    })
  })
})
