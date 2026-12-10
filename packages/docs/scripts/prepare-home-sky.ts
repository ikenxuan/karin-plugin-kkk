import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { HOME_SKY } from '../lib/home-sky'

const [sourcePath, encoderPath] = process.argv.slice(2)
if (!sourcePath || !encoderPath) throw new Error('Usage: pnpm exec tsx scripts/prepare-home-sky.ts <8k.hdr> <basisu.exe>')
const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const sharp = createRequire(docsRequire.resolve('next/package.json'))('sharp')
const temp = fileURLToPath(new URL('../../../.agents/tmp/sky-8k/', import.meta.url))
await mkdir(temp, { recursive: true })
const input = await readFile(sourcePath)
const headerEnd = input.indexOf('\n-Y ')
const dimensionsEnd = input.indexOf('\n', headerEnd + 1)
const dimensions = /-Y (\d+) \+X (\d+)/.exec(input.subarray(headerEnd, dimensionsEnd).toString('ascii'))
if (!dimensions || Number(dimensions[1]) !== HOME_SKY.sourceHeight || Number(dimensions[2]) !== HOME_SKY.sourceWidth) {
  throw new Error('Expected the provided 8192 × 4096 Rogland panorama')
}
let offset = dimensionsEnd + 1
const pixels = Buffer.alloc(HOME_SKY.sourceWidth * HOME_SKY.textureHeight * 3)
const scanline = new Uint8Array(HOME_SKY.sourceWidth * 4)
const logChannel = Float64Array.from({ length: 256 }, (_, value) => Math.log2(Math.max(value, 1) / 255))
const exponentScale = Float64Array.from({ length: 256 }, (_, value) => 2 ** (value - 128) / 255)
const hazeWidth = 1024
const hazeHeight = 192
const hazeScale = HOME_SKY.sourceWidth / hazeWidth
const hazeSum = new Float64Array(hazeWidth * hazeHeight * 3)
const mean = [0, 0, 0]
let totalWeight = 0
let peak = 0

for (let y = 0; y < HOME_SKY.skyHeight; y++) {
  if (input[offset++] !== 2 || input[offset++] !== 2 || input[offset++]! * 256 + input[offset++]! !== HOME_SKY.sourceWidth) {
    throw new Error(`Invalid RGBE scanline at row ${y}`)
  }
  for (let channel = 0; channel < 4; channel++) {
    let x = 0
    while (x < HOME_SKY.sourceWidth) {
      const code = input[offset++]!
      const count = code > 128 ? code - 128 : code
      if (!count || x + count > HOME_SKY.sourceWidth) throw new Error(`Invalid RGBE run at row ${y}`)
      const destination = channel * HOME_SKY.sourceWidth + x
      if (code > 128) scanline.fill(input[offset++]!, destination, destination + count)
      else {
        scanline.set(input.subarray(offset, offset + count), destination)
        offset += count
      }
      x += count
    }
  }
  const weight = Math.sin((Math.PI * (y + 0.5)) / HOME_SKY.sourceHeight)
  for (let x = 0; x < HOME_SKY.sourceWidth; x++) {
    const exponent = scanline[HOME_SKY.sourceWidth * 3 + x]!
    const hazeIndex = (Math.floor(y / hazeScale) * hazeWidth + Math.floor(x / hazeScale)) * 3
    totalWeight += weight
    for (let channel = 0; channel < 3; channel++) {
      const value = scanline[channel * HOME_SKY.sourceWidth + x]!
      const log = value === 0 ? HOME_SKY.logMin : logChannel[value]! + exponent - 128
      const encoded = Math.min(1, Math.max(0, (log - HOME_SKY.logMin) / HOME_SKY.logRange))
      pixels[(y * HOME_SKY.sourceWidth + x) * 3 + channel] = Math.round(encoded * 255)
      const radiance = value * exponentScale[exponent]!
      mean[channel]! += radiance * weight
      hazeSum[hazeIndex + channel]! += radiance / hazeScale ** 2
      peak = Math.max(peak, radiance)
    }
  }
  if (y % 768 === 0) console.info(`Decoded native HDR sky row ${y} / ${HOME_SKY.skyHeight}`)
}

const rowBytes = HOME_SKY.sourceWidth * 3
for (let y = HOME_SKY.skyHeight; y < HOME_SKY.textureHeight; y++) {
  pixels.copy(pixels, y * rowBytes, (HOME_SKY.skyHeight - 1) * rowBytes, HOME_SKY.skyHeight * rowBytes)
}
const skyPath = resolve(temp, 'sky.png')
await sharp(pixels, { raw: { width: HOME_SKY.sourceWidth, height: HOME_SKY.textureHeight, channels: 3 } })
  .png({ compressionLevel: 3 })
  .toFile(skyPath)

const outputPath = fileURLToPath(new URL(`../public${HOME_SKY.asset}`, import.meta.url))
await mkdir(dirname(outputPath), { recursive: true })
await new Promise<void>((complete, reject) => {
  const process = spawn(
    encoderPath,
    [
      '-file',
      skyPath,
      '-ktx2',
      '-uastc',
      '-uastc_level',
      '2',
      '-uastc_rdo_l',
      '0.5',
      '-linear',
      '-no_alpha',
      '-y_flip',
      '-mipmap',
      '-mip_filter',
      'kaiser',
      '-max_threads',
      '6',
      '-ktx2_zstandard_level',
      '9',
      '-output_file',
      outputPath
    ],
    { stdio: 'inherit', windowsHide: true }
  )
  process.on('error', reject)
  process.on('exit', (code) => (code === 0 ? complete() : reject(new Error(`Basis encoder exited with ${code}`))))
})
const haze = Buffer.alloc(hazeSum.length)
for (let index = 0; index < haze.length; index++) {
  const log = Math.log2(Math.max(2 ** HOME_SKY.logMin, hazeSum[index]!))
  haze[index] = Math.round(Math.min(1, Math.max(0, (log - HOME_SKY.logMin) / HOME_SKY.logRange)) * 255)
}
const hazePath = fileURLToPath(new URL(`../public${HOME_SKY.hazeAsset}`, import.meta.url))
await sharp(haze, { raw: { width: hazeWidth, height: hazeHeight, channels: 3 } })
  .webp({ lossless: true, effort: 6 })
  .toFile(hazePath)
const metadata = {
  source: sourcePath,
  sourceSha256: createHash('sha256').update(input).digest('hex'),
  sourceBytes: input.byteLength,
  sourceWidth: HOME_SKY.sourceWidth,
  sourceHeight: HOME_SKY.sourceHeight,
  skyHeight: HOME_SKY.skyHeight,
  textureWidth: HOME_SKY.sourceWidth,
  textureHeight: HOME_SKY.textureHeight,
  bytes: (await stat(outputPath)).size,
  hazeBytes: (await stat(hazePath)).size,
  sourcePeak: peak,
  skyIrradiance: mean.map((value) => value / totalWeight)
}
await writeFile(resolve(temp, 'metadata.json'), JSON.stringify(metadata, null, 2))
console.info(metadata)
