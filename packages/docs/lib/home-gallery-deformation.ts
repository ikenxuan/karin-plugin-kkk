/** 首页参考图像层参数；距离单位为 CSS px，时间单位为秒。 */
export const HOME_GALLERY_DEFORMATION = Object.freeze({
  strength: 0.09,
  bow: 0.45,
  pinch: 0.16,
  velocityFull: 3200,
  attack: 0.06,
  release: 0.3,
  parallax: 0,
  depth: 0.255,
  lift: 0.32,
  riseRange: 0.8,
  riseEase: 3,
  flare: 0.2,
  flareZone: 0.45,
  flareCurve: 3,
  flareWave: 0.25,
  flareSlow: 0.35,
  flareFast: 3.1,
  oil: 0.58,
  flow: 0.035,
  flowWaves: 3.55,
  flowSpeed: 1.4,
  flowShade: 0.22
})

export const HOME_GALLERY_CLOTH = Object.freeze({
  tension: 1.56,
  stiffness: 13.4,
  damping: 8.15,
  push: 3,
  drag: 2,
  radius: 0.14,
  maxDisplacement: 0.105,
  shade: 2.2,
  perspective: 0.8,
  speedCurve: 1.6,
  speedRef: 1.5,
  tapStrength: 1.65,
  tapRadius: 0.26,
  tapStiffness: 8,
  tapDamping: 4,
  tapTension: 2
})

export type HomeGalleryDeformationParameters = { [Key in keyof typeof HOME_GALLERY_DEFORMATION]: number }
export type HomeGalleryClothParameters = { [Key in keyof typeof HOME_GALLERY_CLOTH]: number }

export interface HomeGalleryScrollFrame {
  scrollY: number
  deltaSeconds: number
  viewportHeight: number
  /** 可直接使用同一滚动源提供的 CSS px/s；缺省时从 scrollY 差值计算。 */
  velocity?: number
  effects?: number
  plain?: boolean
  pull?: number
  pullStretch?: number
}

export interface HomeGalleryScrollState {
  /** 有符号阻尼活动度，反向时先释放再反转。 */
  activity: number
  /** 独立跟随绝对速度，供 uActivity 使用。 */
  speed: number
  /** activity × strength，供 uStretch 使用。 */
  stretch: number
  flowPhase: number
}

const clamp = (value: number, lower: number, upper: number) => Math.min(upper, Math.max(lower, value))

/** 无 DOM / Three.js 依赖；父层仅创建一个，与其滚动、时间、视口源同步。 */
export function createHomeGalleryScrollDeformation(overrides: Partial<HomeGalleryDeformationParameters> = {}) {
  const parameters = { ...HOME_GALLERY_DEFORMATION, ...overrides }
  const state: HomeGalleryScrollState = { activity: 0, speed: 0, stretch: 0, flowPhase: 0 }
  let lastScroll: number | null = null

  return {
    state,
    parameters,
    /** 返回复用的 state；需要保留历史帧时由调用方复制。 */
    step(frame: HomeGalleryScrollFrame): HomeGalleryScrollState {
      const dt = clamp(Number.isFinite(frame.deltaSeconds) ? frame.deltaSeconds : 1 / 60, 1 / 240, 0.1)
      const scrollDelta = lastScroll === null ? 0 : frame.scrollY - lastScroll
      const velocity = frame.velocity ?? scrollDelta / dt
      if (lastScroll !== null) {
        state.flowPhase =
          (state.flowPhase + (scrollDelta / Math.max(1, frame.viewportHeight)) * parameters.flowSpeed * Math.PI * 2) % (2000 * Math.PI)
      }
      lastScroll = frame.scrollY

      const target = frame.plain
        ? 0
        : clamp(velocity / parameters.velocityFull + (frame.pull ?? 0) * (frame.pullStretch ?? 1), -1, 1) * (frame.effects ?? 1)
      const followsAttack =
        (Math.sign(target) === Math.sign(state.activity) || state.activity === 0) && Math.abs(target) > Math.abs(state.activity)
      const activityTau = followsAttack ? parameters.attack : parameters.release
      state.activity += (target - state.activity) * (1 - Math.exp(-dt / Math.max(0.001, activityTau)))
      if (Math.abs(state.activity) < 0.0005 && target === 0) state.activity = 0

      const absoluteTarget = Math.abs(target)
      const speedTau = absoluteTarget > state.speed ? parameters.attack : parameters.release
      state.speed += (absoluteTarget - state.speed) * (1 - Math.exp(-dt / Math.max(0.001, speedTau)))
      if (state.speed < 0.0005 && absoluteTarget === 0) state.speed = 0
      state.stretch = state.activity * parameters.strength
      return state
    },
    reset(scrollY: number | null = null) {
      lastScroll = scrollY
      state.activity = 0
      state.speed = 0
      state.stretch = 0
      state.flowPhase = 0
    }
  }
}

export interface HomeGalleryPlacement {
  /** 已减去 scrollY 的 frame 顶边，尚未叠加深度与入场抬升。 */
  top: number
  height: number
  depth: number
  viewportHeight: number
  layered?: boolean
  effects?: number
  plain?: boolean
}

/** 返回参考 placement 的顶边；同一个结果必须同时用于网格、caption 与指针命中。 */
export function getHomeGalleryScreenTop(
  frame: HomeGalleryPlacement,
  parameters: HomeGalleryDeformationParameters = HOME_GALLERY_DEFORMATION
) {
  if (frame.plain || frame.viewportHeight <= 0) return frame.top
  const depth = frame.layered === false ? 0 : parameters.depth * frame.depth * (frame.top + frame.height / 2 - frame.viewportHeight / 2)
  const rise = clamp((frame.top / frame.viewportHeight - (1 - parameters.riseRange)) / Math.max(parameters.riseRange, 0.001), 0, 1)
  return frame.top + (depth + parameters.lift * frame.viewportHeight * rise ** Math.max(1, parameters.riseEase)) * (frame.effects ?? 1)
}

/** uScale；uOffset 默认 [0, 0]，图像坐标采用下方为 v=0 的常规 UV。 */
export function getHomeGalleryCoverScale(frameAspect: number, textureAspect: number, parallax = 0): [number, number] {
  const zoom = 1 + 2 * parallax
  return frameAspect > textureAspect ? [1 / zoom, textureAspect / frameAspect / zoom] : [frameAspect / textureAspect / zoom, 1 / zoom]
}

/**
 * 参考图像层固定 24×48 分段；可由父层创建一次 BufferGeometry 后被所有 Mesh 复用。
 * positions → position（itemSize=3），uvs → uv（itemSize=2），indices → setIndex。
 * 标准 PlaneGeometry 的 uv 属性也可直接复用，着色器只读取 uv，不读取 position。
 * reverseRows 仅改变绘制顺序，保留详情 carpet 需要的后排优先索引。
 */
export function createHomeGalleryPlaneData(reverseRows = false) {
  const columns = 24
  const rows = 48
  const positions = new Float32Array((columns + 1) * (rows + 1) * 3)
  const uvs = new Float32Array((columns + 1) * (rows + 1) * 2)
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const index = row * (columns + 1) + column
      const u = column / columns
      const v = row / rows
      positions[index * 3] = u
      positions[index * 3 + 1] = v
      uvs[index * 2] = u
      uvs[index * 2 + 1] = v
    }
  }

  const indices = new Uint16Array(columns * rows * 6)
  let offset = 0
  for (let row = 0; row < rows; row++) {
    const sourceRow = reverseRows ? rows - 1 - row : row
    for (let column = 0; column < columns; column++) {
      const bottomLeft = sourceRow * (columns + 1) + column
      const bottomRight = bottomLeft + 1
      const topLeft = bottomLeft + columns + 1
      indices.set([bottomLeft, bottomRight, topLeft, bottomRight, topLeft + 1, topLeft], offset)
      offset += 6
    }
  }
  return { positions, uvs, indices, columns, rows }
}

export interface HomeGalleryClothPointer {
  u: number
  /** v=0 为图像底边；由屏幕位置换算时 v=1-(pointerY-frameY)/frameHeight。 */
  v: number
}

interface ClothCursor extends HomeGalleryClothPointer {
  vx: number
  vy: number
}

export interface HomeGalleryCloth {
  readonly aspect: number
  readonly cols: number
  readonly rows: number
  /** Float32 上传数据：xyz 为以图像高度归一化的位移，w=0；原地更新。 */
  readonly data: Float32Array
  readonly energy: number
  setPointer(pointer: HomeGalleryClothPointer | null): void
  /** 返回当前能量；离开指针后 energy<2e-5 可由父层销毁模拟。 */
  step(deltaSeconds: number): number
  poke(u: number, v: number, strength?: number, radius?: number): void
  reset(): void
  /** 释放计算状态；GPU DataTexture 的 dispose 由创建它的父层负责。 */
  dispose(): void
}

const CLOTH_STEP = 1 / 120

/**
 * 参考布料求解器：32 列、反射边界、速度驱动的高斯冲量、逐分量软限幅。
 * 父层最多保留 4 个实例，不在本内核里创建 renderer、事件监听或全局实例池。
 * GPU 接入：DataTexture(data, cols, rows, RGBAFormat, FloatType)，internalFormat='RGBA16F'，
 * flipY=false、ClampToEdgeWrapping、LinearFilter、generateMipmaps=false；每次 step 后 needsUpdate=true。
 * 命中范围由父层检查：u∈(-radius/aspect,1+radius/aspect)，v∈(-radius,1+radius)。
 */
export function createHomeGalleryCloth(aspect: number, overrides: Partial<HomeGalleryClothParameters> = {}): HomeGalleryCloth {
  if (!Number.isFinite(aspect) || aspect <= 0) throw new RangeError('布料宽高比必须为正有限数')
  const parameters = { ...HOME_GALLERY_CLOTH, ...overrides }
  const cols = 32
  const rows = clamp(Math.round(32 / aspect), 12, 40)
  const positions = new Float32Array(cols * rows * 3)
  const velocities = new Float32Array(positions.length)
  const accelerations = new Float32Array(positions.length)
  const data = new Float32Array(cols * rows * 4)
  let energy = 0
  let accumulator = 0
  let pointer: HomeGalleryClothPointer | null = null
  let previousCursor: ClothCursor | null = null
  let tap = false
  let disposed = false

  function substep(dt: number, cursor: ClothCursor | null) {
    const tension = tap ? parameters.tapTension : parameters.tension
    const stiffness = tap ? parameters.tapStiffness : parameters.stiffness
    const damping = tap ? parameters.tapDamping : parameters.damping
    const dx = aspect / (cols - 1)
    const dy = 1 / (rows - 1)
    const tensionSquared = tension * tension
    const horizontalForce = tensionSquared / (dx * dx)
    const verticalForce = tensionSquared / (dy * dy)
    const pointerSpeed = cursor ? Math.hypot(cursor.vx, cursor.vy) : 0
    const speed = Math.min(30, pointerSpeed)
    const velocityScale = pointerSpeed > 0 ? speed / pointerSpeed : 0
    const radiusSquared = parameters.radius * parameters.radius
    const speedReference = Math.max(0.05, parameters.speedRef)
    const speedWeight = speed > 0.001 ? (speed / speedReference) ** (parameters.speedCurve - 1) : 0

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < cols; column++) {
        const index = (row * cols + column) * 3
        const left = (row * cols + (column > 0 ? column - 1 : column + 1)) * 3
        const right = (row * cols + (column < cols - 1 ? column + 1 : column - 1)) * 3
        const bottom = ((row > 0 ? row - 1 : row + 1) * cols + column) * 3
        const top = ((row < rows - 1 ? row + 1 : row - 1) * cols + column) * 3
        let push = 0
        let dragX = 0
        let dragY = 0
        if (cursor && speed > 0.001) {
          const x = (column / (cols - 1) - cursor.u) * aspect
          const y = row / (rows - 1) - cursor.v
          const falloff = Math.exp(-(x * x + y * y) / radiusSquared) * speedWeight
          push = -parameters.push * speed * falloff
          dragX = parameters.drag * cursor.vx * velocityScale * falloff
          dragY = parameters.drag * cursor.vy * velocityScale * falloff
        }
        for (let axis = 0; axis < 3; axis++) {
          const displacement = positions[index + axis]
          const restoringForce =
            horizontalForce * (positions[left + axis] + positions[right + axis] - 2 * displacement) +
            verticalForce * (positions[bottom + axis] + positions[top + axis] - 2 * displacement)
          const force = axis === 0 ? dragX : axis === 1 ? dragY : push
          accelerations[index + axis] = restoringForce - stiffness * displacement - damping * velocities[index + axis] + force
        }
      }
    }

    const maximum = parameters.maxDisplacement
    let totalEnergy = 0
    for (let index = 0; index < positions.length; index++) {
      let velocity = velocities[index] + accelerations[index] * dt
      let displacement = positions[index] + velocity * dt
      if (!(Math.abs(velocity) < 50)) velocity = 0
      if (!(Math.abs(displacement) < 10)) displacement = 0
      const softLimit = 0.7 * maximum
      const magnitude = Math.abs(displacement)
      if (magnitude > softLimit) {
        const margin = maximum - softLimit
        displacement = Math.sign(displacement) * (softLimit + margin * Math.tanh((magnitude - softLimit) / margin))
        if (Math.sign(velocity) === Math.sign(displacement)) velocity *= 0.6
      }
      velocities[index] = velocity
      positions[index] = displacement
      totalEnergy += Math.abs(displacement) + 0.1 * Math.abs(velocity)
    }
    energy = totalEnergy / positions.length
  }

  function reset() {
    positions.fill(0)
    velocities.fill(0)
    accelerations.fill(0)
    data.fill(0)
    energy = 0
    accumulator = 0
    pointer = null
    previousCursor = null
    tap = false
  }

  return {
    aspect,
    cols,
    rows,
    data,
    get energy() {
      return energy
    },
    setPointer(nextPointer) {
      if (disposed) return
      pointer = nextPointer ? { u: nextPointer.u, v: nextPointer.v } : null
      if (!pointer) previousCursor = null
    },
    step(deltaSeconds) {
      if (disposed || !Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return energy
      let cursor: ClothCursor | null = null
      if (pointer) {
        let vx = 0
        let vy = 0
        if (previousCursor) {
          const smoothing = 1 - Math.exp(-deltaSeconds / 0.03)
          vx = previousCursor.vx + (((pointer.u - previousCursor.u) * aspect) / deltaSeconds - previousCursor.vx) * smoothing
          vy = previousCursor.vy + ((pointer.v - previousCursor.v) / deltaSeconds - previousCursor.vy) * smoothing
          const speed = Math.hypot(vx, vy)
          if (speed > 30) {
            vx *= 30 / speed
            vy *= 30 / speed
          }
        }
        cursor = { u: pointer.u, v: pointer.v, vx, vy }
      }
      previousCursor = cursor

      const dx = aspect / (cols - 1)
      const dy = 1 / (rows - 1)
      const spatialFrequency = Math.sqrt(1 / (dx * dx) + 1 / (dy * dy))
      const tension = tap ? parameters.tapTension : parameters.tension
      const dt = Math.min(CLOTH_STEP, 0.85 / Math.max(1e-6, tension * spatialFrequency))
      accumulator = Math.min(accumulator + deltaSeconds, 6 * CLOTH_STEP)
      while (accumulator >= dt) {
        substep(dt, cursor)
        accumulator -= dt
      }
      for (let index = 0; index < cols * rows; index++) {
        data[index * 4] = positions[index * 3]
        data[index * 4 + 1] = positions[index * 3 + 1]
        data[index * 4 + 2] = positions[index * 3 + 2]
      }
      if (tap && energy < 0.0001) tap = false
      return energy
    },
    poke(u, v, strength = parameters.tapStrength, radius = parameters.tapRadius) {
      if (disposed) return
      const radiusSquared = Math.max(1e-4, radius * radius)
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < cols; column++) {
          const x = (column / (cols - 1) - u) * aspect
          const y = row / (rows - 1) - v
          velocities[(row * cols + column) * 3 + 2] -= strength * Math.exp(-(x * x + y * y) / radiusSquared)
        }
      }
      tap = true
      energy = Math.max(energy, 0.001)
    },
    reset,
    dispose() {
      reset()
      disposed = true
    }
  }
}
