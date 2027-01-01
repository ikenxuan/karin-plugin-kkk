import { constants } from 'node:fs'
import { lstat, mkdir, open, unlink } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { Transform, Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { TextDecoder } from 'node:util'
import { createInflateRaw } from 'node:zlib'

const TOTAL_LIMIT = 32 * 1024 * 1024
const FILE_LIMIT = 1024 * 1024
const ENTRY_LIMIT = 2000
const CHUNK = 64 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })
const fail = (message: string): never => {
  throw new Error(`Invalid emoji ZIP: ${message}`)
}
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let value = byte
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value >>> 0
})

type Entry = {
  name: string
  rawName: Buffer
  directory: boolean
  flags: number
  method: number
  crc: number
  compressed: number
  size: number
  offset: number
  start: number
  end: number
}

// Buffers are bounded (EOCD <= 65,557 bytes, one metadata record <= 64 KiB,
// one stream chunk <= 64 KiB). This is not zero-RAM extraction: only small
// metadata and paths survive between entries, never archive/PNG/base64 bodies.
const readAt = async (file: FileHandle, offset: number, length: number, bound: number): Promise<Buffer> => {
  if (length < 0 || length > 65557 || offset < 0 || offset + length > bound) fail('read bounds')
  const data = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const { bytesRead } = await file.read(data, done, length - done, offset + done)
    if (!bytesRead) fail('truncated metadata')
    done += bytesRead
  }
  return data
}

const checkExtra = (extra: Buffer): void => {
  let offset = 0
  while (offset < extra.length) {
    if (offset + 4 > extra.length) fail('truncated extra field')
    const id = extra.readUInt16LE(offset)
    const size = extra.readUInt16LE(offset + 2)
    if (id === 1) fail('ZIP64 unsupported')
    if (offset + 4 + size > extra.length) fail('extra field bounds')
    offset += 4 + size
  }
}

const checkFlags = (flags: number, method: number): void => {
  if (flags & (1 | 0x40 | 0x2000)) fail('encrypted entries unsupported')
  if (flags & ~(0x800 | 8 | (method === 8 ? 6 : 0))) fail('unsupported flags')
  if (method !== 0 && method !== 8) fail('unsupported method')
}

const decodeName = (raw: Buffer): string => {
  if (!raw.length || raw.length > 1024) fail('filename length')
  let name: string
  try {
    name = decoder.decode(raw)
  } catch {
    return fail('invalid UTF-8 filename')
  }
  if (
    name.includes('\\') ||
    name.includes('\0') ||
    name.startsWith('/') ||
    name.includes(':') ||
    name.split('/').some((part, i, all) => part === '.' || part === '..' || (!part && i !== all.length - 1))
  ) {
    fail('unsafe filename')
  }
  if (name !== name.normalize('NFC')) fail('non-normalized filename')
  const allowed =
    name === 'emoji_android/' ||
    name === 'emoji_android/static/' ||
    name === 'emoji_android/info.json' ||
    /^emoji_android\/static\/[\p{L}\p{N}_.-]+\.png$/u.test(name)
  if (!allowed) fail('unsupported filename')
  return name
}

const readDirectory = async (file: FileHandle, archiveSize: number): Promise<{ entries: Entry[]; centralOffset: number }> => {
  if (archiveSize < 22 || archiveSize > TOTAL_LIMIT) fail('archive size limit')
  const tailOffset = Math.max(0, archiveSize - 65557)
  const tail = await readAt(file, tailOffset, archiveSize - tailOffset, archiveSize)
  let end = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) !== 0x06054b50 || i + 22 + tail.readUInt16LE(i + 20) !== tail.length) continue
    const offset = tail.readUInt32LE(i + 16)
    const size = tail.readUInt32LE(i + 12)
    // The real central directory must abut EOCD, not a signature in its comment.
    if (offset !== 0xffffffff && size !== 0xffffffff && offset + size !== tailOffset + i) continue
    // Keep the earliest candidate: any EOCD-shaped bytes in the real comment
    // follow the real end record, even when their length/offset fields are forged.
    end = i
  }
  if (end < 0) fail('missing or truncated EOCD')
  const count = tail.readUInt16LE(end + 10)
  const centralSize = tail.readUInt32LE(end + 12)
  const centralOffset = tail.readUInt32LE(end + 16)
  if (count === 0xffff || centralOffset === 0xffffffff || centralSize === 0xffffffff) fail('ZIP64 unsupported')
  if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) || tail.readUInt16LE(end + 8) !== count) fail('multidisk unsupported')
  if (!count || count > ENTRY_LIMIT) fail('entry count limit')
  if (centralSize < 46 * count || centralOffset + centralSize !== tailOffset + end) fail('central directory bounds')
  const entries: Entry[] = []
  const names = new Set<string>()
  const basenames = new Set<string>()
  let offset = centralOffset
  let compressedTotal = 0
  let extractedTotal = 0
  let infoCount = 0
  const centralEnd = centralOffset + centralSize
  for (let i = 0; i < count; i++) {
    const header = await readAt(file, offset, 46, centralEnd)
    if (header.readUInt32LE(0) !== 0x02014b50) fail('central count/signature mismatch')
    const nameLength = header.readUInt16LE(28)
    const extraLength = header.readUInt16LE(30)
    const commentLength = header.readUInt16LE(32)
    const recordSize = 46 + nameLength + extraLength + commentLength
    if (recordSize > CHUNK) fail('central entry metadata limit')
    const metadata = await readAt(file, offset + 46, recordSize - 46, centralEnd)
    const rawName = Buffer.from(metadata.subarray(0, nameLength))
    const name = decodeName(rawName)
    checkExtra(metadata.subarray(nameLength, nameLength + extraLength))
    if (names.has(name)) fail('duplicate normalized filename')
    names.add(name)
    const flags = header.readUInt16LE(8)
    const method = header.readUInt16LE(10)
    checkFlags(flags, method)
    const compressed = header.readUInt32LE(20)
    const size = header.readUInt32LE(24)
    const localOffset = header.readUInt32LE(42)
    if ([compressed, size, localOffset].includes(0xffffffff)) fail('ZIP64 size/offset unsupported')
    if (header.readUInt16LE(34)) fail('multidisk entry unsupported')
    const mode = header.readUInt32LE(38) >>> 16
    const type = mode & 0o170000
    if (type === 0o120000) fail('symlink entries unsupported')
    const directory = name.endsWith('/')
    if (type && type !== (directory ? 0o040000 : 0o100000)) fail('unsupported entry type')
    if (header.readUInt32LE(38) & 0x10 && !directory) fail('directory attribute mismatch')
    if (directory) {
      if (size || compressed || method || header.readUInt32LE(16)) fail('invalid directory size')
    } else {
      if (!size || !compressed || size > FILE_LIMIT) fail('empty file or file size limit')
      if (method === 0 && size !== compressed) fail('stored size mismatch')
      if (name === 'emoji_android/info.json') infoCount++
      else {
        const basename = name.slice(name.lastIndexOf('/') + 1)
        if (basenames.has(basename)) fail('duplicate PNG basename')
        basenames.add(basename)
      }
    }
    compressedTotal += compressed
    extractedTotal += size
    if (compressedTotal > TOTAL_LIMIT || extractedTotal > TOTAL_LIMIT) fail('total size limit')
    if (localOffset + 30 > centralOffset) fail('local header offset bounds')
    entries.push({
      name,
      rawName,
      directory,
      flags,
      method,
      compressed,
      size,
      offset: localOffset,
      crc: header.readUInt32LE(16),
      start: 0,
      end: 0
    })
    offset += recordSize
  }
  if (offset !== centralEnd) fail('central count/size mismatch')
  if (infoCount !== 1 || !basenames.size) fail('exactly one info.json and nonempty PNG set required')
  return { entries, centralOffset }
}

const checkLocalHeaders = async (file: FileHandle, entries: Entry[], centralOffset: number): Promise<void> => {
  for (const entry of entries) {
    const header = await readAt(file, entry.offset, 30, centralOffset)
    if (header.readUInt32LE(0) !== 0x04034b50) fail('local header signature')
    if (header.readUInt16LE(6) !== entry.flags || header.readUInt16LE(8) !== entry.method) fail('local method/flags mismatch')
    const nameLength = header.readUInt16LE(26)
    const extraLength = header.readUInt16LE(28)
    if (30 + nameLength + extraLength > CHUNK) fail('local metadata limit')
    const metadata = await readAt(file, entry.offset + 30, nameLength + extraLength, centralOffset)
    if (!metadata.subarray(0, nameLength).equals(entry.rawName)) fail('local filename mismatch')
    checkExtra(metadata.subarray(nameLength))
    const crc = header.readUInt32LE(14)
    const compressed = header.readUInt32LE(18)
    const size = header.readUInt32LE(22)
    if (compressed === 0xffffffff || size === 0xffffffff) fail('ZIP64 local size unsupported')
    if (entry.flags & 8) {
      if ((crc && crc !== entry.crc) || (compressed && compressed !== entry.compressed) || (size && size !== entry.size))
        fail('local descriptor size/CRC mismatch')
    } else if (crc !== entry.crc || compressed !== entry.compressed || size !== entry.size) fail('local size/CRC mismatch')
    entry.start = entry.offset + 30 + nameLength + extraLength
    entry.end = entry.start + entry.compressed
    if (entry.end > centralOffset) fail('compressed body bounds')
    if (entry.flags & 8) {
      const first = await readAt(file, entry.end, 4, centralOffset)
      const signature = first.readUInt32LE(0) === 0x08074b50
      const descriptor = await readAt(file, entry.end + (signature ? 4 : 0), 12, centralOffset)
      if (
        descriptor.readUInt32LE(0) !== entry.crc ||
        descriptor.readUInt32LE(4) !== entry.compressed ||
        descriptor.readUInt32LE(8) !== entry.size
      )
        fail('descriptor CRC/size mismatch')
      entry.end += signature ? 16 : 12
    }
  }
  const ordered = [...entries].sort((a, b) => a.offset - b.offset)
  let end = 0
  for (const entry of ordered) {
    if (entry.offset !== end) fail('overlapping or unaccounted local entry bounds')
    end = entry.end
  }
  if (end !== centralOffset) fail('unaccounted bytes before central directory')
}

const assertDirectory = async (path: string): Promise<void> => {
  const stat = await lstat(path)
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail('destination must be a real directory, not a symlink')
}

const ensureDirectory = async (destination: string, relative: string): Promise<void> => {
  let path = destination
  for (const segment of relative.split('/').filter(Boolean)) {
    path = join(path, segment)
    try {
      await mkdir(path, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    await assertDirectory(path)
  }
}

const streamEntry = async (archive: FileHandle, entry: Entry, path: string, total: { size: number }): Promise<void> => {
  let output: FileHandle | undefined
  let success = false
  try {
    output = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
    const body = Readable.from(
      (async function* () {
        let position = entry.start
        const end = entry.start + entry.compressed
        while (position < end) {
          const chunk = await readAt(archive, position, Math.min(CHUNK, end - position), end)
          position += chunk.length
          yield chunk
        }
      })(),
      { objectMode: false, highWaterMark: CHUNK }
    )
    let size = 0
    let crc = 0xffffffff
    const validate = new Transform({
      highWaterMark: CHUNK,
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length
        total.size += chunk.length
        if (size > FILE_LIMIT || size > entry.size || total.size > TOTAL_LIMIT) {
          callback(new Error('Invalid emoji ZIP: extracted size limit'))
          return
        }
        for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff]
        callback(null, chunk)
      },
      flush(callback) {
        if (size !== entry.size) callback(new Error('Invalid emoji ZIP: extracted size mismatch'))
        else if ((crc ^ 0xffffffff) >>> 0 !== entry.crc) callback(new Error('Invalid emoji ZIP: CRC32 mismatch'))
        else callback()
      }
    })
    const outputFile = output
    const target = new Writable({
      highWaterMark: CHUNK,
      write(chunk: Buffer, _encoding, callback) {
        void (async () => {
          let offset = 0
          while (offset < chunk.length) {
            const { bytesWritten } = await outputFile.write(chunk, offset, chunk.length - offset)
            if (!bytesWritten) fail('incomplete disk write')
            offset += bytesWritten
          }
        })().then(
          () => callback(),
          (error) => callback(error as Error)
        )
      }
    })
    if (entry.method === 8) {
      const inflate = createInflateRaw({ chunkSize: CHUNK })
      await pipeline(body, inflate, validate, target)
      if (inflate.bytesWritten !== entry.compressed) fail('compressed size mismatch')
    } else await pipeline(body, validate, target)
    await output.close()
    output = undefined
    success = true
  } finally {
    if (output) {
      try {
        await output.close()
      } finally {
        await unlink(path)
      }
    } else if (!success) {
      // An O_EXCL failure did not create this path: never unlink a preexisting file.
    }
  }
}

/** Extract only the fixed Android emoji layout into an already-created safe stage.
 * Both infoPath and PNG values are canonical POSIX paths relative to destination.
 * The caller removes the entire stage on any failure; each partial body is unlinked here.
 */
export const extractDouyinEmojiArchive = async (
  zipPath: string,
  destination: string
): Promise<{ infoPath: string; files: Map<string, string> }> => {
  const stage = resolve(destination)
  await assertDirectory(stage)
  const archive = await open(zipPath, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = await archive.stat()
    if (!stat.isFile()) fail('archive must be a regular file')
    const { entries, centralOffset } = await readDirectory(archive, stat.size)
    await checkLocalHeaders(archive, entries, centralOffset)
    const files = new Map<string, string>()
    const total = { size: 0 }
    let infoPath = ''
    for (const entry of entries) {
      if (entry.directory) {
        await ensureDirectory(stage, entry.name)
        continue
      }
      const parent = entry.name.slice(0, entry.name.lastIndexOf('/'))
      await ensureDirectory(stage, parent)
      await streamEntry(archive, entry, join(stage, entry.name), total)
      if (entry.name === 'emoji_android/info.json') infoPath = entry.name
      else files.set(entry.name.slice(entry.name.lastIndexOf('/') + 1), entry.name)
    }
    return { infoPath, files }
  } finally {
    await archive.close()
  }
}
