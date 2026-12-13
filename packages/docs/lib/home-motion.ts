import { Matrix4, Quaternion, Vector3 } from 'three'
import type { Camera, Mesh, Object3D, Ray } from 'three'

import { HOME_OVERHEAD_TRANSITION_END } from './home-world-scroll'

export { getHomeWorldScrollState } from './home-world-scroll'

/** Update an NDC point from viewport coordinates without allocating per pointer event. */
export function updatePointerNdc(target: { x: number; y: number }, clientX: number, clientY: number, width: number, height: number) {
  target.x = (clientX / Math.max(1, width)) * 2 - 1
  target.y = 1 - (clientY / Math.max(1, height)) * 2
}

/** Keep the costly world renderer awake only while a visible animation still needs frames. */
export function shouldContinueHomeWorldFrame(activity: {
  firstFramePending: boolean
  intro: boolean
  logoEntrance: boolean
  particles: boolean
  logoReturn: boolean
  hover: boolean
  pointer: boolean
  cursorLight: boolean
}) {
  return (
    activity.firstFramePending ||
    activity.intro ||
    activity.logoEntrance ||
    activity.particles ||
    activity.logoReturn ||
    activity.hover ||
    activity.pointer ||
    activity.cursorLight
  )
}

/** Project the fading SVG onto the turning 3D mark, retaining its exact perspective and screen-space shake. */
export function createHomeLogoHandoffProjection() {
  const cssToModel = new Matrix4()
  const clipToCss = new Matrix4()
  const projected = new Matrix4()

  return (camera: Camera, modelWorld: Matrix4, modelDiameter: number, width: number, height: number, logoSize: number) => {
    const scale = modelDiameter / logoSize
    cssToModel.makeScale(scale, -scale, scale).setPosition(-modelDiameter / 2, modelDiameter / 2, 0)
    clipToCss.set(width / 2, 0, 0, logoSize / 2, 0, -height / 2, 0, logoSize / 2, 0, 0, 1, 0, 0, 0, 0, 1)
    projected
      .copy(clipToCss)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse)
      .multiply(modelWorld)
      .multiply(cssToModel)
    return projected
  }
}

/** Overlay the loader's screen-space jitter on a freshly sampled 3D flight, retaining its tumble and depth. */
export function createHomeLogoShakeTransform() {
  const offset = new Vector3()
  const axis = new Vector3()
  const rotation = new Quaternion()
  return (
    logo: Object3D,
    cameraRotation: Quaternion,
    modelDiameter: number,
    shake: { x: number; y: number; rotation: number; scale: number }
  ) => {
    const size = modelDiameter * logo.scale.x
    offset.set(size * shake.x, -size * shake.y, 0).applyQuaternion(cameraRotation)
    logo.position.add(offset)
    logo.scale.multiplyScalar(shake.scale)
    axis.set(0, 0, 1).applyQuaternion(cameraRotation)
    rotation.setFromAxisAngle(axis, (-shake.rotation * Math.PI) / 180)
    logo.quaternion.premultiply(rotation)
  }
}

const clampProgress = (progress: number) => Math.min(1, Math.max(0, progress))
const smoothProgress = (start: number, end: number, progress: number) => {
  const value = clampProgress((progress - start) / (end - start))
  return value * value * (3 - 2 * value)
}

// Camera position and pitch sampled from the local reference's content-transition clip.
// Z is mirrored around the logo, and the quaternion is normalized before extracting pitch.
const heroCameraShots = [
  [-2.09, 10.72, -0.138898],
  [-2.0782, 10.73212, -0.127228],
  [-2.04235, 10.76885, -0.101708],
  [-1.98063, 10.83203, -0.062841],
  [-1.89042, 10.92394, -0.011825],
  [-1.77009, 11.04618, 0.050812],
  [-1.61633, 11.20168, 0.124642],
  [-1.42592, 11.3936, 0.209357],
  [-1.19517, 11.62523, 0.305613],
  [-0.91853, 11.90174, 0.413259],
  [-0.59038, 12.22843, 0.5342],
  [-0.20247, 12.61321, 0.66926],
  [0.25627, 13.06716, 0.821031],
  [0.7993, 13.60517, 0.991483],
  [1.44832, 14.25732, 1.183271],
  [2.17171, 15.09064, 1.39953],
  [2.26, 15.2464, Math.PI / 2]
] as const

const overheadTransitionEnd = HOME_OVERHEAD_TRANSITION_END
const overheadCameraY = 11

/** One scrubbed camera path: frontal hero, vertical ground view, then continued backward travel. */
export function getHomeWorldJourney(scrollProgress: number, heroTransition: number) {
  const progress = clampProgress(scrollProgress)
  const heroFade = clampProgress(heroTransition)
  // Complete the pitch while the logo finishes fading, not 18% of a viewport after it.
  const shotProgress = smoothProgress(0, overheadTransitionEnd, heroFade)
  const shotIndex = shotProgress * (heroCameraShots.length - 1)
  const shot = heroCameraShots[Math.floor(shotIndex)]!
  const nextShot = heroCameraShots[Math.min(heroCameraShots.length - 1, Math.floor(shotIndex) + 1)]!
  const fraction = shotIndex % 1
  // The shared scroll driver already eased travel speed in; do not gate or ease its distance a second time.
  const groundTravel = progress * 48
  const overheadLift = (overheadCameraY - heroCameraShots.at(-1)![0]) * smoothProgress(0.34, overheadTransitionEnd, heroFade)

  return {
    cameraY: shot[0] + (nextShot[0] - shot[0]) * fraction + overheadLift,
    cameraZ: shot[1] + (nextShot[1] - shot[1]) * fraction + groundTravel,
    pitch: shot[2] + (nextShot[2] - shot[2]) * fraction,
    parallax: 1 - smoothProgress(0.12, overheadTransitionEnd, heroFade),
    groundTravel
  }
}

/** Dim indirect illumination with the actual camera pitch, never the emissive logo or cursor lamp. */
export function getHomeWorldLighting(pitch: number) {
  const darkness = smoothProgress(Math.PI / 18, (Math.PI * 4) / 9, pitch)
  return {
    environment: 1 + (0.03 - 1) * darkness,
    heroLight: 1 - darkness,
    groundReadability: darkness,
    logo: 1,
    cursor: 1
  }
}

/** Overlapping windows retain exactly the same world-space vertices and triangle heights. */
export function snapHomeGroundTravel(distance: number, segments: number) {
  const cellSize = 40 / segments
  return Math.floor(Math.max(0, distance) / cellSize) * cellSize
}

/** Continuous and reversible; reaches 98.8% after two seconds without discrete hover stages. */
export function dampHomeLogoHover(current: number, hovered: boolean, elapsed: number) {
  const target = hovered ? 1 : 0
  return current + (target - current) * (1 - Math.exp(-Math.max(0, elapsed) / 0.45))
}

/** Tight pivot-centred sphere: an AABB's empty corners must not enlarge the particle exclusion zone. */
export function getHomeLogoGeometryRadius(logo: Object3D) {
  logo.updateWorldMatrix(true, true)
  const inverseRoot = new Matrix4().copy(logo.matrixWorld).invert()
  const localMatrix = new Matrix4()
  const vertex = new Vector3()
  let radiusSquared = 0
  logo.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    const positions = mesh.geometry.getAttribute('position')
    if (!positions) return
    localMatrix.multiplyMatrices(inverseRoot, mesh.matrixWorld)
    for (let index = 0; index < positions.count; index++) {
      vertex.fromBufferAttribute(positions, index).applyMatrix4(localMatrix)
      radiusSquared = Math.max(radiusSquared, vertex.lengthSq())
    }
  })
  return Math.sqrt(radiusSquared)
}

/** Compact at rest, with a clearly visible, reversible ease-out expansion for hovering and dragging. */
export function createHomeLogoAirWall(modelRadius: number) {
  let clearance = 1.03
  return {
    update(scale: number, hovered: boolean, elapsed: number) {
      const target = hovered ? 1.4 : 1.03
      const timeConstant = hovered ? 0.1 : 0.24
      clearance += (target - clearance) * (1 - Math.exp(-Math.max(0, elapsed) / timeConstant))
      return modelRadius * scale * clearance
    }
  }
}

/** Keep particle attraction behind the solid logo, just outside its particle exclusion sphere. */
export function setHomeLogoRearAttractor(target: Vector3, ray: Ray, logoPosition: Vector3, airWallRadius: number) {
  const radius = airWallRadius + 0.08
  target.copy(ray.origin).sub(logoPosition)
  const cameraDistanceSquared = target.lengthSq()
  const projection = -target.dot(ray.direction)
  const discriminant = radius * radius - (cameraDistanceSquared - projection * projection)
  if (discriminant >= 0 && projection > 0) {
    ray.at(projection + Math.sqrt(discriminant), target)
  } else {
    // A captured drag may leave the silhouette. Keep its lateral movement on the
    // rear hemisphere, instead of switching to the foreground or distant ground.
    const cameraX = ray.origin.x - logoPosition.x
    const cameraY = ray.origin.y - logoPosition.y
    const cameraZ = ray.origin.z - logoPosition.z
    ray.at(Math.max(0, projection), target).sub(logoPosition)
    const cameraDistance = Math.sqrt(cameraDistanceSquared)
    const rearOffset =
      (target.x * cameraX + target.y * cameraY + target.z * cameraZ) / cameraDistanceSquared + (radius * 0.25) / cameraDistance
    target.set(target.x - cameraX * rearOffset, target.y - cameraY * rearOffset, target.z - cameraZ * rearOffset)
    target.setLength(radius).add(logoPosition)
  }
}

/** An unbounded arcball: direct camera-space tracking, followed by an interruptible SO(3) spring. */
export function createHomeLogoRotation() {
  const rotation = new Quaternion()
  const facing = new Quaternion()
  const orientation = new Quaternion()
  const previousPoint = new Vector3()
  const point = new Vector3()
  const increment = new Quaternion()
  const inverseCamera = new Quaternion()
  const velocity = new Vector3()
  const sampleVelocity = new Vector3()
  const returnOffset = new Vector3()
  const returnVelocity = new Vector3()
  let dragging = false
  let returning = false
  let previousTime = 0

  const project = (target: Vector3, x: number, y: number) => {
    const radiusSquared = x * x + y * y
    const z = radiusSquared <= 0.5 ? Math.sqrt(1 - radiusSquared) : 0.5 / Math.sqrt(radiusSquared)
    return target.set(x, y, z).normalize()
  }

  const release = (time: number) => {
    dragging = false
    returning = true
    // q and -q describe the same pose. Always restore along the shorter arc, without Euler wraparound.
    const sign = rotation.w < 0 ? -1 : 1
    returnOffset.set(rotation.x * sign, rotation.y * sign, rotation.z * sign)
    const sine = returnOffset.length()
    if (sine > 1e-8) returnOffset.multiplyScalar((2 * Math.atan2(sine, rotation.w * sign)) / sine)
    else returnOffset.set(0, 0, 0)
    const heldTime = Math.max(0, time - previousTime)
    returnVelocity
      .copy(velocity)
      .multiplyScalar(Math.exp(-heldTime / 0.06))
      .clampLength(0, 6)
  }

  return {
    rotation,
    get orientation() {
      return orientation.copy(rotation).multiply(facing).normalize()
    },
    get dragging() {
      return dragging
    },
    get returning() {
      return returning
    },
    begin(x: number, y: number, time: number, visibleOrientation?: Quaternion) {
      // Catch an automatic entrance at exactly the pose under the pointer, not at the controller's idle pose.
      if (visibleOrientation) rotation.copy(visibleOrientation).multiply(inverseCamera.copy(facing).invert()).normalize()
      project(previousPoint, x, y)
      previousTime = time
      velocity.set(0, 0, 0)
      dragging = true
      returning = false
    },
    drag(x: number, y: number, cameraRotation: Quaternion, time: number) {
      if (!dragging) return
      project(point, x, y)
      increment.setFromUnitVectors(previousPoint, point)
      inverseCamera.copy(cameraRotation).invert()
      increment.premultiply(cameraRotation).multiply(inverseCamera).normalize()
      rotation.premultiply(increment).normalize()

      const elapsed = Math.max(0.001, time - previousTime)
      sampleVelocity.set(increment.x, increment.y, increment.z)
      const sine = sampleVelocity.length()
      if (sine > 1e-8) sampleVelocity.multiplyScalar((2 * Math.atan2(sine, increment.w)) / (sine * elapsed))
      else sampleVelocity.set(0, 0, 0)
      velocity.lerp(sampleVelocity, 1 - Math.exp(-elapsed * 35))
      previousPoint.copy(point)
      previousTime = time
    },
    release,
    rotate(axis: Vector3, angle: number, time: number) {
      increment.setFromAxisAngle(axis, angle)
      rotation.premultiply(increment).normalize()
      velocity.set(0, 0, 0)
      previousTime = time
      release(time)
    },
    step(elapsed: number, reducedMotion = false, targetFacing?: Quaternion) {
      // Facing is a continuous layer, not a state entered after the spring settles.
      // Freeze it only under direct manipulation so catching or releasing the logo never changes its pose.
      if (!dragging && targetFacing && elapsed > 0) {
        facing.slerp(targetFacing, 1 - Math.exp(-elapsed / (reducedMotion ? 0.06 : 0.22)))
      }
      if (dragging || !returning || elapsed <= 0) return returning
      if (reducedMotion) {
        returnOffset.multiplyScalar(Math.exp(-elapsed / 0.06))
        returnVelocity.set(0, 0, 0)
      } else {
        // Closed-form underdamped spring. Exact elapsed-time integration avoids frame-rate-dependent bounce.
        const frequency = 12
        const damping = frequency * 0.7
        const oscillation = Math.sqrt(frequency * frequency - damping * damping)
        const decay = Math.exp(-damping * elapsed)
        const sine = Math.sin(oscillation * elapsed)
        const cosine = Math.cos(oscillation * elapsed)
        for (const axis of ['x', 'y', 'z'] as const) {
          const offset = returnOffset[axis]
          const speed = returnVelocity[axis]
          const coefficient = (speed + damping * offset) / oscillation
          const nextOffset = offset * cosine + coefficient * sine
          returnOffset[axis] = nextOffset * decay
          returnVelocity[axis] = (speed * cosine - (damping * coefficient + oscillation * offset) * sine) * decay
        }
      }

      const angle = returnOffset.length()
      if (angle < 0.0002 && returnVelocity.lengthSq() < 0.000004) {
        rotation.identity()
        returning = false
      } else if (angle > 1e-8) {
        sampleVelocity.copy(returnOffset).multiplyScalar(1 / angle)
        rotation.setFromAxisAngle(sampleVelocity, angle)
      } else rotation.identity()
      return returning
    }
  }
}

/** Source renderer: a 0.9s outward acceleration and a 0.35s release when scrolling back. */
export function createHomeParticleExit() {
  let phase = 0
  let dispersed = false
  return {
    update(transition: number, elapsed: number) {
      dispersed = dispersed ? transition >= 0.35 : transition > 0.35
      phase = dispersed ? Math.min(1, phase + elapsed / 0.9) : Math.max(0, phase - elapsed / 0.35)
      return phase * phase
    }
  }
}

/** Keep the reference fade windows, but let a timed outward flight finish before scroll can hide it. */
export function getHomeParticleTransition(exitProgress: number, rushProgress = exitProgress) {
  const progress = clampProgress(exitProgress)
  const visibleProgress = Math.min(progress, clampProgress(rushProgress))
  return {
    opacity: 1 - smoothProgress(0.85, 1, visibleProgress),
    light: 1 - smoothProgress(0, 0.3, progress),
    active: visibleProgress < 1
  }
}

/** Rebuild hidden fields behind the lens; retarget unfinished, visible flights from their current GPU samples. */
export function createHomeParticleFlow() {
  let exit = createHomeParticleExit()
  let previous = 0
  let armed = false
  let returning = false
  let entryProgress = 1
  let previousEntrySample = 1
  let exitComplete = false
  let entryFromCurrent = false
  let entryOpacityStart = 1
  let departureOpacity = 1
  let lastOpacity = 1

  return {
    update(transition: number, elapsed: number, reducedMotion = false, simulationElapsed = elapsed) {
      const progress = clampProgress(transition)
      // GPU motion and its lifecycle must consume the same time. Opacity-only reduced motion needs no simulation clock.
      const delta = Math.max(0, reducedMotion ? elapsed : simulationElapsed)
      const movingUp = progress < previous
      const movingDown = progress > previous
      // At phase zero the new history sample repeats P. Keep its captured tangent if the very next sample departs again.
      const preserveEntryVelocity = movingDown && progress > 0.35 && returning && entryFromCurrent && entryProgress === 0
      if (movingDown && progress > 0.35) {
        // An interrupted flight has already left normal flow, even if the next rush never finishes.
        // Keep the next arrival armed instead of requiring another visit to the fully hidden state.
        armed ||= returning
        if (returning) departureOpacity = lastOpacity
        returning = false
        entryProgress = 1
      }

      const beginEntry = armed && movingUp && progress <= 0.72
      const resetEntry = beginEntry && (reducedMotion || exitComplete)
      const resumeEntry = beginEntry && !resetEntry
      const previousEntryProgress = beginEntry ? 0 : entryProgress
      const entryHistoryProgress = beginEntry ? 0 : previousEntrySample
      previousEntrySample = previousEntryProgress
      const wasEntering = entryProgress < 1
      if (beginEntry) {
        entryProgress = 0
        returning = true
        armed = false
        exitComplete = false
        entryFromCurrent = resumeEntry
        entryOpacityStart = reducedMotion ? 0 : resumeEntry ? lastOpacity : 1
        exit = createHomeParticleExit()
      } else if (wasEntering) {
        entryProgress = Math.min(1, entryProgress + delta / (reducedMotion ? 0.35 : 0.9))
      }
      // Keep the final flight sample active so GPU particles can detect crossing their individual landing times.
      const entering = beginEntry || wasEntering
      const rush = exit.update(returning ? 0 : progress, delta)
      if (!returning && (progress >= 0.85 || (!reducedMotion && rush >= 1))) armed = true
      previous = progress

      const visibility = getHomeParticleTransition(progress, reducedMotion ? progress : rush)
      // A completed rush can still be visible on a partial scroll. Only a genuinely hidden field may be rebuilt.
      // Once hidden, keep it hidden until the camera-back arrival starts instead of reviving the old scattered field.
      if (!returning && !visibility.active) exitComplete = true
      if (exitComplete) {
        visibility.active = false
        visibility.opacity = 0
      }
      const opacity =
        visibility.opacity *
        (returning ? entryOpacityStart + (1 - entryOpacityStart) * smoothProgress(0, 1, entryProgress) : departureOpacity)
      lastOpacity = opacity
      return {
        ...visibility,
        opacity,
        rush,
        entering,
        resetEntry,
        resumeEntry,
        entryFromCurrent,
        preserveEntryVelocity,
        allowRespawn: !armed && !entering && (reducedMotion || rush < 0.001),
        entryProgress,
        previousEntryProgress,
        entryHistoryProgress,
        settlingEntry: !entering && returning && entryHistoryProgress < 1,
        nearFade: !reducedMotion && entering ? 1 - smoothProgress(0.8, 1, entryProgress) : 0
      }
    }
  }
}

/** Independent life phases and landing windows; RG retain the approved normal-flow seeds unchanged. */
export function createHomeParticleLifeSeeds(side: number) {
  const seeds = new Float32Array(side * side * 4)
  let state = 0x6275696c
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
  for (let index = 0; index < seeds.length; index += 4) {
    seeds[index] = random()
    seeds[index + 1] = 0.55 + random() * 1.1
    seeds[index + 2] = seeds[index]! * 0.18
    seeds[index + 3] = 0.7 + ((seeds[index + 1]! - 0.55) / 1.1) * 0.28
  }
  return seeds
}

export function createFrameLoop(render: (time: number) => boolean | void) {
  let animationFrame = 0
  let running = false

  const stop = () => {
    running = false
    if (animationFrame !== 0) cancelAnimationFrame(animationFrame)
    animationFrame = 0
  }

  const tick = (time: number) => {
    animationFrame = 0
    if (!running) return

    if (render(time) === false) {
      stop()
      return
    }

    animationFrame = requestAnimationFrame(tick)
  }

  return {
    start() {
      if (running) return
      running = true
      animationFrame = requestAnimationFrame(tick)
    },
    stop
  }
}
