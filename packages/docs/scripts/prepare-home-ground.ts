import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { FloatType } from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'

/**
 * pnpm exec tsx packages/docs/scripts/prepare-home-ground.ts <textures-directory> [<toktx-executable>]
 *
 * Requires KTX-Software 4.4.2 (https://github.com/KhronosGroup/KTX-Software/releases/tag/v4.4.2).
 * The optional executable defaults to the portable tool under .agents/tmp/ground-8k/ktx/bin.
 * No source assets, dependencies, runtime terrain parameters or camera settings are modified.
 * Three KTX2Loader: color = SRGBColorSpace; normal/roughness = NoColorSpace; flipY = false.
 * Normal samples remain ordinary OpenGL RGB XYZ; do not reconstruct Z from alpha or invert green.
 * Height images use NoColorSpace and TextureLoader's flipY=true. Use the same derived height
 * image for CPU sampling and GPU displacement, keeping the existing tiling, bias and amplitude.
 */
const sourceDirectory = process.argv[2]
if (!sourceDirectory) {
  throw new Error('Usage: pnpm exec tsx packages/docs/scripts/prepare-home-ground.ts <textures-directory> [<toktx-executable>]')
}

const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const sharp = createRequire(docsRequire.resolve('next/package.json'))('sharp')
const scratchDirectory = fileURLToPath(new URL('../../../.agents/tmp/ground-8k/', import.meta.url))
const outputDirectory = fileURLToPath(new URL('../public/home-world/', import.meta.url))
const tool = resolve(process.argv[3] ?? join(scratchDirectory, 'ktx/bin', process.platform === 'win32' ? 'toktx.exe' : 'toktx'))
const validationTool = join(dirname(tool), process.platform === 'win32' ? 'ktx.exe' : 'ktx')
const size = 8192
const prefix = 'rocks-ground-06-8k'
const sourceName = (kind: string) => join(resolve(sourceDirectory), `rocks_ground_06_${kind}_8k`)

type MapKind = 'color' | 'normal' | 'roughness'

sharp.cache(false)
sharp.concurrency(4)
await mkdir(scratchDirectory, { recursive: true })
await mkdir(outputDirectory, { recursive: true })

async function runTool(executable: string, args: string[]) {
  await new Promise<void>((complete, reject) => {
    const child = spawn(executable, args, {
      cwd: scratchDirectory,
      env: { ...process.env, TOKTX_OPTIONS: '' },
      stdio: 'inherit',
      windowsHide: true
    })
    child.once('error', reject)
    child.once('exit', (code) => (code === 0 ? complete() : reject(new Error(`${executable} exited with ${code}`))))
  })
}

async function describeFile(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return { bytes: (await stat(path)).size, sha256: hash.digest('hex') }
}

const srgbToLinear = Float32Array.from({ length: 256 }, (_, value) => {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
})
const toByte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255)
const linearToSrgb = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055)

/** Preserve floating-point averages between mip levels, avoiding repeated 8-bit rounding. */
function downsample(pixels: Buffer | Float32Array, width: number, channels: 1 | 3, kind: MapKind) {
  const nextWidth = width / 2
  const values = new Float32Array(nextWidth * nextWidth * channels)
  const bytes = Buffer.alloc(values.length)
  const read = (offset: number) => {
    const value = pixels[offset]!
    if (pixels instanceof Float32Array) return value
    if (kind === 'color') return srgbToLinear[value]!
    return kind === 'normal' ? (value / 255) * 2 - 1 : value / 255
  }

  for (let y = 0; y < nextWidth; y++) {
    for (let x = 0; x < nextWidth; x++) {
      const top = (y * 2 * width + x * 2) * channels
      const bottom = top + width * channels
      const output = (y * nextWidth + x) * channels
      for (let channel = 0; channel < channels; channel++) {
        values[output + channel] =
          (read(top + channel) + read(top + channels + channel) + read(bottom + channel) + read(bottom + channels + channel)) / 4
      }

      if (kind === 'normal') {
        const length = Math.hypot(values[output]!, values[output + 1]!, values[output + 2]!)
        if (length < 1e-8) {
          values[output] = 0
          values[output + 1] = 0
          values[output + 2] = 1
        } else {
          for (let channel = 0; channel < 3; channel++) values[output + channel]! /= length
        }
      }

      for (let channel = 0; channel < channels; channel++) {
        const value = values[output + channel]!
        bytes[output + channel] = toByte(kind === 'color' ? linearToSrgb(value) : kind === 'normal' ? value * 0.5 + 0.5 : value)
      }
    }
  }
  return { width: nextWidth, values, bytes }
}

async function writeMips(kind: MapKind, base: Buffer, channels: 1 | 3) {
  const directory = join(scratchDirectory, 'mips', kind)
  await mkdir(directory, { recursive: true })
  const paths: string[] = []
  let width = size
  let pixels: Buffer | Float32Array = base
  let bytes = base
  while (true) {
    const path = join(directory, `${width}.${channels === 1 ? 'pgm' : 'ppm'}`)
    await writeFile(path, [Buffer.from(`${channels === 1 ? 'P5' : 'P6'}\n${width} ${width}\n255\n`), bytes])
    paths.push(path)
    if (width === 1) break
    const next = downsample(pixels, width, channels, kind)
    width = next.width
    pixels = next.values
    bytes = next.bytes
  }
  return paths
}

/** Check the container and every mip in addition to the official validator. */
async function inspectKtx(path: string, kind: MapKind) {
  const buffer = await readFile(path)
  const magic = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a])
  const dfd = buffer.readUInt32LE(48)
  const levelCount = buffer.readUInt32LE(40)
  if (
    !buffer.subarray(0, 12).equals(magic) ||
    buffer.readUInt32LE(12) !== 0 ||
    buffer.readUInt32LE(20) !== size ||
    buffer.readUInt32LE(24) !== size ||
    levelCount !== 14 ||
    buffer.readUInt32LE(44) !== 2 ||
    buffer[dfd + 12] !== 166 ||
    buffer[dfd + 13] !== (kind === 'color' ? 1 : 0) ||
    buffer[dfd + 14] !== (kind === 'color' ? 2 : 1)
  ) {
    throw new Error(`Unexpected dimensions, mip count, UASTC/Zstd format or color space in ${path}`)
  }

  const metadata: Record<string, string> = {}
  let offset = buffer.readUInt32LE(56)
  const end = offset + buffer.readUInt32LE(60)
  while (offset < end) {
    const length = buffer.readUInt32LE(offset)
    const entry = buffer.subarray(offset + 4, offset + 4 + length)
    const separator = entry.indexOf(0)
    metadata[entry.subarray(0, separator).toString()] = entry
      .subarray(separator + 1)
      .toString()
      .replace(/\0+$/, '')
    offset += 4 + Math.ceil(length / 4) * 4
  }
  if (metadata.KTXorientation !== 'ru') throw new Error(`Expected bottom-first KTX rows in ${path}`)

  const mipSizes: number[] = []
  const mipCompressedBytes: number[] = []
  let gpuBytesAt8bpp = 0
  for (let level = 0; level < levelCount; level++) {
    const width = size / 2 ** level
    const entry = 80 + level * 24
    const start = Number(buffer.readBigUInt64LE(entry))
    const compressedBytes = Number(buffer.readBigUInt64LE(entry + 8))
    const bytes = Number(buffer.readBigUInt64LE(entry + 16))
    const expected = Math.max(1, Math.ceil(width / 4)) ** 2 * 16
    if (bytes !== expected || start + compressedBytes > buffer.length) throw new Error(`Invalid mip ${level} in ${path}`)
    gpuBytesAt8bpp += bytes
    mipSizes.push(width)
    mipCompressedBytes.push(compressedBytes)
  }
  return { mipSizes, mipCompressedBytes, gpuBytesAt8bpp, metadata }
}

async function encodeMap(kind: MapKind, bytes: Buffer, channels: 1 | 3) {
  const path = join(outputDirectory, `${prefix}-${kind}.ktx2`)
  let container: Awaited<ReturnType<typeof inspectKtx>> | undefined
  try {
    container = await inspectKtx(path, kind)
  } catch {
    // Resume interrupted conversions, but never reuse an incomplete container.
  }
  if (!container) {
    console.info(`Preparing full 8192 × 8192 ${kind} and 14 explicit mip levels`)
    const mips = await writeMips(kind, bytes, channels)
    await runTool(tool, [
      '--t2',
      '--2d',
      '--mipmap',
      '--encode',
      'uastc',
      '--uastc_quality',
      '2',
      '--uastc_rdo_l',
      '0.5',
      '--zcmp',
      '9',
      '--threads',
      '6',
      '--assign_oetf',
      kind === 'color' ? 'srgb' : 'linear',
      '--assign_primaries',
      kind === 'color' ? 'bt709' : 'none',
      '--lower_left_maps_to_s0t0',
      '--target_type',
      'RGB',
      ...(kind === 'normal' ? ['--normal_mode', '--input_swizzle', 'rgb1'] : []),
      path,
      ...mips
    ])
    container = await inspectKtx(path, kind)
  } else console.info(`Reusing validated full-resolution ${kind}`)
  await runTool(validationTool, ['validate', path])
  const description = {
    asset: `/home-world/${prefix}-${kind}.ktx2`,
    width: size,
    height: size,
    format: 'KTX2 / Basis UASTC LDR 4×4 RGB / Zstandard',
    colorSpace: kind === 'color' ? 'SRGBColorSpace' : 'NoColorSpace',
    srgb: kind === 'color',
    flipY: false,
    rows: 'bottom-first',
    ...((kind === 'normal' || kind === 'roughness') && { sample: kind === 'normal' ? 'normalize(texture.rgb * 2.0 - 1.0)' : 'texture.r' }),
    ...container,
    ...(await describeFile(path))
  }
  console.info(description.asset, description.bytes)
  return description
}

async function prepareNormal() {
  console.info('Decoding the original 8K EXR as linear Float32 data')
  const input = await readFile(`${sourceName('nor_gl')}.exr`)
  const exr = new EXRLoader().setDataType(FloatType).parse(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength))
  if (exr.width !== size || exr.height !== size || !(exr.data instanceof Float32Array)) throw new Error('Expected an 8K Float32 normal EXR')
  const bytes = Buffer.alloc(size * size * 3)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // EXRLoader emits bottom-first scanlines. Match the top-first JPG/PNG intermediate maps.
      const source = ((size - 1 - y) * size + x) * 4
      const output = (y * size + x) * 3
      const nx = exr.data[source]! * 2 - 1
      const ny = exr.data[source + 1]! * 2 - 1
      const nz = exr.data[source + 2]! * 2 - 1
      const length = Math.hypot(nx, ny, nz)
      if (!Number.isFinite(length) || length < 1e-8) throw new Error(`Invalid normal at ${x}, ${y}`)
      bytes[output] = toByte((nx / length) * 0.5 + 0.5)
      bytes[output + 1] = toByte((ny / length) * 0.5 + 0.5)
      bytes[output + 2] = toByte((nz / length) * 0.5 + 0.5)
    }
  }
  return bytes
}

async function prepareHeight() {
  const inputPath = `${sourceName('disp')}.png`
  const originalPath = join(scratchDirectory, `${prefix}-height.png`)
  await copyFile(inputPath, originalPath)
  const { data, info } = await sharp(inputPath)
    .removeAlpha()
    .toColourspace('grey16')
    .raw({ depth: 'ushort' })
    .toBuffer({ resolveWithObject: true })
  if (info.width !== size || info.height !== size || info.channels !== 1 || info.depth !== 'ushort') {
    throw new Error('Expected original 8192 × 8192 single-channel 16-bit height samples')
  }
  const original = new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2)
  const results: Array<{
    asset: string
    width: number
    height: number
    format: string
    colorSpace: string
    srgb: boolean
    flipY: boolean
    rows: string
    bytes: number
    sha256: string
  }> = []

  for (const width of [1024, 2048]) {
    const factor = size / width
    const values = new Uint16Array(width * width)
    const bytes = Buffer.alloc(values.length)
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0
        for (let dy = 0; dy < factor; dy++) {
          const row = (y * factor + dy) * size + x * factor
          for (let dx = 0; dx < factor; dx++) sum += original[row + dx]!
        }
        const value = sum / (factor * factor)
        values[y * width + x] = Math.round(value)
        bytes[y * width + x] = Math.round(value / 257)
      }
    }
    const label = `${width / 1024}k`
    const pngPath = join(scratchDirectory, `${prefix}-height-${label}-16bit.png`)
    const webpPath = join(width === 2048 ? outputDirectory : scratchDirectory, `${prefix}-height-${label}.webp`)
    await sharp(values, { raw: { width, height: width, channels: 1 } })
      .pipelineColourspace('grey16')
      .toColourspace('grey16')
      .png({ compressionLevel: 9 })
      .toFile(pngPath)
    await sharp(bytes, { raw: { width, height: width, channels: 1 } })
      .webp({ lossless: true, effort: 6 })
      .toFile(webpPath)
    if (width === 2048) {
      results.push({
        asset: `/home-world/${prefix}-height-${label}.webp`,
        width,
        height: width,
        format: 'Lossless 8-bit RGB WebP; identical RGB channels; samples / 255',
        colorSpace: 'NoColorSpace',
        srgb: false,
        flipY: true,
        rows: 'top-first',
        ...(await describeFile(webpPath))
      })
    }
  }
  return results
}

await runTool(tool, ['--version'])
const sourceFiles = [`${sourceName('diff')}.jpg`, `${sourceName('nor_gl')}.exr`, `${sourceName('rough')}.jpg`, `${sourceName('disp')}.png`]
const sources = await Promise.all(sourceFiles.map(async (path) => ({ file: path.split(/[\\/]/).at(-1), ...(await describeFile(path)) })))
for (const path of [sourceFiles[0]!, sourceFiles[2]!, sourceFiles[3]!]) {
  const metadata = await sharp(path).metadata()
  if (metadata.width !== size || metadata.height !== size) throw new Error(`Expected original 8K texture: ${path}`)
}

const color = await sharp(sourceFiles[0]!).removeAlpha().raw().toBuffer()
if (color.length !== size * size * 3) throw new Error('Expected 8K RGB color samples')
const colorAsset = await encodeMap('color', color, 3)
const roughness = await sharp(sourceFiles[2]!).toColourspace('b-w').raw().toBuffer()
if (roughness.length !== size * size) throw new Error('Expected 8K grayscale roughness samples')
const roughnessAsset = await encodeMap('roughness', roughness, 1)
const normalAsset = await encodeMap('normal', await prepareNormal(), 3)
const heightAssets = await prepareHeight()

const manifest = {
  source: 'Poly Haven rocks_ground_06, original 8K textures supplied by the user',
  sources,
  encoder: {
    name: 'toktx / KTX-Software 4.4.2',
    uastcQuality: 2,
    uastcRdoLambda: 0.5,
    rdoMultithreading: true,
    zstandardLevel: 9,
    threads: 6,
    note: 'Resumed containers keep their original codec settings in each asset’s KTXwriterScParams metadata.'
  },
  algorithms: {
    color: 'Original 8K RGB8 base. IEC 61966-2-1 decode, 2×2 linear-light box average with Float32 mip intermediates, sRGB encode.',
    normal:
      'EXRLoader Float32, bottom-first → top-first, OpenGL RGB XYZ → signed unit vector → RGB8. Mips average signed vectors and renormalize. Green is unchanged.',
    roughness:
      'Original linear grayscale8 base, 2×2 arithmetic box mean with Float32 mip intermediates. No gamma or color-profile conversion.',
    height:
      'Original 8K 16-bit PNG copied byte-for-byte. Each 1K/2K texel is the arithmetic mean of its original 8×8/4×4 block. Round to UNORM16 or UNORM8; no gamma, stretch or normalization.'
  },
  consumption: {
    ktx2: {
      loader: 'Three KTX2Loader, setTranscoderPath() and detectSupport(renderer) before loading',
      colorSpace: 'SRGBColorSpace for color; NoColorSpace for normal/roughness (already encoded in the KTX2 DFD)',
      flipY: false,
      orientation: 'KTXorientation=ru. Actual rows are bottom-first, matching TextureLoader flipY=true without any shader/UV change.',
      wrap: 'RepeatWrapping on S and T',
      filtering: 'LinearMipmapLinearFilter / LinearFilter; supplied mip levels; generateMipmaps=false',
      normal: 'RGB XYZ OpenGL normal; sample RGB, map to [-1,1], normalize. No alpha reconstruction or green inversion.',
      gpuFormats:
        'KTX2Loader selects ASTC 4×4 or BC7 when available, otherwise a supported ETC/S3TC target; uncompressed RGBA8 is its final fallback.'
    },
    height: {
      runtime:
        'Use the 2K lossless WebP for both existing CPU sampler and TextureLoader GPU displacement; archive 1K intermediates offline.',
      precision: '16-bit PNG copies are numeric UNORM16 archives; browser TextureLoader/canvas expose only 8-bit image samples.',
      colorSpace: 'NoColorSpace',
      flipY: true,
      rows: 'top-first',
      geometry: 'Keep the existing camera, broad terrain, UV tiling, displacement bias and amplitude unchanged.'
    }
  },
  assets: [colorAsset, normalAsset, roughnessAsset, ...heightAssets]
}
await writeFile(join(outputDirectory, `${prefix}-manifest.json`), `${JSON.stringify(manifest, null, 2)}\n`)
console.info(
  JSON.stringify(
    manifest.assets.map(({ asset, width, height, bytes }) => ({ asset, width, height, bytes })),
    null,
    2
  )
)
