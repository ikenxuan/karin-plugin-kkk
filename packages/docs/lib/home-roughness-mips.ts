/** Single-channel, linear samples; keep Float32 intermediates so mip rounding never accumulates. */
export function buildHomeRoughnessMips(base: Uint8Array<ArrayBuffer>, size: number) {
  if (!Number.isInteger(size) || size < 1 || (size & (size - 1)) !== 0 || base.length !== size * size) {
    throw new Error('Expected a complete square power-of-two roughness image')
  }
  const levels = [{ width: size, height: size, data: base }]
  let previous: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer> = base
  for (let width = size / 2; width >= 1; width /= 2) {
    const values = new Float32Array(width * width)
    const data = new Uint8Array(values.length)
    const stride = width * 2
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        const top = y * 2 * stride + x * 2
        const average = (previous[top]! + previous[top + 1]! + previous[top + stride]! + previous[top + stride + 1]!) / 4
        values[y * width + x] = average
        data[y * width + x] = Math.round(average)
      }
    }
    levels.push({ width, height: width, data })
    previous = values
  }
  return levels
}
