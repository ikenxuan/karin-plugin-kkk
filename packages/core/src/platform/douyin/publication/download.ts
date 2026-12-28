import { createWriteStream } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

import { Unzip, UnzipInflate } from 'fflate'

import type { CountryTable, DomesticTable, GeoPlace } from './data'

const china = 'https://raw.githubusercontent.com/modood/Administrative-divisions-of-China/master/dist/'
const geoNames = 'https://download.geonames.org/export/dump/'

const request = async (url: string) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) })
  if (response.status !== 200 || !response.body) throw new Error(`${url}: HTTP ${response.status}`)
  return response
}

export const downloadDomestic = async (path: string) => {
  const table: DomesticTable = {}
  for (const name of ['provinces', 'cities']) {
    const rows: unknown = await (await request(`${china}${name}.json`)).json()
    if (!Array.isArray(rows) || !rows.length) throw new Error(`无效的行政区划表：${name}`)
    for (const row of rows) {
      if (!row || typeof row.code !== 'string' || typeof row.name !== 'string' || !row.name) throw new Error('无效的行政区划记录')
      if (name === 'provinces' && /^\d{2}$/.test(row.code)) {
        table[`${row.code}0000`] = { province: row.name, city: null }
      } else if (name === 'cities' && /^\d{4}$/.test(row.code)) {
        const province = table[`${row.code.slice(0, 2)}0000`]?.province
        if (!province) throw new Error('城市缺少对应的省级记录')
        table[`${row.code}00`] = { province, city: row.name === '市辖区' ? null : row.name }
      } else throw new Error('无效的行政区划代码')
    }
  }
  await writeFile(path, JSON.stringify(table))
}

export const downloadCountries = async (path: string) => {
  const text = await (await request(geoNames + 'countryInfo.txt')).text()
  const countries: CountryTable = {}
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue
    const fields = line.split('\t')
    if (!/^[A-Z]{2}$/.test(fields[0]) || !fields[1] || !fields[4] || !fields[16]) throw new Error('无效的 GeoNames 国家记录')
    countries[fields[0]] = { name_en: fields[4], iso3: fields[1], geoname_id: fields[16] }
  }
  // 国家表按代码排序，校验首尾，避免把截在完整行的响应当成完整字典。
  if (!countries.AD || !countries.CN || !countries.ZW) throw new Error('GeoNames 国家表不完整')
  await writeFile(path, JSON.stringify(countries))
}

/** 只解压指定的文本条目。按网络分块消费，不保存整份别名表。 */
async function* readDump(name: string) {
  const response = await request(`${geoNames}${name}.zip`)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let pending = ''
  let complete = false
  const zip = new Unzip((file) => {
    if (file.name !== `${name}.txt`) return
    file.ondata = (error, chunk, final) => {
      if (error) throw error
      pending += decoder.decode(chunk, { stream: !final })
      complete = final
    }
    file.start()
  })
  zip.register(UnzipInflate)
  const reader = response.body!.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      zip.push(value ?? new Uint8Array(), done)
      const lines = pending.split(/\r?\n/)
      pending = lines.pop()!
      if (lines.length) yield lines
      if (done) break
    }
    if (!complete) throw new Error(`GeoNames 压缩包不完整：${name}`)
    if (pending) yield [pending]
  } finally {
    await reader.cancel()
  }
}

export const downloadPlaces = async (directory: string) => {
  const admin = new Map<string, string>()
  const areas = new Map<string, GeoPlace>()
  for (const file of ['admin1CodesASCII.txt', 'admin2Codes.txt']) {
    const text = await (await request(geoNames + file)).text()
    const first = file === 'admin1CodesASCII.txt'
    const before = areas.size
    for (const line of text.split(/\r?\n/)) {
      if (!line) continue
      const [code, name, ascii, id] = line.split('\t')
      const [country, region] = code.split('.')
      if (!/^[A-Z]{2}$/.test(country) || !/^\d+$/.test(id) || !(ascii || name)) continue
      admin.set(code, id)
      areas.set(id, [
        country,
        ascii || name,
        null,
        first ? 'ADM1' : 'ADM2',
        first ? null : (admin.get(`${country}.${region}`) ?? null),
        null
      ])
    }
    if (areas.size === before) throw new Error(`无效的 GeoNames 行政区表：${file}`)
  }

  const chinese = new Map<string, string>()
  for await (const lines of readDump('alternateNamesV2')) {
    for (const line of lines) {
      if (!line.includes('\tzh')) continue
      const [, id, language, name, preferred, , colloquial, historic] = line.split('\t')
      if (!/^zh(?:-|$)/i.test(language) || !name || colloquial === '1' || historic === '1') continue
      if (!chinese.has(id) || preferred === '1' || language === 'zh-Hans') chinese.set(id, name)
    }
  }
  if (!chinese.size) throw new Error('GeoNames 中文别名表为空')
  // GeoNames 只有该市所属府的中文名，不能拿府名代替城市名。
  if (!chinese.has('1606588')) {
    const entity = await fetch('https://www.wikidata.org/wiki/Special:EntityData/Q1359220.json', { signal: AbortSignal.timeout(10000) })
      .then((response) => (response.ok ? response.json() : undefined))
      .catch(() => undefined)
    const label = entity?.entities?.Q1359220?.labels?.zh?.value
    if (typeof label === 'string' && label) chinese.set('1606588', label)
  }

  const offsets = new Map<number, { position: number; size: number }>()
  let bytes = 0
  const append = (id: string, place: GeoPlace) => {
    const row = JSON.stringify([id, [place[0], place[1], chinese.get(id) ?? null, place[3], place[4], place[5]]]) + '\n'
    const size = Buffer.byteLength(row)
    if (size >= 65536 || bytes + size > 128 * 1024 * 1024) throw new Error('GeoNames 地名记录超出索引范围')
    offsets.set(Number(id), { position: bytes, size })
    bytes += size
    return row
  }
  async function* records() {
    let batch = ''
    for (const [id, area] of areas) {
      batch += append(id, area)
      if (batch.length >= 65536) {
        yield batch
        batch = ''
      }
    }
    for await (const lines of readDump('cities500')) {
      for (const line of lines) {
        const [id, name, ascii, , , , category, feature, country, , region, district] = line.split('\t')
        if (category !== 'P' || !/^[A-Z]{2}$/.test(country) || !/^\d+$/.test(id) || !(name || ascii) || areas.has(id)) continue
        const key = `${country}.${region}`
        const city: GeoPlace = [
          country,
          name || ascii,
          null,
          `P.${feature}`,
          admin.get(key) ?? null,
          admin.get(`${key}.${district}`) ?? null
        ]
        batch += append(id, city)
      }
      if (batch) yield batch
      batch = ''
    }
    if (offsets.size <= areas.size) throw new Error('GeoNames 城市表为空')
  }
  await pipeline(records(), createWriteStream(join(directory, 'geonames-publish-locations.ndjson')))

  const index = Buffer.alloc(32 + offsets.size * 24)
  index.write('KKKGEO01')
  index.writeUInt32LE(offsets.size, 8)
  index.writeUInt32LE(24, 12)
  index.writeBigUInt64LE(BigInt(bytes), 16)
  let cursor = 32
  for (const id of [...offsets.keys()].sort((a, b) => a - b)) {
    const offset = offsets.get(id)!
    index.writeBigUInt64LE(BigInt(id), cursor)
    index.writeBigUInt64LE(BigInt(offset.position), cursor + 8)
    index.writeUInt32LE(offset.size, cursor + 16)
    cursor += 24
  }
  await writeFile(join(directory, 'geonames-publish-locations.idx'), index)
}
