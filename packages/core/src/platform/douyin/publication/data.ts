import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { lookupDiskPlace, type DiskPlaceLookup } from './disk-index'

export interface DomesticPlace {
  province: string
  city: string | null
}
export type DomesticTable = Record<string, DomesticPlace>
export interface Country {
  name_en: string
  iso3: string
  geoname_id: string
}
export type CountryTable = Record<string, Country>
export type GeoPlace = readonly [
  country: string,
  original: string,
  chinese: string | null,
  feature: string,
  admin1: string | null,
  admin2: string | null
]
/** 小表每次读取即释放，大表按ID读磁盘；无常驻字典或打开的文件句柄。 */
export class PublishLocationData {
  constructor(private readonly directory: string | URL) {}

  private path = (name: string): string => {
    return resolve(this.directory instanceof URL ? fileURLToPath(this.directory) : this.directory, name)
  }

  domestic = (): DomesticTable => {
    return JSON.parse(readFileSync(this.path('cn-publish-locations.json'), 'utf8')) as DomesticTable
  }

  countries = (): CountryTable => {
    return JSON.parse(readFileSync(this.path('geonames-publish-countries.json'), 'utf8')) as CountryTable
  }

  global = (code: string): DiskPlaceLookup => {
    return lookupDiskPlace(this.directory instanceof URL ? fileURLToPath(this.directory) : this.directory, code)
  }
}
