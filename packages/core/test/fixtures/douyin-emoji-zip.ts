import { deflateRawSync } from 'node:zlib'
/** 只在离线测试构造小型ZIP，生产解包始终使用磁盘流。 */
export const makeEmojiZip = (files: Record<string, Uint8Array>): Buffer => {
  const local: Buffer[] = [],
    central: Buffer[] = []
  let position = 0
  for (const [filename, input] of Object.entries(files)) {
    const body = Buffer.from(input),
      name = Buffer.from(filename),
      compressed = deflateRawSync(body)
    let crc = 0xffffffff
    for (const byte of body) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    crc = (crc ^ 0xffffffff) >>> 0
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x800, 6)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(compressed.length, 18)
    header.writeUInt32LE(body.length, 22)
    header.writeUInt16LE(name.length, 26)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50)
    record.writeUInt16LE(20, 4)
    record.writeUInt16LE(20, 6)
    record.writeUInt16LE(0x800, 8)
    record.writeUInt16LE(8, 10)
    record.writeUInt32LE(crc, 16)
    record.writeUInt32LE(compressed.length, 20)
    record.writeUInt32LE(body.length, 24)
    record.writeUInt16LE(name.length, 28)
    record.writeUInt32LE(position, 42)
    local.push(header, name, compressed)
    central.push(record, name)
    position += header.length + name.length + compressed.length
  }
  const records = Buffer.concat(central),
    end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(records.length, 12)
  end.writeUInt32LE(position, 16)
  return Buffer.concat([...local, records, end])
}
export const EMOJI_TEST_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+bqf8AAAAASUVORK5CYII=',
  'base64'
)
