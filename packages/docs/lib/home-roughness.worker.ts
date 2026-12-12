import { buildHomeRoughnessMips } from './home-roughness-mips'

self.onmessage = async ({ data: { blob, maxSize } }: MessageEvent<{ blob: Blob; maxSize: number }>) => {
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
    const { width, height } = bitmap
    if (width !== height) throw new Error('Expected a square roughness image')
    // Read strips, avoiding an additional full 256 MiB canvas and ImageData for an 8K map.
    const rows = Math.min(128, height)
    const canvas = new OffscreenCanvas(width, rows)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Could not decode roughness samples')
    const pixels = new Uint8Array(width * height)
    for (let y = 0; y < height; y += rows) {
      const count = Math.min(rows, height - y)
      context.drawImage(bitmap, 0, y, width, count, 0, 0, width, count)
      const rgba = context.getImageData(0, 0, width, count).data
      const start = y * width
      for (let index = 0; index < width * count; index++) pixels[start + index] = rgba[index * 4]!
    }
    bitmap.close()
    bitmap = undefined
    canvas.width = canvas.height = 1
    const allLevels = buildHomeRoughnessMips(pixels, width)
    const levels = allLevels.filter((level) => level.width <= maxSize)
    if (!levels.length) throw new Error('No supported roughness mip')
    self.postMessage({ levels }, { transfer: levels.map((level) => level.data.buffer) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  } finally {
    bitmap?.close()
  }
}
