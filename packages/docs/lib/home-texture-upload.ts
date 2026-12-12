import { Texture, Vector2 } from 'three'
import type { WebGLRenderer } from 'three'

import type { createHomePreparationQueue } from './home-preparation'

/** Transfer native pixels in bounded stripes; retain the original size, colour space and complete GPU mip chain. */
export async function uploadHomeBitmapTexture(
  renderer: Pick<WebGLRenderer, 'initTexture' | 'copyTextureToTexture'>,
  texture: Texture,
  preparation: ReturnType<typeof createHomePreparationQueue>,
  signal: AbortSignal,
  maxPixels = 262144
) {
  const image = texture.image as ImageBitmap
  const rows = Math.max(1, Math.floor(maxPixels / image.width))
  const dataReady = texture.source.dataReady
  const mipmapsAutoUpdate = texture.mipmapsAutoUpdate
  const destination = new Vector2()
  try {
    // Allocate every mip up front without also uploading the whole 8K bitmap.
    texture.source.dataReady = false
    texture.mipmapsAutoUpdate = false
    await preparation.enqueue(() => renderer.initTexture(texture))
    for (let y = 0; y < image.height; y += rows) {
      signal.throwIfAborted()
      const height = Math.min(rows, image.height - y)
      const stripe = await createImageBitmap(image, 0, y, image.width, height, {
        imageOrientation: 'none',
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none'
      })
      const source = new Texture(stripe)
      try {
        destination.set(0, y)
        await preparation.enqueue(() => {
          // copyTextureToTexture generates the full mip chain only after all source rows are present.
          texture.mipmapsAutoUpdate = y + height === image.height && mipmapsAutoUpdate
          renderer.copyTextureToTexture(source, texture, null, destination)
        })
      } finally {
        source.dispose()
        stripe.close()
      }
    }
  } finally {
    texture.source.dataReady = dataReady
    texture.mipmapsAutoUpdate = mipmapsAutoUpdate
  }
}
