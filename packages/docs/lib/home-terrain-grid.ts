import { yieldHomePreparation } from './home-preparation'

/** The existing 40 × 40 plane, constructed directly in typed buffers without array copies or matrix passes. */
export async function createHomeTerrainGrid(segments: number, signal: AbortSignal, yieldTask = yieldHomePreparation) {
  if (!Number.isInteger(segments) || segments < 1) throw new Error('Invalid terrain segments')
  signal.throwIfAborted()
  const side = segments + 1
  const positions = new Float32Array(side * side * 3)
  const uvs = new Float32Array(side * side * 2)
  const indices = side * side > 65535 ? new Uint32Array(segments * segments * 6) : new Uint16Array(segments * segments * 6)
  const step = 40 / segments
  // Eight rows keep even the full desktop mesh's preparation well below a frame budget.
  for (let batch = 0; batch < side; batch += 8) {
    await yieldTask()
    signal.throwIfAborted()
    const end = Math.min(side, batch + 8)
    for (let row = batch; row < end; row++) {
      for (let column = 0; column < side; column++) {
        const vertex = row * side + column
        positions[vertex * 3] = column * step - 20
        positions[vertex * 3 + 2] = row * step - 20
        uvs[vertex * 2] = column / segments
        // Match PlaneGeometry's original Float32 UV followed by the existing V flip.
        uvs[vertex * 2 + 1] = 1 - Math.fround(1 - row / segments)
        if (row === segments || column === segments) continue
        const offset = (row * segments + column) * 6
        indices[offset] = vertex
        indices[offset + 1] = vertex + side
        indices[offset + 2] = vertex + 1
        indices[offset + 3] = vertex + side
        indices[offset + 4] = vertex + side + 1
        indices[offset + 5] = vertex + 1
      }
    }
  }
  return { positions, uvs, indices }
}
