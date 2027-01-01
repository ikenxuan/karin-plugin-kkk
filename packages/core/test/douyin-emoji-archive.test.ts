import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { extractDouyinEmojiArchive } from '../src/platform/douyin/emoji-resources/zip'

// Wrap only the native boundary so real FileHandles remain observable in ESM.
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>())
}))

const PNG = Buffer.from('89504e470d0a1a0a0000000049454e44ae426082', 'hex')
const INFO = Buffer.from('{"emoji":[{"display_name":"[绝望的凝视]","image":"dengchang.png"}]}')
const crc32 = (data: Buffer): number => {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
type Part = { name: string; data?: Buffer; method?: number; flags?: number; attrs?: number; size?: number; descriptor?: boolean }
// Only synthetic test fixtures use synchronous compression; production reads bounded
// metadata buffers and streams each body to disk, not a whole resident ZIP/PNG map.
const zip = (parts: Part[], comment = Buffer.alloc(0)): Buffer => {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const part of parts) {
    const data = part.data ?? Buffer.alloc(0)
    const method = part.method ?? 0
    const body = method === 8 ? deflateRawSync(data) : data
    const name = Buffer.from(part.name)
    const flags = part.flags ?? 0x800 | (part.descriptor ? 8 : 0)
    const crc = crc32(data)
    const size = part.size ?? data.length
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    if (!part.descriptor) {
      local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(body.length, 18)
      local.writeUInt32LE(size, 22)
    }
    local.writeUInt16LE(name.length, 26)
    const descriptor = Buffer.alloc(part.descriptor ? 16 : 0)
    if (part.descriptor) {
      descriptor.writeUInt32LE(0x08074b50)
      descriptor.writeUInt32LE(crc, 4)
      descriptor.writeUInt32LE(body.length, 8)
      descriptor.writeUInt32LE(size, 12)
    }
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50)
    central.writeUInt16LE(0x314, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(part.attrs ?? 0, 38)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, body, descriptor)
    centrals.push(central, name)
    offset += local.length + name.length + body.length + descriptor.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(parts.length, 8)
  end.writeUInt16LE(parts.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(comment.length, 20)
  return Buffer.concat([...locals, cd, end, comment])
}
const parts = (method = 0, descriptor = false): Part[] => [
  { name: 'emoji_android/' },
  { name: 'emoji_android/info.json', data: INFO, method, descriptor },
  { name: 'emoji_android/static/' },
  { name: 'emoji_android/static/dengchang.png', data: PNG, method, descriptor },
  { name: 'emoji_android/static/吉吉国王_emoji.png', data: PNG, method, descriptor }
]
const roots: string[] = []
const fixture = async (data: Buffer) => {
  const root = await fs.mkdtemp(join(tmpdir(), 'douyin-emoji-zip-'))
  roots.push(root)
  const archive = join(root, 'resource.zip')
  const destination = join(root, 'stage')
  await fs.writeFile(archive, data)
  await fs.mkdir(destination)
  return { root, archive, destination }
}
const centralStart = (data: Buffer): number => data.readUInt32LE(data.length - 6)
const reject = async (data: Buffer, message?: RegExp) => {
  const { archive, destination } = await fixture(data)
  await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow(message)
}
afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })))
})

describe('磁盘流式抖音评论表情 ZIP', () => {
  it.each([
    [0, false],
    [8, false],
    [8, true]
  ])('streams method %i descriptor %s to real info/PNG disk paths', async (method, descriptor) => {
    const { archive, destination } = await fixture(zip(parts(method as number, descriptor as boolean)))
    const result = await extractDouyinEmojiArchive(archive, destination)
    expect(result.infoPath).toBe('emoji_android/info.json')
    expect(result.files).toEqual(
      new Map([
        ['dengchang.png', 'emoji_android/static/dengchang.png'],
        ['吉吉国王_emoji.png', 'emoji_android/static/吉吉国王_emoji.png']
      ])
    )
    expect(await fs.readFile(join(destination, result.infoPath))).toEqual(INFO)
    for (const path of result.files.values()) expect(await fs.readFile(join(destination, path))).toEqual(PNG)
  })

  it('does not read a whole archive and caps metadata read requests', async () => {
    const { archive, destination } = await fixture(zip(parts(8, true)))
    const open = fs.open
    const reads: number[] = []
    vi.spyOn(fs, 'readFile').mockImplementation(async () => {
      throw new Error('whole archive read forbidden')
    })
    vi.spyOn(fs, 'open').mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args)
      if (args[0] === archive) {
        const read = handle.read.bind(handle)
        handle.read = (async (...input: unknown[]) => {
          reads.push(typeof input[2] === 'number' ? input[2] : -1)
          return (read as (...args: unknown[]) => Promise<unknown>)(...input)
        }) as typeof handle.read
      }
      return handle
    })
    const result = await extractDouyinEmojiArchive(archive, destination)
    expect(result.files.size).toBe(2)
    expect(reads.length).toBeGreaterThan(5)
    expect(Math.max(...reads)).toBeLessThanOrEqual(65557)
  })

  it('ignores an EOCD signature inside an archive comment', async () => {
    const comment = Buffer.alloc(40)
    comment.writeUInt32LE(0x06054b50, 2)
    const { archive, destination } = await fixture(zip(parts(), comment))
    expect((await extractDouyinEmojiArchive(archive, destination)).files.size).toBe(2)
  })

  it('ignores an EOCD-shaped comment with forged valid length/offset', async () => {
    const plain = zip(parts())
    const comment = Buffer.alloc(40)
    comment.writeUInt32LE(0x06054b50, 2)
    comment.writeUInt32LE(plain.length + 2, 18)
    comment.writeUInt16LE(16, 22)
    const { archive, destination } = await fixture(zip(parts(), comment))
    expect((await extractDouyinEmojiArchive(archive, destination)).files.size).toBe(2)
  })

  it('bounds cumulative extracted size before writing any oversized archive', async () => {
    const many: Part[] = [
      { name: 'emoji_android/info.json', data: INFO },
      ...Array.from({ length: 33 }, (_, i) => ({ name: `emoji_android/static/total${i}.png`, data: PNG, method: 8, size: 1048576 }))
    ]
    await reject(zip(many), /total size/i)
  })

  it('rejects output close failures, removes the created file and closes archive', async () => {
    const { archive, destination } = await fixture(zip(parts()))
    const open = fs.open
    let archiveClosed = false
    let outputClosed = false
    vi.spyOn(fs, 'open').mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args)
      const close = handle.close.bind(handle)
      if (args[0] === archive)
        handle.close = async () => {
          await close()
          archiveClosed = true
        }
      else
        handle.close = async () => {
          await close()
          outputClosed = true
          throw new Error('output close failure')
        }
      return handle
    })
    await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow(/output close failure/)
    expect(archiveClosed).toBe(true)
    expect(outputClosed).toBe(true)
    await expect(fs.stat(join(destination, 'emoji_android/info.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('rejects CRC corruption and unlinks the partially written file', async () => {
    const data = zip(parts())
    const start = 30 + Buffer.byteLength(parts()[0].name)
    data[start + 30 + Buffer.byteLength(parts()[1].name)] ^= 1
    const { archive, destination } = await fixture(data)
    await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow(/CRC/i)
    await expect(fs.stat(join(destination, 'emoji_android/info.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('rejects truncated archives, malformed deflate bodies and size lies', async () => {
    const data = zip(parts(8))
    await reject(data.subarray(0, data.length - 1))
    const start = 30 + Buffer.byteLength(parts()[0].name)
    const bad = Buffer.from(data)
    bad[start + 30 + Buffer.byteLength(parts()[1].name)] = 0xff
    await reject(bad)
    await reject(zip([...parts().slice(0, 3), { name: 'emoji_android/static/size.png', data: PNG, size: PNG.length + 1 }]), /size/i)
  })

  it('rejects declared and actual zip bombs', async () => {
    await reject(zip([...parts().slice(0, 3), { name: 'emoji_android/static/bomb.png', data: PNG, size: 1048577 }]), /limit|size/i)
    const data = zip([
      { name: 'emoji_android/info.json', data: INFO },
      {
        name: 'emoji_android/static/bomb.png',
        data: Buffer.alloc(1048577, 65),
        method: 8,
        size: 16
      }
    ])
    const { archive, destination } = await fixture(data)
    await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow(/limit|size/i)
    await expect(fs.stat(join(destination, 'emoji_android/static/bomb.png'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it.each([
    '../escape.png',
    '/absolute.png',
    'emoji_android/static/../escape.png',
    'emoji_android\\static\\bad.png',
    'emoji_android/static/a\0.png',
    'https://evil.test/a.png',
    'emoji_android//static/a.png',
    'emoji_android/./static/a.png',
    'emoji_android/static/a.txt',
    'other/info.json',
    'emoji_android/static/💥.png'
  ])('rejects unsafe/unsupported entry %s even alongside good entries', async (name) => {
    await reject(zip([...parts(), { name, data: PNG }]))
  })

  it('rejects duplicate normalized paths and PNG basenames', async () => {
    await reject(zip([...parts(), parts()[3]]), /duplicate/i)
    await reject(zip([...parts(), { name: 'emoji_android/static/sub/dengchang.png', data: PNG }]))
    await reject(zip(parts().filter((part) => !part.name.endsWith('info.json'))), /info/i)
    await reject(zip([...parts(), { name: 'emoji_android/static/info.json', data: INFO }]))
  })

  it('rejects unsupported methods, encryption, symlinks, zip64 and multidisk', async () => {
    await reject(zip([{ name: 'emoji_android/info.json', data: INFO, method: 12 }]), /method|unsupported/i)
    await reject(zip([{ name: 'emoji_android/info.json', data: INFO, flags: 1 }]), /encrypt|flag/i)
    await reject(zip([...parts(), { name: 'emoji_android/static/link.png', data: PNG, attrs: (0o120777 << 16) >>> 0 }]), /symlink|type/i)
    const multi = zip(parts())
    multi.writeUInt16LE(1, multi.length - 18)
    await reject(multi, /disk/i)
    const zip64 = zip(parts())
    zip64.writeUInt32LE(0xffffffff, centralStart(zip64) + 20)
    await reject(zip64, /ZIP64|size|limit/i)
  })

  it('rejects central counts, offsets, local header name/method/flags mismatches', async () => {
    const count = zip(parts())
    count.writeUInt16LE(4, count.length - 12)
    count.writeUInt16LE(4, count.length - 14)
    await reject(count)
    const offset = zip(parts())
    offset.writeUInt32LE(offset.length + 1, centralStart(offset) + 42)
    await reject(offset)
    const name = zip(parts())
    name[30] = 120
    await reject(name, /local|name/i)
    const method = zip(parts())
    method.writeUInt16LE(8, 8)
    await reject(method, /local|method/i)
    const flags = zip(parts())
    flags.writeUInt16LE(1, 6)
    await reject(flags, /local|flag/i)
    const descriptor = zip(parts(8, true))
    const firstEnd = 30 + Buffer.byteLength(parts()[0].name)
    const infoBody = firstEnd + 30 + Buffer.byteLength(parts()[1].name)
    descriptor.writeUInt32LE(0, infoBody + deflateRawSync(INFO).length + 4)
    await reject(descriptor, /descriptor|CRC/i)
  })

  it('rejects empty input, zero-size files, malformed UTF-8 and oversize metadata', async () => {
    await reject(Buffer.alloc(0))
    await reject(zip([]))
    await reject(zip([{ name: 'emoji_android/info.json' }]), /empty|size/i)
    const invalid = zip(parts())
    invalid[centralStart(invalid) + 46] = 255
    await reject(invalid, /UTF|name/i)
    const tooMany = Array.from({ length: 2001 }, (_, i) => ({ name: `emoji_android/static/a${i}.png`, data: PNG }))
    await reject(zip(tooMany), /count|limit/i)
    const compressed = zip(parts())
    compressed.writeUInt32LE(32 * 1024 * 1024 + 1, centralStart(compressed) + 46 + Buffer.byteLength(parts()[0].name) + 20)
    await reject(compressed, /limit|size|bound/i)
  })

  it('requires a real destination directory and refuses existing files/parent symlinks', async () => {
    const { root, archive, destination } = await fixture(zip(parts()))
    const link = join(root, 'link')
    await fs.symlink(destination, link)
    await expect(extractDouyinEmojiArchive(archive, link)).rejects.toThrow(/directory|symlink/i)
    await fs.mkdir(join(destination, 'emoji_android'))
    const target = join(destination, 'emoji_android/info.json')
    await fs.writeFile(target, 'keep')
    await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow()
    expect(await fs.readFile(target, 'utf8')).toBe('keep')
    await fs.rm(join(destination, 'emoji_android'), { recursive: true })
    const outside = join(root, 'outside')
    await fs.mkdir(outside)
    await fs.symlink(outside, join(destination, 'emoji_android'))
    await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow(/directory|symlink/i)
    expect(await fs.readdir(outside)).toEqual([])
  })

  it('propagates close errors after successful streaming instead of swallowing them', async () => {
    const { archive, destination } = await fixture(zip(parts(8)))
    const open = fs.open
    let closed = false
    vi.spyOn(fs, 'open').mockImplementation(async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args)
      if (args[0] === archive) {
        const close = handle.close.bind(handle)
        handle.close = async () => {
          await close()
          closed = true
          throw new Error('injected close failure')
        }
      }
      return handle
    })
    await expect(extractDouyinEmojiArchive(archive, destination)).rejects.toThrow(/close failure/)
    expect(closed).toBe(true)
  })
})
