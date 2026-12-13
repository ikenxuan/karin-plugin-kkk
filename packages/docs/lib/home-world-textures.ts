import * as THREE from 'three'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'

import { HOME_GROUND, HOME_GROUND_NORMAL_PARTS } from './home-ground'
import { fetchHomeAsset, fetchHomeAssetChunks, HOME_TEXTURE_DECODER_ASSETS } from './home-loading'
import type { HomeLoadProgress } from './home-loading'

/** Use native pixels unless the hardware cannot accept them; never resample compressed blocks on the CPU. */
export function fitHomeTextureToDevice(texture: THREE.CompressedTexture, maxTextureSize: number) {
  const image = texture.image as { width: number; height: number }
  if (image.width <= maxTextureSize && image.height <= maxTextureSize) return
  const mipmaps = texture.mipmaps as Array<{ width: number; height: number; data: Uint8Array }>
  const first = mipmaps.findIndex((mip) => mip.width <= maxTextureSize && mip.height <= maxTextureSize)
  if (first < 0) throw new Error('Scene texture has no compatible mip for this GPU')
  texture.mipmaps = mipmaps.slice(first)
  image.width = mipmaps[first]!.width
  image.height = mipmaps[first]!.height
}

/** Match the existing compressed-mip fallback; supported 8K devices never opt into resizing. */
export function getHomeTextureBitmapResize(width: number, height: number, maxTextureSize: number): ImageBitmapOptions | undefined {
  if (width <= maxTextureSize && height <= maxTextureSize) return
  const ratio = maxTextureSize / Math.max(width, height)
  return {
    resizeWidth: Math.max(1, Math.floor(width * ratio)),
    resizeHeight: Math.max(1, Math.floor(height * ratio)),
    resizeQuality: 'high'
  }
}

/** One bounded worker pool for all high-resolution GPU-compressed scene textures. */
export function createHomeWorldTextureLoader(renderer: THREE.WebGLRenderer, signal: AbortSignal, progress?: HomeLoadProgress) {
  const lifetime = new AbortController()
  signal = AbortSignal.any([signal, lifetime.signal])
  const textures: THREE.Texture[] = []
  const urls = new Map<string, string>()
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((path) => urls.get(path) ?? path)
  const compressed = new KTX2Loader(manager).setTranscoderPath('/home-world/basis/').setWorkerLimit(2).detectSupport(renderer)
  const image = new THREE.TextureLoader()
  const bitmaps: ImageBitmap[] = []
  const anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy())
  let decoderReady: Promise<void> | undefined
  let decoderStarted = false
  let disposed = false
  let decoderDisposed = false
  const releaseDecoder = () => {
    if (!decoderStarted || decoderDisposed) return
    decoderDisposed = true
    compressed.dispose()
  }
  const releaseUrls = () => {
    for (const url of urls.values()) URL.revokeObjectURL(url)
    urls.clear()
  }
  const fetch = (path: string) =>
    path === HOME_GROUND.normal
      ? fetchHomeAssetChunks(HOME_GROUND_NORMAL_PARTS, {
          signal,
          onProgress: (loaded, total) => progress?.assetProgress(path, loaded, total)
        })
      : fetchHomeAsset(path, { signal, onProgress: (loaded, total) => progress?.assetProgress(path, loaded, total) })
  const initDecoder = () => {
    decoderReady ??= Promise.all(
      HOME_TEXTURE_DECODER_ASSETS.map(async (path) => {
        const blob = await fetch(path)
        signal.throwIfAborted()
        urls.set(path, URL.createObjectURL(blob))
      })
    )
      .then(async () => {
        signal.throwIfAborted()
        decoderStarted = true
        await compressed.init()
        signal.throwIfAborted()
        for (const path of HOME_TEXTURE_DECODER_ASSETS) progress?.assetReady(path)
      })
      .finally(releaseUrls)
    return decoderReady
  }

  const loadRoughness = (blob: Blob) =>
    new Promise<THREE.DataTexture>((resolve, reject) => {
      signal.throwIfAborted()
      const worker = new Worker(new URL('./home-roughness.worker.ts', import.meta.url))
      const finish = () => {
        signal.removeEventListener('abort', onAbort)
        worker.terminate()
      }
      const onAbort = () => {
        finish()
        reject(signal.reason)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      worker.onerror = (event) => {
        finish()
        reject(new Error(event.message || 'Roughness worker failed'))
      }
      worker.onmessage = ({ data }) => {
        finish()
        if (data.error) return reject(new Error(data.error))
        const levels = data.levels as Array<{ width: number; height: number; data: Uint8Array<ArrayBuffer> }>
        const base = levels[0]!
        const texture = new THREE.DataTexture(base.data, base.width, base.height, THREE.RedFormat)
        texture.mipmaps = levels
        // DataTexture defaults to flipY=false; these decoded image rows match TextureLoader's flipY=true.
        texture.flipY = true
        texture.generateMipmaps = false
        resolve(texture)
      }
      worker.postMessage({ blob, maxSize: renderer.capabilities.maxTextureSize })
    })

  return {
    async load(path: string, colorSpace: THREE.ColorSpace, repeat = true) {
      const blob = await fetch(path)
      signal.throwIfAborted()
      let texture: THREE.Texture
      if (path === HOME_GROUND.roughness) {
        texture = await loadRoughness(blob)
      } else if (path.endsWith('.ktx2')) {
        await initDecoder()
        signal.throwIfAborted()
        const buffer = await blob.arrayBuffer()
        signal.throwIfAborted()
        texture = await new Promise<THREE.CompressedTexture>((resolve, reject) => {
          const onAbort = () => reject(signal.reason)
          signal.addEventListener('abort', onAbort, { once: true })
          compressed.parse(
            buffer,
            (result) => {
              signal.removeEventListener('abort', onAbort)
              if (signal.aborted) {
                result.dispose()
                reject(signal.reason)
              } else resolve(result)
            },
            (error) => {
              signal.removeEventListener('abort', onAbort)
              reject(error)
            }
          )
        })
        try {
          fitHomeTextureToDevice(texture as THREE.CompressedTexture, renderer.capabilities.maxTextureSize)
        } catch (error) {
          texture.dispose()
          throw error
        }
        texture.generateMipmaps = false
      } else if (path === HOME_GROUND.color && typeof createImageBitmap === 'function') {
        let bitmap = await createImageBitmap(blob, {
          imageOrientation: 'flipY',
          colorSpaceConversion: 'none',
          premultiplyAlpha: 'none'
        })
        if (signal.aborted) {
          bitmap.close()
          signal.throwIfAborted()
        }
        const resize = getHomeTextureBitmapResize(bitmap.width, bitmap.height, renderer.capabilities.maxTextureSize)
        if (resize) {
          const original = bitmap
          try {
            bitmap = await createImageBitmap(original, { ...resize, colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
          } finally {
            original.close()
          }
          if (signal.aborted) {
            bitmap.close()
            signal.throwIfAborted()
          }
        }
        bitmaps.push(bitmap)
        texture = new THREE.Texture(bitmap)
        texture.flipY = false
      } else {
        const url = URL.createObjectURL(blob)
        try {
          texture = await image.loadAsync(url)
        } finally {
          URL.revokeObjectURL(url)
        }
      }
      if (signal.aborted) {
        texture.dispose()
        signal.throwIfAborted()
      }
      texture.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
      texture.colorSpace = colorSpace
      texture.minFilter = THREE.LinearMipmapLinearFilter
      texture.magFilter = THREE.LinearFilter
      texture.anisotropy = anisotropy
      texture.needsUpdate = true
      textures.push(texture)
      progress?.assetReady(path)
      return texture
    },
    dispose() {
      if (disposed) return
      disposed = true
      lifetime.abort()
      // init() may still be creating its worker blob. Release after it settles, exactly once.
      if (decoderReady) void decoderReady.then(releaseDecoder, releaseDecoder)
      for (const texture of textures) texture.dispose()
      textures.length = 0
      for (const bitmap of bitmaps) bitmap.close()
      bitmaps.length = 0
      releaseUrls()
    }
  }
}
