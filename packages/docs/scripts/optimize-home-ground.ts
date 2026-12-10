import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'

/**
 * Run after prepare-home-ground.ts:
 * pnpm exec tsx packages/docs/scripts/optimize-home-ground.ts <original-8k-textures-directory>
 * Keeps all native pixels. Normal UASTC blocks and every authored mip are losslessly repacked.
 * Albedo uses high-quality AVIF 4:4:4; roughness copies the original JPEG without recompression.
 */
const sourceDirectory = resolve(process.argv[2] ?? '')
if (!process.argv[2]) throw new Error('Expected the original rocks_ground_06 8K textures directory')
const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const sharp = createRequire(docsRequire.resolve('next/package.json'))('sharp')
const outputDirectory = fileURLToPath(new URL('../public/home-world/', import.meta.url))
const manifestPath = fileURLToPath(new URL('../lib/home-ground-assets.json', import.meta.url))
const archiveDirectory = fileURLToPath(new URL('../../../.agents/tmp/ground-8k/delivery/', import.meta.url))
sharp.cache(false)
sharp.concurrency(4)
await mkdir(archiveDirectory, { recursive: true })

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
async function publish(kind: string, extension: string, bytes: Buffer, metadata: Record<string, unknown>, directory = outputDirectory) {
  const sha256 = hash(bytes)
  const asset = `/home-world/rocks-ground-06-8k-${kind}-${sha256.slice(0, 12)}.${extension}`
  await writeFile(join(directory, asset.split('/').at(-1)!), bytes)
  const result = { asset, width: 8192, height: 8192, bytes: bytes.length, sha256, ...metadata }
  console.info(JSON.stringify(result))
  return result
}

const originalColor = await readFile(join(sourceDirectory, 'rocks_ground_06_diff_8k.jpg'))
const originalRoughness = await readFile(join(sourceDirectory, 'rocks_ground_06_rough_8k.jpg'))
for (const bytes of [originalColor, originalRoughness]) {
  const metadata = await sharp(bytes).metadata()
  if (metadata.width !== 8192 || metadata.height !== 8192) throw new Error('Expected native 8192 × 8192 source images')
}
const colorBytes = await sharp(originalColor).removeAlpha().avif({ quality: 95, chromaSubsampling: '4:4:4', effort: 6 }).toBuffer()
const color = await publish('color', 'avif', colorBytes, {
  colorSpace: 'srgb',
  encoding: 'AVIF quality 95, 4:4:4, native 8K; GPU generates the complete linear-light mip chain',
  sourceSha256: hash(originalColor)
})
const roughness = await publish('roughness', 'jpg', originalRoughness, {
  colorSpace: '',
  encoding: 'Original supplied JPEG, copied byte-for-byte; worker expands to linear R8 and builds every mip',
  sourceSha256: hash(originalRoughness)
})

const normalInput = await readFile(join(outputDirectory, 'rocks-ground-06-8k-normal.ktx2')).catch((error: NodeJS.ErrnoException) => {
  if (error.code !== 'ENOENT') throw error
  return readFile(join(archiveDirectory, 'normal-before.ktx2'))
})
await writeFile(join(archiveDirectory, 'normal-before.ktx2'), normalInput)
const levels = normalInput.readUInt32LE(40)
if (normalInput.readUInt32LE(20) !== 8192 || normalInput.readUInt32LE(24) !== 8192 || levels !== 14 || normalInput.readUInt32LE(44) !== 2) {
  throw new Error('Expected the previously prepared 8K UASTC normal map and its complete Zstandard mip chain')
}
const chunks: Buffer[] = []
const starts: number[] = []
for (let level = 0; level < levels; level++) starts.push(Number(normalInput.readBigUInt64LE(80 + level * 24)))
const prefix = Buffer.from(normalInput.subarray(0, Math.min(...starts)))
let offset = prefix.length
// KTX2 stores the smallest mip first. Preserve metadata, blocks, mip sizes and colour space exactly.
for (let level = levels - 1; level >= 0; level--) {
  const index = 80 + level * 24
  const length = Number(normalInput.readBigUInt64LE(index + 8))
  const raw = zstdDecompressSync(normalInput.subarray(starts[level]!, starts[level]! + length))
  const compressed = zstdCompressSync(raw, { params: { [constants.ZSTD_c_compressionLevel]: 19 } })
  if (!zstdDecompressSync(compressed).equals(raw)) throw new Error(`Normal mip ${level} failed lossless verification`)
  prefix.writeBigUInt64LE(BigInt(offset), index)
  prefix.writeBigUInt64LE(BigInt(compressed.length), index + 8)
  chunks.push(compressed)
  offset += compressed.length
}
const normalBytes = Buffer.concat([prefix, ...chunks])
const deliveredNormal = normalBytes.length < normalInput.length ? normalBytes : normalInput
const parts: Array<{ asset: string; bytes: number; sha256: string }> = []
const chunkBytes = 4 * 1024 * 1024
for (let start = 0; start < deliveredNormal.length; start += chunkBytes) {
  const bytes = deliveredNormal.subarray(start, start + chunkBytes)
  const sha256 = hash(bytes)
  const asset = `/home-world/rocks-ground-06-8k-normal-part${String(parts.length).padStart(2, '0')}-${sha256.slice(0, 12)}.bin`
  await writeFile(join(outputDirectory, asset.split('/').at(-1)!), bytes)
  parts.push({ asset, bytes: bytes.length, sha256 })
}
const normal = await publish(
  'normal',
  'ktx2',
  deliveredNormal,
  {
    colorSpace: '',
    encoding: 'Unchanged UASTC RGB XYZ blocks, 14 unchanged authored mips, lossless Zstandard 19 repacking',
    sourceSha256: hash(normalInput),
    sourceBytes: normalInput.length,
    parts
  },
  archiveDirectory
)
await writeFile(manifestPath, `${JSON.stringify({ color, roughness, normal }, null, 2)}\n`)
