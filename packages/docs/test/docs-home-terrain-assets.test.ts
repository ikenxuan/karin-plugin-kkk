import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'

import { describe, expect, it } from 'vitest'

import { HOME_GROUND, HOME_GROUND_NORMAL_PARTS } from '../lib/home-ground'
import groundAssets from '../lib/home-ground-assets.json'
import { createHomeLoadProgress, HOME_WORLD_ASSETS } from '../lib/home-loading'

const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const { imageSize } = docsRequire('image-size')
const sharp = createRequire(docsRequire.resolve('next/package.json'))('sharp')
const newGroundAssets = [HOME_GROUND.color, HOME_GROUND.roughness, HOME_GROUND.normal]
const heightAsset = '/home-world/rocks-ground-06-8k-height-2k.webp'
const assetUrl = (path: string) => new URL(`../public${path}`, import.meta.url)
const materialBytes = (path: string) => {
  const entry = Object.values(groundAssets).find((entry) => entry.asset === path)!
  return Buffer.concat(('parts' in entry ? entry.parts : [{ asset: path }]).map((part) => readFileSync(assetUrl(part.asset))))
}

describe('provided rocks_ground_06 material assets', () => {
  it('waits for the new normal map to decode before revealing the prepared scene', () => {
    const load = createHomeLoadProgress()
    load.moduleReady()
    load.scenePrepared()
    load.sceneFrame(1)
    for (const path of HOME_WORLD_ASSETS) {
      if (path !== HOME_GROUND.normal) load.assetReady(path)
    }
    expect(load.getSnapshot().ready).toBe(false)
    load.assetReady(HOME_GROUND.normal)
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: false })
  })

  it.each([HOME_GROUND.color, HOME_GROUND.roughness])('keeps every native 8K image pixel at %s', async (path) => {
    expect(HOME_WORLD_ASSETS).toContain(path)
    const bytes = materialBytes(path)
    const metadata = await sharp(bytes).metadata()
    expect(metadata).toMatchObject({ width: 8192, height: 8192 })
    if (path === HOME_GROUND.color) {
      // Sharp does not expose AVIF subsampling. Read the AV1 codec's X/Y subsampling flags.
      const config = bytes.indexOf(Buffer.from('av1C'))
      expect(config).toBeGreaterThan(0)
      expect((bytes[config + 6]! >> 3) & 1).toBe(0)
      expect((bytes[config + 6]! >> 2) & 1).toBe(0)
    }
  })

  it('retains every authored normal mip and transcodable GPU block', () => {
    const path = HOME_GROUND.normal
    expect(HOME_WORLD_ASSETS).toContain(path)
    const bytes = Buffer.concat(
      HOME_GROUND_NORMAL_PARTS.map((part) => {
        const bytes = readFileSync(assetUrl(part.asset))
        expect(bytes.length).toBe(part.bytes)
        expect(bytes.length).toBeLessThanOrEqual(4 * 1024 * 1024)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(part.sha256)
        return bytes
      })
    )
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(groundAssets.normal.sha256)
    expect([...bytes.subarray(0, 12)]).toEqual([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(bytes.readUInt32LE(20)).toBe(8192)
    expect(bytes.readUInt32LE(24)).toBe(8192)
    expect(bytes.readUInt32LE(40)).toBe(14)
    expect(bytes.readUInt32LE(44)).toBe(2)
    const dfd = bytes.readUInt32LE(48)
    expect(bytes[dfd + 12]).toBe(166) // UASTC
    expect(bytes[dfd + 14]).toBe(1)
    for (let level = 0; level < 14; level++) {
      const offset = 80 + level * 24
      const start = Number(bytes.readBigUInt64LE(offset))
      const length = Number(bytes.readBigUInt64LE(offset + 8))
      const uncompressed = Number(bytes.readBigUInt64LE(offset + 16))
      expect(start + length).toBeLessThanOrEqual(bytes.length)
      expect(uncompressed).toBe(Math.max(1, Math.ceil(8192 / 2 ** level / 4)) ** 2 * 16)
    }
    expect(bytes.length).toBeLessThan(100_000_000)
  })

  it('keeps height sampling lossless and linear without uploading an unnecessary 8K displacement image', async () => {
    expect(HOME_WORLD_ASSETS).toContain(heightAsset)
    const bytes = readFileSync(assetUrl(heightAsset))
    expect(imageSize(bytes)).toMatchObject({ width: 2048, height: 2048 })
    expect((await sharp(bytes).metadata()).icc).toBeUndefined()
    const pixels: Buffer = await sharp(bytes).raw().toBuffer()
    for (let index = 0; index < pixels.length; index += 771) {
      expect(pixels[index]).toBe(pixels[index + 1])
      expect(pixels[index]).toBe(pixels[index + 2])
    }
    expect(HOME_WORLD_ASSETS).not.toContain('/home-world/rocks-ground-06-8k-height.png')
  })

  it('bounds native-resolution downloads without sending redundant RGB roughness blocks', () => {
    const terrainAssets = [...newGroundAssets, heightAsset, '/home-world/ground-rocky-light.webp', '/home-world/blue-noise.webp']
    const total = terrainAssets.reduce(
      (sum, path) => sum + (Object.values(groundAssets).find((entry) => entry.asset === path)?.bytes ?? statSync(assetUrl(path)).size),
      0
    )
    expect(total).toBeLessThan(140_000_000)
  })

  it('delivers every large material in cacheable chunks with an identical reconstructed hash', () => {
    const entry = groundAssets.normal
    expect(entry.parts.length).toBeGreaterThan(1)
    for (const part of entry.parts) expect(part.bytes).toBeLessThanOrEqual(4 * 1024 * 1024)
    const bytes = materialBytes(entry.asset)
    expect(bytes.length).toBe(entry.bytes)
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256)
  })
})
