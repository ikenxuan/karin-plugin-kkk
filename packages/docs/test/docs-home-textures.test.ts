import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import type { WebGLRenderer } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createHomePreparationQueue, getHomePositionRenderTargetType } from '../lib/home-preparation'
import { buildHomeRoughnessMips } from '../lib/home-roughness-mips'
import { uploadHomeBitmapTexture } from '../lib/home-texture-upload'
import { fitHomeTextureToDevice, getHomeTextureBitmapResize } from '../lib/home-world-textures'

const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const { CompressedTexture, RGB_S3TC_DXT1_Format } = await import(pathToFileURL(docsRequire.resolve('three/src/Three.Core.js')).href)
const makeTexture = () => {
  const mipmaps = Array.from({ length: 5 }, (_, level) => {
    const width = 64 / 2 ** level
    return { width, height: width, data: new Uint8Array((width / 4) ** 2 * 8) }
  })
  return new CompressedTexture(mipmaps, 64, 64, RGB_S3TC_DXT1_Format)
}

afterEach(() => vi.unstubAllGlobals())

describe('cooperative native bitmap uploads', () => {
  class Bitmap {
    closed = false
    constructor(
      public width: number,
      public height: number,
      public pixels: Uint8Array
    ) {}
    close() {
      this.closed = true
    }
  }

  const makeUpload = async () => {
    const { Texture } = await import(pathToFileURL(docsRequire.resolve('three/src/Three.Core.js')).href)
    const bitmap = new Bitmap(
      16,
      19,
      Uint8Array.from({ length: 16 * 19 * 4 }, (_, index) => (index * 37) % 251)
    )
    const texture = new Texture(bitmap)
    const crops: Bitmap[] = []
    vi.stubGlobal('ImageBitmap', Bitmap)
    vi.stubGlobal('createImageBitmap', async (source: Bitmap, _x: number, y: number, width: number, height: number) => {
      const crop = new Bitmap(width, height, source.pixels.slice(y * width * 4, (y + height) * width * 4))
      crops.push(crop)
      return crop
    })
    return { bitmap, texture, crops }
  }

  it('preserves every native pixel and its orientation, bounds each transfer, and generates mips only after the last stripe', async () => {
    const { bitmap, texture, crops } = await makeUpload()
    const restored = new Uint8Array(bitmap.pixels.length)
    const lifetime = new AbortController()
    let turns = 0
    let allocations = 0
    const mipGenerations: number[] = []
    const queue = createHomePreparationQueue(lifetime.signal, async () => {
      turns++
    })
    const renderer: Pick<WebGLRenderer, 'initTexture' | 'copyTextureToTexture'> = {
      initTexture(target: typeof texture) {
        allocations++
        expect(target.source.dataReady).toBe(false)
        expect(target.mipmapsAutoUpdate).toBe(false)
      },
      copyTextureToTexture(source, target, _region, position) {
        const image = source.image as Bitmap
        expect(image.width * image.height).toBeLessThanOrEqual(64)
        const y = position?.y ?? 0
        restored.set(image.pixels, y * bitmap.width * 4)
        if (target.mipmapsAutoUpdate) mipGenerations.push(y + image.height)
      }
    }
    await uploadHomeBitmapTexture(renderer, texture, queue, lifetime.signal, 64)
    expect(allocations).toBe(1)
    expect(turns).toBeGreaterThan(1)
    expect(restored).toEqual(bitmap.pixels)
    expect(mipGenerations).toEqual([bitmap.height])
    expect(crops.every((crop) => crop.closed)).toBe(true)
    expect(bitmap.closed).toBe(false)
    expect(texture.source.dataReady).toBe(true)
    expect(texture.mipmapsAutoUpdate).toBe(true)
    expect(texture.generateMipmaps).toBe(true)
  })

  it('releases a decoded stripe and restores texture state when unmount cancels a pending upload', async () => {
    const { bitmap, texture, crops } = await makeUpload()
    const lifetime = new AbortController()
    let turns = 0
    const queue = createHomePreparationQueue(lifetime.signal, async () => {
      if (++turns === 2) lifetime.abort(new Error('unmounted'))
    })
    const renderer = { initTexture: vi.fn(), copyTextureToTexture: vi.fn() }
    await expect(uploadHomeBitmapTexture(renderer, texture, queue, lifetime.signal, 64)).rejects.toThrow('unmounted')
    expect(renderer.copyTextureToTexture).not.toHaveBeenCalled()
    expect(crops).toHaveLength(1)
    expect(crops[0]!.closed).toBe(true)
    expect(bitmap.closed).toBe(false)
    expect(texture.source.dataReady).toBe(true)
    expect(texture.mipmapsAutoUpdate).toBe(true)
  })
})

describe('device-compatible compressed scene textures', () => {
  it('keeps the native image and all mip levels when supported by the GPU', () => {
    const texture = makeTexture()
    const original = texture.mipmaps
    fitHomeTextureToDevice(texture, 128)
    expect(texture.image).toMatchObject({ width: 64, height: 64 })
    expect(texture.mipmaps).toBe(original)
  })

  it('starts at an existing smaller mip when the native image exceeds the actual hardware limit', () => {
    const texture = makeTexture()
    const originalMip = texture.mipmaps[2]
    fitHomeTextureToDevice(texture, 24)
    expect(texture.image).toMatchObject({ width: 16, height: 16 })
    expect(texture.mipmaps).toHaveLength(3)
    expect(texture.mipmaps[0]).toBe(originalMip)
    expect(texture.generateMipmaps).toBe(false)
  })

  it('rejects a texture with no compatible mip instead of uploading an invalid oversized image', () => {
    const texture = makeTexture()
    expect(() => fitHomeTextureToDevice(texture, 2)).toThrow('compatible mip')
  })
})

describe('mobile half-float render target support', () => {
  it('uses half-float position buffers when full-float color buffers are unavailable', () => {
    const requested: string[] = []
    const gl = {
      getExtension(name: string) {
        requested.push(name)
        return name === 'EXT_color_buffer_half_float' ? {} : null
      }
    } as unknown as WebGL2RenderingContext

    expect(getHomePositionRenderTargetType(gl)).toBe('half-float')
    expect(requested).toEqual(['EXT_color_buffer_float', 'EXT_color_buffer_half_float'])
  })

  it('prefers full-float position buffers and rejects devices with neither color-buffer extension', () => {
    const fullFloat = {
      getExtension: (name: string) => (name === 'EXT_color_buffer_float' ? {} : null)
    } as unknown as WebGL2RenderingContext
    const unsupported = { getExtension: () => null } as unknown as WebGL2RenderingContext

    expect(getHomePositionRenderTargetType(fullFloat)).toBe('float')
    expect(getHomePositionRenderTargetType(unsupported)).toBe(null)
  })
})

describe('hardware-compatible native image decoding', () => {
  it('does not resize native 8K images on hardware that supports them', () => {
    expect(getHomeTextureBitmapResize(8192, 8192, 8192)).toBeUndefined()
    expect(getHomeTextureBitmapResize(8192, 4096, 16384)).toBeUndefined()
  })

  it('fits only an unsupported image to the actual hardware limit while preserving its aspect ratio', () => {
    expect(getHomeTextureBitmapResize(8192, 8192, 4096)).toEqual({ resizeWidth: 4096, resizeHeight: 4096, resizeQuality: 'high' })
    expect(getHomeTextureBitmapResize(8192, 4096, 2048)).toEqual({ resizeWidth: 2048, resizeHeight: 1024, resizeQuality: 'high' })
  })
})

describe('native single-channel roughness delivery', () => {
  it('keeps every source sample and generates numeric mip averages without gamma conversion', () => {
    const source = Uint8Array.from([0, 32, 128, 255, 64, 160, 192, 224, 0, 64, 192, 255, 128, 128, 255, 255])
    const levels = buildHomeRoughnessMips(source, 4)
    expect(levels.map(({ width, height }) => [width, height])).toEqual([
      [4, 4],
      [2, 2],
      [1, 1]
    ])
    expect(levels[0]!.data).toBe(source)
    expect([...levels[1]!.data]).toEqual([64, 200, 80, 239])
    expect([...levels[2]!.data]).toEqual([146])
  })

  it('rejects truncated or invalid dimensions before preparing GPU upload data', () => {
    expect(() => buildHomeRoughnessMips(new Uint8Array(4), 4)).toThrow()
    expect(() => buildHomeRoughnessMips(new Uint8Array(9), 3)).toThrow()
  })
})
