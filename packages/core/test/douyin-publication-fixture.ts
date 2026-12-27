import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { strToU8, zipSync } from 'fflate'
import { afterAll, beforeAll, vi } from 'vitest'

import { configurePublicationDataDirectory } from '../src/platform/douyin/publication'
import { syncPublicationResources } from '../src/platform/douyin/publication/update'

const cities = [
  ['1606588', 'Samut Sakhon', 'TH', '01', ''],
  ['2174003', 'Brisbane', 'AU', '01', '布里斯班'],
  ['2147714', 'Sydney', 'AU', '02', '悉尼'],
  ['1850147', 'Tokyo', 'JP', '01', '东京'],
  ['5128581', 'New York City', 'US', '01', '紐約市'],
  ['1819729', 'Hong Kong', 'HK', '01', '香港']
]
const countries = ['AD', 'TH', 'CN', 'AU', 'JP', 'US', 'HK', 'FR', 'VN', 'VU', 'RS', 'CW', 'ZW', 'CS', 'AN']
const sources: Record<string, string> = {
  'provinces.json': JSON.stringify([
    { code: '44', name: '广东省' },
    { code: '32', name: '江苏省' },
    { code: '11', name: '北京市' }
  ]),
  'cities.json': JSON.stringify([
    { code: '4419', name: '东莞市', provinceCode: '44' },
    { code: '3204', name: '常州市', provinceCode: '32' }
  ]),
  'countryInfo.txt': countries
    .map((code, i) =>
      [code, code === 'TH' ? 'THA' : code + 'X', '', '', code === 'TH' ? 'Thailand' : code, ...Array(11).fill(''), String(i + 1)].join('\t')
    )
    .join('\n'),
  'admin1CodesASCII.txt': [
    'TH.01\tSamut Sakhon\tSamut Sakhon\t1606587',
    'AU.01\tQueensland\tQueensland\t101',
    'AU.02\tNSW\tNSW\t102',
    'JP.01\tTokyo\tTokyo\t103',
    'US.01\tNew York\tNew York\t104'
  ].join('\n'),
  'admin2Codes.txt': 'VN.01.01\tPhu Quoc\tThanh Pho Phu Quoc\t1904960\nFR.01.01\tParis\tParis\t2968815',
  'cities500.txt': cities
    .map(([id, name, country, region]) =>
      [id, name, name, '', '', '', 'P', 'PPL', country, '', region, '', '', '', '', '', '', '', '2026-01-01'].join('\t')
    )
    .join('\n'),
  'alternateNamesV2.txt': [
    ...cities.slice(1).map(([id, , , , name]) => [id, name]),
    ['1606587', '沙没沙空府'],
    ['102', '新南威尔士州'],
    ['103', '东京都'],
    ['104', '纽约州']
  ]
    .map(([id, name], i) => `${i}\t${id}\tzh\t${name}\t1`)
    .join('\n')
}

export const fetchFixture = async (url: string | URL | Request) => {
  const file = String(url).split('/').at(-1)!
  if (file === 'Q1359220.json') return Response.json({ entities: { Q1359220: { labels: { zh: { value: '沙没沙空' } } } } })
  const name = file.replace(/\.zip$/, '.txt')
  if (!sources[name]) throw new Error(`未知数据源：${url}`)
  return new Response(file === name ? sources[name] : new Uint8Array(zipSync({ [name]: strToU8(sources[name]) })))
}

export const usePublicationFixture = () => {
  const dataDirectory = mkdtempSync(join(tmpdir(), 'kkk-publication-'))
  let directory: string
  beforeAll(async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(fetchFixture)
    try {
      directory = (await syncPublicationResources({ dataDirectory })).activeDirectory
      configurePublicationDataDirectory(directory)
    } finally {
      fetch.mockRestore()
    }
  })
  afterAll(() => rmSync(dataDirectory, { recursive: true, force: true }))
  return () => directory
}
