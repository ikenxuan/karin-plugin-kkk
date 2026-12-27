import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'

import type { GeoPlace } from './data'

export interface DiskPlaceLookup {
  available: boolean
  place: GeoPlace | null
}

const HEADER_BYTES = 32
const ENTRY_BYTES = 24
const MAX_ROW_BYTES = 65536
const exactRead = (fd: number, bytes: Buffer, position: number): void => {
  let offset = 0
  while (offset < bytes.length) {
    const count = readSync(fd, bytes, offset, bytes.length - offset, position + offset)
    if (count === 0) throw new Error('Truncated publication disk index')
    offset += count
  }
}
const safeUint = (value: bigint): number => {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Invalid publication disk offset')
  return Number(value)
}
const validPlace = (value: unknown): value is GeoPlace =>
  Array.isArray(value) &&
  value.length === 6 &&
  typeof value[0] === 'string' &&
  /^[A-Z]{2}$/.test(value[0]) &&
  typeof value[1] === 'string' &&
  (value[2] === null || typeof value[2] === 'string') &&
  typeof value[3] === 'string' &&
  (value[4] === null || typeof value[4] === 'string') &&
  (value[5] === null || typeof value[5] === 'string')

/** 每次查一个ID，二分读取磁盘条目；不加载全表、不持有常驻文件句柄。 */
export const lookupDiskPlace = (directory: string, code: string): DiskPlaceLookup => {
  if (!/^[1-9]\d*$/.test(code) || !Number.isSafeInteger(Number(code))) return { available: true, place: null }
  let index: number | undefined
  let rows: number | undefined
  try {
    index = openSync(join(directory, 'geonames-publish-locations.idx'), 'r')
    rows = openSync(join(directory, 'geonames-publish-locations.ndjson'), 'r')
    const header = Buffer.alloc(HEADER_BYTES)
    exactRead(index, header, 0)
    const count = header.readUInt32LE(8)
    const rowBytes = safeUint(header.readBigUInt64LE(16))
    if (
      header.subarray(0, 8).toString('ascii') !== 'KKKGEO01' ||
      header.readUInt32LE(12) !== ENTRY_BYTES ||
      header.readBigUInt64LE(24) !== 0n ||
      fstatSync(index).size !== HEADER_BYTES + count * ENTRY_BYTES ||
      fstatSync(rows).size !== rowBytes
    )
      throw new Error('Invalid publication disk index header')
    const target = BigInt(code)
    const entry = Buffer.alloc(ENTRY_BYTES)
    let lower = 0
    let upper = count - 1
    while (lower <= upper) {
      const middle = Math.floor((lower + upper) / 2)
      exactRead(index, entry, HEADER_BYTES + middle * ENTRY_BYTES)
      const key = entry.readBigUInt64LE(0)
      const position = safeUint(entry.readBigUInt64LE(8))
      const bytes = entry.readUInt32LE(16)
      if (
        key === 0n ||
        key > BigInt(Number.MAX_SAFE_INTEGER) ||
        entry.readUInt32LE(20) !== 0 ||
        bytes === 0 ||
        bytes > MAX_ROW_BYTES ||
        position + bytes > rowBytes
      )
        throw new Error('Invalid publication disk entry')
      if (key < target) lower = middle + 1
      else if (key > target) upper = middle - 1
      else {
        const body = Buffer.alloc(bytes)
        exactRead(rows, body, position)
        const row: unknown = JSON.parse(body.toString('utf8'))
        if (!Array.isArray(row) || row.length !== 2 || row[0] !== code || !validPlace(row[1]))
          throw new Error('Invalid publication disk row')
        return { available: true, place: row[1] }
      }
    }
    return { available: true, place: null }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { available: false, place: null }
    throw error
  } finally {
    if (rows !== undefined) closeSync(rows)
    if (index !== undefined) closeSync(index)
  }
}
