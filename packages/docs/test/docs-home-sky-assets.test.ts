import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'

import { describe, expect, it } from 'vitest'

import { createHomeLoadProgress, HOME_TEXTURE_DECODER_ASSETS, HOME_WORLD_ASSETS } from '../lib/home-loading'
import { HOME_SKY } from '../lib/home-sky'

const skyAsset = '/home-world/rogland-clear-night-8k.ktx2'
const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const { imageSize } = docsRequire('image-size')
const sharp = createRequire(docsRequire.resolve('next/package.json'))('sharp')
const assetUrl = (path: string) => new URL(`../public${path}`, import.meta.url)

describe('provided Rogland night sky', () => {
  it('waits for the HDR sky to decode before revealing the prepared world', () => {
    const load = createHomeLoadProgress()
    load.moduleReady()
    load.scenePrepared()
    load.sceneFrame(1)
    for (const path of HOME_WORLD_ASSETS) {
      if (path !== skyAsset) load.assetReady(path)
    }
    expect(load.getSnapshot().ready).toBe(false)
    load.assetProgress(skyAsset, 100, 100)
    expect(load.getSnapshot().ready).toBe(false)
    load.assetReady(skyAsset)
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: false })
  })

  it('retains the native 8K sky pixels in one mipmapped GPU-compressed texture', () => {
    expect(HOME_SKY.asset).toBe(skyAsset)
    const bytes = readFileSync(assetUrl(skyAsset))
    expect([...bytes.subarray(0, 12)]).toEqual([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a])
    const width = bytes.readUInt32LE(20)
    const height = bytes.readUInt32LE(24)
    const layers = bytes.readUInt32LE(32)
    expect(width).toBe(8192)
    expect(height).toBe(2048)
    expect(layers).toBe(0)
    expect(HOME_SKY.sourceWidth).toBe(8192)
    expect(HOME_SKY.skyHeight).toBe(1536)
    expect(bytes.readUInt32LE(40)).toBe(14)
    expect(bytes.readUInt32LE(44)).toBe(2) // UASTC + Zstandard
    expect(bytes.length).toBeLessThan(20_000_000)
  })

  it('uses a separate diffuse haze sample, without replacing the visible sky with a blurry image', async () => {
    const bytes = readFileSync(assetUrl(HOME_SKY.hazeAsset))
    expect(imageSize(bytes)).toMatchObject({ width: 1024, height: 192 })
    const metadata = await sharp(bytes).metadata()
    expect(metadata.icc).toBeUndefined()
    expect(metadata.hasAlpha).toBe(false)
  })

  it('retains unclipped radiance in the diffuse HDR sample before final tone mapping', async () => {
    const pixels: Buffer = await sharp(readFileSync(assetUrl(HOME_SKY.hazeAsset)))
      .raw()
      .toBuffer()
    let minimum = Infinity
    let maximum = -Infinity
    for (const value of pixels) {
      const radiance = 2 ** ((value / 255) * HOME_SKY.logRange + HOME_SKY.logMin)
      minimum = Math.min(minimum, radiance)
      maximum = Math.max(maximum, radiance)
    }
    expect(minimum).toBeLessThan(0.3)
    expect(maximum).toBeGreaterThan(1)
    expect(maximum).toBeLessThanOrEqual(8192)
  })

  it('registers both the sky and its decoder with real download and decode gates', () => {
    expect(HOME_WORLD_ASSETS).toContain(skyAsset)
    expect(HOME_WORLD_ASSETS).toContain(HOME_SKY.hazeAsset)
    for (const path of HOME_TEXTURE_DECODER_ASSETS) {
      expect(HOME_WORLD_ASSETS).toContain(path)
      expect(statSync(assetUrl(path)).size).toBeGreaterThan(10_000)
      const load = createHomeLoadProgress()
      load.moduleReady()
      load.scenePrepared()
      load.sceneFrame(1)
      for (const other of HOME_WORLD_ASSETS) if (other !== path) load.assetReady(other)
      expect(load.getSnapshot().ready).toBe(false)
      load.assetReady(path)
      expect(load.getSnapshot().ready).toBe(true)
    }
  })
})
