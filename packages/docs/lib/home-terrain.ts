function fract(value: number) {
  return value - Math.floor(value)
}

function hash(x: number, y: number) {
  let px = fract(x * 123.34)
  let py = fract(y * 456.21)
  const dot = px * (px + 45.32) + py * (py + 45.32)
  px += dot
  py += dot
  return fract(px * py)
}

function noise(x: number, y: number) {
  const floorX = Math.floor(x)
  const floorY = Math.floor(y)
  const smoothX = (x - floorX) ** 2 * (3 - 2 * (x - floorX))
  const smoothY = (y - floorY) ** 2 * (3 - 2 * (y - floorY))
  const top = hash(floorX, floorY) * (1 - smoothX) + hash(floorX + 1, floorY) * smoothX
  const bottom = hash(floorX, floorY + 1) * (1 - smoothX) + hash(floorX + 1, floorY + 1) * smoothX
  return top * (1 - smoothY) + bottom * smoothY
}

function fbm(x: number, y: number) {
  let value = 0
  let amplitude = 0.5
  for (let octave = 0; octave < 6; octave++) {
    value += amplitude * noise(x, y)
    const nextX = (x * 0.8 + y * -0.6) * 2.04
    y = (x * 0.6 + y * 0.8) * 2.04
    x = nextX
    amplitude *= 0.5
  }
  return value
}

const smoothstep = (edge0: number, edge1: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Sample the source site's broad 40 × 40 valley. The rock height map adds the fine relief in the GPU shaders. */
export function getTerrainHeight(x: number, z: number) {
  const distance = Math.hypot(x, z)
  const bowl = smoothstep(0, 1, distance / 20)
  return (bowl - 0.5) * 8
}

/** Bilinear, repeating image samples use the same four tiles and flipped image Y as the GPU texture. */
export function createTerrainHeightSampler(pixels: Uint8ClampedArray, width: number, height: number) {
  const sample = (x: number, y: number) => {
    const column = ((x % width) + width) % width
    const row = ((y % height) + height) % height
    return pixels[(row * width + column) * 4]! / 255
  }

  return (x: number, z: number) => {
    const u = fract(-x / 10) * width - 0.5
    const v = (1 - fract(-z / 10)) * height - 0.5
    const column = Math.floor(u)
    const row = Math.floor(v)
    const blendX = u - column
    const blendY = v - row
    const top = sample(column, row) * (1 - blendX) + sample(column + 1, row) * blendX
    const bottom = sample(column, row + 1) * (1 - blendX) + sample(column + 1, row + 1) * blendX
    return getTerrainHeight(x, z) + (top * (1 - blendY) + bottom * blendY - 0.5) * 1.4
  }
}

interface TerrainRay {
  origin: { x: number; y: number; z: number }
  direction: { x: number; y: number; z: number }
}

function terrainRayDistance(ray: TerrainRay, distance: number, terrainCenterZ: number, sampleHeight: (x: number, z: number) => number) {
  const x = ray.origin.x + ray.direction.x * distance
  const z = ray.origin.z + ray.direction.z * distance
  return ray.origin.y + ray.direction.y * distance - sampleHeight(x, z - terrainCenterZ)
}

/** Find the first surface hit, including rising hills above the camera, without per-frame allocations. */
export function intersectTerrainRay(
  ray: TerrainRay,
  target: { x: number; y: number; z: number },
  terrainCenterZ = 0,
  sampleHeight = getTerrainHeight
) {
  const { origin, direction } = ray
  let near = 0
  let far = 100
  for (let axis = 0; axis < 2; axis++) {
    const position = axis === 0 ? origin.x : origin.z - terrainCenterZ
    const delta = axis === 0 ? direction.x : direction.z
    if (Math.abs(delta) < 0.00001) {
      if (Math.abs(position) > 20) return false
      continue
    }
    const edge0 = (-20 - position) / delta
    const edge1 = (20 - position) / delta
    near = Math.max(near, Math.min(edge0, edge1))
    far = Math.min(far, Math.max(edge0, edge1))
    if (far <= near) return false
  }

  let above = near
  if (terrainRayDistance(ray, above, terrainCenterZ, sampleHeight) <= 0) return false
  let below = near
  let found = false
  for (let step = 1; step <= 80; step++) {
    below = near + ((far - near) * step) / 80
    if (terrainRayDistance(ray, below, terrainCenterZ, sampleHeight) <= 0) {
      found = true
      break
    }
    above = below
  }
  if (!found) return false

  for (let iteration = 0; iteration < 12; iteration++) {
    const midpoint = (above + below) * 0.5
    if (terrainRayDistance(ray, midpoint, terrainCenterZ, sampleHeight) > 0) above = midpoint
    else below = midpoint
  }

  const distance = (above + below) * 0.5
  target.x = origin.x + direction.x * distance
  target.z = origin.z + direction.z * distance
  target.y = sampleHeight(target.x, target.z - terrainCenterZ)
  return true
}

function bakeTerrainRange(positions: Float32Array, roughness: Float32Array, start: number, end: number) {
  for (let offset = start; offset < end; offset += 3) {
    const x = positions[offset]!
    const z = positions[offset + 2]!
    positions[offset + 1] = getTerrainHeight(x, z)
    roughness[offset / 3] = Math.min(0.95, Math.max(0.15, 0.35 + fbm(x * 2.1, z * 2.1) * 0.6))
  }
}

const yieldToMainThread = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    let settled = false
    let animationFrame = 0
    const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel()
    const finish = () => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', finish)
      if (animationFrame !== 0) cancelAnimationFrame(animationFrame)
      channel?.port1.close()
      channel?.port2.close()
      resolve()
    }

    if (signal.aborted) {
      finish()
      return
    }

    signal.addEventListener('abort', finish, { once: true })
    if (channel) {
      channel.port1.onmessage = finish
      channel.port2.postMessage(undefined)
    } else {
      animationFrame = requestAnimationFrame(finish)
    }
  })

/** Bake the broad source-site bowl and per-vertex roughness once instead of evaluating fBm in every GPU frame. */
export function bakeTerrain(positions: Float32Array) {
  if (positions.length % 3 !== 0) throw new RangeError('Terrain positions must contain complete XYZ vertices')

  const roughness = new Float32Array(positions.length / 3)
  bakeTerrainRange(positions, roughness, 0, positions.length)

  return roughness
}

/** Bake terrain in short yielding batches so detailed geometry does not block the initial scene setup. */
export async function bakeTerrainAsync(
  positions: Float32Array,
  signal: AbortSignal,
  yieldControl: (signal: AbortSignal) => Promise<void> = yieldToMainThread
) {
  if (positions.length % 3 !== 0) throw new RangeError('Terrain positions must contain complete XYZ vertices')
  if (signal.aborted) return null

  const bakedPositions = positions.slice()
  const roughness = new Float32Array(positions.length / 3)
  const vertexCount = bakedPositions.length / 3
  const verticesPerBatch = 1024

  for (let startVertex = 0; startVertex < vertexCount; startVertex += verticesPerBatch) {
    if (signal.aborted) return null

    const endVertex = Math.min(startVertex + verticesPerBatch, vertexCount)
    bakeTerrainRange(bakedPositions, roughness, startVertex * 3, endVertex * 3)

    if (endVertex < vertexCount) await yieldControl(signal)
  }

  if (signal.aborted) return null
  return { positions: bakedPositions, roughness }
}
