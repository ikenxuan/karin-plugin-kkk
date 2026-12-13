import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

import * as motion from '../lib/home-motion'
import * as bloom from '../lib/home-reference-bloom'

const source = (name: string) => readFileSync(new URL(`../components/home/${name}.tsx`, import.meta.url), 'utf8')
const shaders = readFileSync(new URL('../lib/home-world-shaders.ts', import.meta.url), 'utf8')
const docsRequire = createRequire(new URL('../package.json', import.meta.url))
const { BufferAttribute, BufferGeometry, Group, Mesh, PerspectiveCamera, Quaternion, Ray, Vector3 } = await import(
  pathToFileURL(docsRequire.resolve('three/src/Three.Core.js')).href
)
const identity = new Quaternion()

const rotationController = () => {
  expect(motion.createHomeLogoRotation).toBeTypeOf('function')
  return motion.createHomeLogoRotation()
}

describe('home logo transition shake transform', () => {
  it('keeps the fading SVG on the same projected plane while the 3D logo moves and turns', () => {
    const project = motion.createHomeLogoHandoffProjection()
    const camera = new PerspectiveCamera(90, 2, 0.1, 100)
    camera.position.z = 10
    camera.updateMatrixWorld(true)
    const logo = new Group()
    logo.scale.setScalar(2)
    logo.updateMatrixWorld(true)

    const rest = project(camera, logo.matrixWorld, 2, 800, 400, 80)
    const topLeft = new Vector3(0, 0, 0).applyMatrix4(rest)
    const bottomRight = new Vector3(80, 80, 0).applyMatrix4(rest)
    expect(topLeft.x).toBeCloseTo(0)
    expect(topLeft.y).toBeCloseTo(0)
    expect(bottomRight.x).toBeCloseTo(80)
    expect(bottomRight.y).toBeCloseTo(80)

    logo.position.y = 1
    logo.rotation.x = Math.PI / 3
    logo.updateMatrixWorld(true)
    const turned = project(camera, logo.matrixWorld, 2, 800, 400, 80)
    const turnedTop = new Vector3(0, 0, 0).applyMatrix4(turned)
    const turnedBottom = new Vector3(80, 80, 0).applyMatrix4(turned)
    // A 60-degree tilt projects the upper edge at depth 10 - sqrt(3), and the lower at 10 + sqrt(3).
    expect(turnedTop.x).toBeCloseTo(40 - 400 / (10 - Math.sqrt(3)))
    expect(turnedTop.y).toBeCloseTo(40 - 400 / (10 - Math.sqrt(3)))
    expect(turnedBottom.x).toBeCloseTo(40 + 400 / (10 + Math.sqrt(3)))
    expect(turnedBottom.y).toBeCloseTo(40)
  })

  it('drives the 2D and 3D logo from the same continuously advancing shake clock', () => {
    const loading = source('HomeLoadingScreen')
    const world = source('HeroWorldCanvas')

    expect(loading).toContain('progress.setLogoTransitionShakeTime(shake.time)')
    expect(loading).toContain('getHomeLogoTransitionShake(shake.time)')
    expect(world).toContain('loadProgress?.getLogoTransitionShakeTime() ?? HOME_LOGO_ANTICIPATION_DURATION')
  })

  it('shakes the actual 3D model in screen space without replacing its baked flip', () => {
    const applyShake = motion.createHomeLogoShakeTransform()
    const logo = new Group()
    logo.position.set(1, 2, 3)
    logo.scale.set(2, 2, 0.6)
    logo.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 3)

    applyShake(logo, identity, 3, { x: 0.05, y: -0.02, rotation: 90, scale: 1.04 })

    expect(logo.position.toArray()).toEqual([1.3, 2.12, 3])
    expect(logo.scale.x).toBeCloseTo(2.08)
    expect(logo.scale.z).toBeCloseTo(0.624)
    const expected = new Quaternion()
      .setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 3))
    expect(logo.quaternion.angleTo(expected)).toBeLessThan(1e-7)
  })

  it('keeps jitter aligned to the camera and applies a settled sample without accumulating any transform', () => {
    const applyShake = motion.createHomeLogoShakeTransform()
    const logo = new Group()
    const cameraRotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    applyShake(logo, cameraRotation, 4, { x: 0.1, y: 0.05, rotation: 30, scale: 1 })
    expect(logo.position.x).toBeCloseTo(0)
    expect(logo.position.y).toBeCloseTo(-0.2)
    expect(logo.position.z).toBeCloseTo(-0.4)
    const expected = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 6)
    expect(logo.quaternion.angleTo(expected)).toBeLessThan(1e-7)
    const before = logo.matrix.compose(logo.position, logo.quaternion, logo.scale).clone()
    applyShake(logo, cameraRotation, 4, { x: 0, y: 0, rotation: 0, scale: 1 })
    logo.updateMatrix()
    expect(logo.matrix.elements).toEqual(before.elements)
  })
})

describe('home logo direct manipulation', () => {
  it('catches a tumbling entrance at its currently visible orientation and never lets the intro take it back', () => {
    const controller = rotationController()
    const visiblePose = new Quaternion().setFromAxisAngle(new Vector3(1, 0.2, 0.1).normalize(), 1.8)
    controller.step(0.2, false, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.2))
    controller.begin(0, 0, 0.2, visiblePose)
    expect(controller.orientation.angleTo(visiblePose)).toBeLessThan(1e-7)
    controller.drag(0.4, 0.1, identity, 0.22)
    const held = controller.orientation.clone()
    expect(held.angleTo(visiblePose)).toBeGreaterThan(0.2)
    controller.step(4, false, identity)
    expect(controller.orientation.angleTo(held)).toBeLessThan(1e-7)
    controller.release(4.5)
    controller.step(1 / 120, false, identity)
    expect(controller.orientation.angleTo(held)).toBeLessThan(0.04)
    for (let frame = 0; frame < 360; frame++) controller.step(1 / 120, false, identity)
    expect(controller.orientation.angleTo(identity)).toBeLessThan(0.001)
  })

  it('tracks each pointer sample immediately, with no spring during the drag', () => {
    const controller = rotationController()
    controller.begin(0, 0, 0)
    controller.drag(0.6, 0, identity, 0.02)
    const tracked = controller.rotation.clone()

    expect(tracked.angleTo(identity)).toBeGreaterThan(0.4)
    expect(tracked.length()).toBeCloseTo(1, 12)
    controller.step(0.2)
    expect(controller.rotation.angleTo(tracked)).toBeLessThan(1e-7)
    expect(controller.dragging).toBe(true)
  })

  it('allows rotation around all three axes, including rolling around the projected centre', () => {
    const controller = rotationController()
    controller.begin(0.8, 0, 0)
    controller.drag(0, 0.8, identity, 0.02)
    expect(Math.abs(controller.rotation.x)).toBeGreaterThan(0.05)
    expect(Math.abs(controller.rotation.y)).toBeGreaterThan(0.05)
    expect(Math.abs(controller.rotation.z)).toBeGreaterThan(0.1)

    for (let sample = 1; sample <= 120; sample++) {
      const angle = (sample / 120) * Math.PI * 8
      controller.drag(Math.cos(angle) * 1.6, Math.sin(angle) * 1.6, identity, sample / 120 + 0.02)
    }
    expect(controller.rotation.toArray().every(Number.isFinite)).toBe(true)
    expect(controller.rotation.length()).toBeCloseTo(1, 12)
  })

  it('rotates in camera space even when the camera is not frontal', () => {
    const front = rotationController()
    const side = rotationController()
    const cameraRotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    front.begin(0, 0, 0)
    side.begin(0, 0, 0)
    front.drag(0, 0.6, identity, 0.02)
    side.drag(0, 0.6, cameraRotation, 0.02)
    const expected = cameraRotation.clone().multiply(front.rotation).multiply(cameraRotation.clone().invert())
    expect(side.rotation.angleTo(expected)).toBeLessThan(1e-7)
  })

  it('returns quickly, crosses the rest pose once, and settles with restrained rebound', () => {
    const controller = rotationController()
    controller.begin(0, 0, 0)
    controller.drag(0.65, 0.1, identity, 0.02)
    // A held pose has no fling momentum; only the spring supplies the rebound.
    controller.release(0.6)
    const initial = controller.rotation.clone()
    const initialAxis = new Vector3(initial.x, initial.y, initial.z).normalize()
    const signedAngles: number[] = []
    for (let frame = 1; frame <= 240; frame++) {
      controller.step(1 / 120)
      const vector = new Vector3(controller.rotation.x, controller.rotation.y, controller.rotation.z)
      signedAngles.push(2 * Math.atan2(vector.dot(initialAxis), controller.rotation.w))
    }
    expect(Math.abs(signedAngles[23]!)).toBeLessThan(initial.angleTo(identity) * 0.45)
    expect(Math.min(...signedAngles)).toBeLessThan(-0.005)
    expect(Math.abs(Math.min(...signedAngles))).toBeLessThan(initial.angleTo(identity) * 0.12)
    expect(controller.rotation.angleTo(identity)).toBeLessThan(0.001)
    expect(controller.returning).toBe(false)
  })

  it('carries release velocity and can be caught mid-return without jumping', () => {
    const moving = rotationController()
    const held = rotationController()
    for (const controller of [moving, held]) {
      controller.begin(0, 0, 0)
      controller.drag(0.65, 0.1, identity, 0.02)
    }
    moving.release(0.02)
    held.release(0.6)
    moving.step(0.016)
    held.step(0.016)
    expect(moving.rotation.angleTo(held.rotation)).toBeGreaterThan(0.01)

    moving.step(0.15)
    const caught = moving.rotation.clone()
    moving.begin(0.3, -0.2, 0.3)
    moving.drag(0.3, -0.2, identity, 0.31)
    expect(moving.rotation.angleTo(caught)).toBeLessThan(1e-7)
    moving.drag(0.5, 0.2, identity, 0.33)
    expect(moving.rotation.angleTo(caught)).toBeGreaterThan(0.1)
  })

  it('has the same spring timing at 30, 60 and 144 Hz and survives a long suspended frame', () => {
    const results: (typeof identity)[] = []
    for (const frequency of [30, 60, 144]) {
      const controller = rotationController()
      controller.begin(0, 0, 0)
      controller.drag(0.65, 0.1, identity, 0.02)
      controller.release(0.6)
      for (let frame = 0; frame < frequency / 2; frame++) controller.step(1 / frequency)
      results.push(controller.rotation.clone())
      controller.step(30)
      expect(controller.rotation.angleTo(identity)).toBeLessThan(0.001)
    }
    expect(results[0]!.angleTo(results[1]!)).toBeLessThan(1e-7)
    expect(results[1]!.angleTo(results[2]!)).toBeLessThan(1e-7)
  })

  it('keeps direct tracking but removes release overshoot under reduced motion', () => {
    const controller = rotationController()
    controller.begin(0, 0, 0)
    controller.drag(0.6, 0, identity, 0.02)
    controller.release(0.6)
    let previous = controller.rotation.angleTo(identity)
    for (let frame = 0; frame < 60; frame++) {
      controller.step(1 / 60, true)
      const angle = controller.rotation.angleTo(identity)
      expect(angle).toBeLessThanOrEqual(previous)
      expect(controller.rotation.y).toBeGreaterThanOrEqual(0)
      previous = angle
    }
    expect(previous).toBeLessThan(0.001)
  })

  it('blends the release pointer into the rebound instead of switching pose when the spring finishes', () => {
    const controller = rotationController()
    expect(controller.orientation).toBeDefined()
    const startingFacing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.2)
    const releaseFacing = new Quaternion().setFromAxisAngle(new Vector3(-1, 1, 0).normalize(), 0.27)
    controller.step(2, false, startingFacing)
    controller.begin(-0.5, -0.4, 0)
    controller.drag(0.85, 0.75, identity, 0.1)
    controller.release(0.7)

    let previous = controller.orientation.clone()
    let crossedReturnBoundary = false
    for (let frame = 1; frame <= 216; frame++) {
      const wasReturning = controller.returning
      controller.step(1 / 144, false, releaseFacing)
      const current = controller.orientation.clone()
      if (frame === 36) {
        // Mouse facing must already be catching up while the spring is still returning.
        expect(controller.returning).toBe(true)
        const fullyFaced = controller.rotation.clone().multiply(releaseFacing)
        expect(current.angleTo(fullyFaced)).toBeLessThan(0.16)
      }
      if (wasReturning && !controller.returning) {
        crossedReturnBoundary = true
        expect(current.angleTo(previous)).toBeLessThan(0.003)
        expect(current.angleTo(releaseFacing)).toBeLessThan(0.005)
      }
      if (!wasReturning) expect(current.angleTo(previous)).toBeLessThan(0.003)
      previous = current
    }
    expect(crossedReturnBoundary).toBe(true)
    expect(controller.orientation.angleTo(releaseFacing)).toBeLessThan(0.001)
  })

  it('freezes only the facing layer while dragging and allows catching the combined rebound pose without a jump', () => {
    const controller = rotationController()
    expect(controller.orientation).toBeDefined()
    const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.2)
    const movedFacing = new Quaternion().setFromAxisAngle(new Vector3(1, 1, 0).normalize(), 0.3)
    controller.step(2, false, facing)
    controller.begin(0, 0, 0)
    controller.drag(0.6, 0.4, identity, 0.1)
    const dragged = controller.orientation.clone()
    controller.step(0.2, false, movedFacing)
    expect(controller.orientation.angleTo(dragged)).toBeLessThan(1e-7)
    controller.release(0.6)
    controller.step(0.18, false, movedFacing)
    const caught = controller.orientation.clone()
    controller.begin(0.3, -0.2, 0.8)
    controller.drag(0.3, -0.2, identity, 0.81)
    controller.step(0.05, false, facing)
    expect(controller.orientation.angleTo(caught)).toBeLessThan(1e-7)
  })

  it('uses elapsed time, not frame count, for combined mouse-facing recovery', () => {
    const results: (typeof identity)[] = []
    for (const frequency of [30, 60, 144]) {
      const controller = rotationController()
      expect(controller.orientation).toBeDefined()
      const facing = new Quaternion().setFromAxisAngle(new Vector3(-1, 1, 0).normalize(), 0.27)
      controller.begin(0, 0, 0)
      controller.drag(0.65, 0.1, identity, 0.02)
      controller.release(0.6)
      for (let frame = 0; frame < frequency / 2; frame++) controller.step(1 / frequency, false, facing)
      results.push(controller.orientation.clone())
      controller.step(30, false, facing)
      expect(controller.orientation.angleTo(facing)).toBeLessThan(1e-7)
    }
    // angleTo magnifies slerp roundoff near identical quaternions; this is below 0.00006 degrees.
    expect(results[0]!.angleTo(results[1]!)).toBeLessThan(1e-6)
    expect(results[1]!.angleTo(results[2]!)).toBeLessThan(1e-6)
  })

  it('removes the explore CTA and picks the real logo, not its former fixed screen region', () => {
    expect(source('OrchestratedHome')).not.toContain('探索 KTR 模板骨架展示')
    expect(source('OrchestratedHome')).not.toContain('setLogoHovered')
    const world = source('HeroWorldCanvas')
    expect(world).toContain('raycaster.intersectObjects(logoGroup.children, false, logoHits)')
    expect(world).toContain('setPointerCapture')
    expect(world).toContain('releasePointerCapture')
    expect(world).toContain('pointercancel')
    expect(world).toContain('lostpointercapture')
    expect(world).toContain('touch-none')
    expect(world).toContain('方向键旋转')
    expect(world).not.toContain('getBoundingClientRect')
  })

  it('ties diffuse logo illumination to the actual logo position and continuous hover energy', () => {
    const world = source('HeroWorldCanvas')
    expect(world).toContain('terrainUniforms.uLogoPos.value.copy(logoGroup.position)')
    expect(world).toContain('uLogoIntensity.value = 0.6 + hoverVal * 12')
    expect(shaders).toContain('uLogoIntensity / (logoDistanceSquared + 1.0)')
    expect(shaders).toContain('albedo * logoDiffuse * uLightColor * logoAttenuation')
    expect(source('CustomCursor')).toContain('home-logo-pointer')
  })
})

describe('reference atmosphere, particle exit and solid logo', () => {
  it('uses reference distance haze, with no camera-height-dependent density or scroll colour mask', () => {
    expect(shaders).not.toContain('uFogHeightFalloff')
    expect(shaders).toContain('1.0 - min(distanceToSurface * uFogDensity, 1.0)')
    expect(shaders).toContain('mix(homeSkyHaze(direction), color, transmittance)')
    expect(source('HeroWorldCanvas')).not.toContain('worldFade')
    expect(source('HeroWorldCanvas')).toContain('uFogDensity: { value: 0.03 }')
  })

  it('uses the reference timed rush: trigger at 35%, accelerate over 0.9s, return over 0.35s', () => {
    expect(motion.createHomeParticleExit).toBeTypeOf('function')
    const exit = motion.createHomeParticleExit()
    expect(exit.update(0.35, 1)).toBe(0)
    expect(exit.update(0.36, 0.45)).toBeCloseTo(0.25)
    expect(exit.update(0.35, 0)).toBeCloseTo(0.25)
    expect(exit.update(0.8, 0.45)).toBeCloseTo(1)
    expect(exit.update(0.1, 0.175)).toBeCloseTo(0.25)
    expect(exit.update(0, 0.175)).toBe(0)
    expect(shaders).not.toContain('rushPosition')
    expect(shaders).not.toContain('bounceEnvelope')
    expect(shaders).toContain('rushDir * uRush * (rushSeed.x * 1.3 + 0.25) * uDeltaTime * 30.0')
    // Normal mouse attraction, curl and inertia are deliberately unchanged.
    expect(shaders).toContain('mix(0.52, 1.04, uAttractorOn)')
    expect(source('HeroWorldCanvas')).toContain('uCurlFrequency: { value: 0.2 }')
    expect(source('HeroWorldCanvas')).toContain('uCurlAmplitude: { value: 0.5 }')
    expect(source('HeroWorldCanvas')).toContain('uInertia: { value: 0.95 }')
  })

  it('keeps logo depth writes while fading between the SVG and 3D mark', () => {
    const world = source('HeroWorldCanvas')
    const material = world.slice(world.indexOf('const logoMat'), world.indexOf('for (const shape'))
    expect(material).toContain('transparent: Boolean(loadProgress)')
    expect(material).toContain('depthWrite: true')
    expect(material).toContain('color = mix(vec3(1.34, 1.34, 1.27), color, uIgnition)')
    expect(material).toContain('gl_FragColor = vec4(color * uFade, uHandoffOpacity)')
    expect(world).toContain('uHandoffOpacity.value = logoHandoffOpacity')
    expect(world).not.toContain('focus-visible:ring')
  })

  it('excludes particles at spawn, simulation steps and interpolated trails from a sphere larger than the model', () => {
    expect(motion.getHomeLogoGeometryRadius).toBeTypeOf('function')
    expect(motion.createHomeLogoAirWall).toBeTypeOf('function')
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0]), 3))
    const logo = new Group()
    logo.add(new Mesh(geometry))
    logo.position.set(3, 4, 5)
    logo.scale.setScalar(1.65)
    logo.quaternion.setFromAxisAngle(new Vector3(1, 1, 1).normalize(), 1.3)
    const modelRadius = motion.getHomeLogoGeometryRadius(logo)
    // Actual vertices need a unit sphere, not the sqrt(2) sphere around their bounding box.
    expect(modelRadius).toBeCloseTo(1, 12)
    const wall = motion.createHomeLogoAirWall(modelRadius)
    const radius = wall.update(1.65, false, 0)
    expect(radius).toBeGreaterThan(1.65)
    expect(radius).toBeLessThan(1.74)
    logo.updateMatrixWorld(true)
    const vertex = new Vector3()
    for (let index = 0; index < 4; index++) {
      vertex.fromBufferAttribute(geometry.attributes.position, index).applyMatrix4(logo.matrixWorld)
      expect(vertex.distanceTo(logo.position)).toBeLessThan(radius)
    }
    geometry.dispose()
    expect(shaders).toContain('constrainLogoParticle')
    expect(shaders).toContain('keepOutsideLogo')
    expect(shaders).toContain('entry >= 0.0 && entry <= 1.0')
  })

  it('expands the air wall quickly then slows down, without leaving a screen-sized void', () => {
    expect(motion.createHomeLogoAirWall).toBeTypeOf('function')
    const wall = motion.createHomeLogoAirWall(2)
    const rest = wall.update(1.5, false, 0)
    const first = wall.update(1.5, true, 0.1)
    const second = wall.update(1.5, true, 0.1)
    const maximum = wall.update(1.5, true, 10)
    expect(rest).toBeGreaterThan(3)
    expect(rest).toBeLessThan(3.15)
    expect(first - rest).toBeGreaterThan(second - first)
    expect(first - rest).toBeGreaterThan((maximum - rest) * 0.55)
    expect(maximum).toBeGreaterThan(rest * 1.3)
    expect(maximum).toBeLessThan(rest * 1.4)
    expect(wall.update(1.5, false, 0)).toBeCloseTo(maximum, 12)
    const shrinking = wall.update(1.5, false, 0.05)
    expect(shrinking).toBeLessThan(maximum)
    expect(shrinking).toBeGreaterThan(rest)
    const reversed = wall.update(1.5, true, 0.05)
    expect(reversed).toBeGreaterThan(shrinking)
    expect(reversed).toBeLessThan(maximum)
    expect(wall.update(1.5, false, 10)).toBeCloseTo(rest, 12)
  })

  it('keeps the hover attractor behind the logo and outside its expanded air wall', () => {
    expect(motion.setHomeLogoRearAttractor).toBeTypeOf('function')
    const target = new Vector3()
    const ray = new Ray(new Vector3(0, 0, 10), new Vector3(0, 0, -1))
    motion.setHomeLogoRearAttractor(target, ray, new Vector3(), 2)
    expect(target.x).toBe(0)
    expect(target.y).toBe(0)
    expect(target.z).toBeLessThan(-2)
    expect(target.z).toBeGreaterThan(-2.2)
  })

  it('preserves the pointer ray when hovering different parts of a rotated or translated logo', () => {
    expect(motion.setHomeLogoRearAttractor).toBeTypeOf('function')
    const target = new Vector3()
    // Use the far intersection at z=-sqrt(3), so the solid logo occludes the particle cluster.
    const ray = new Ray(new Vector3(1, 0, 10), new Vector3(0, 0, -1))
    motion.setHomeLogoRearAttractor(target, ray, new Vector3(), 2)
    expect(target.x).toBe(1)
    expect(target.y).toBe(0)
    expect(target.z).toBeLessThan(-Math.sqrt(3))
    expect(target.z).toBeGreaterThan(-2)

    const pivot = new Vector3(3, -2, 4)
    ray.set(new Vector3(13, -1, 4), new Vector3(-1, 0, 0))
    motion.setHomeLogoRearAttractor(target, ray, pivot, 2)
    expect(target.y).toBe(-1)
    expect(target.z).toBe(4)
    expect(target.x).toBeLessThan(3 - Math.sqrt(3))
    expect(target.x).toBeGreaterThan(1)
    expect(ray.distanceToPoint(target)).toBeLessThan(1e-8)
  })

  it('keeps a captured drag on the rear hemisphere when the pointer leaves the silhouette', () => {
    expect(motion.setHomeLogoRearAttractor).toBeTypeOf('function')
    const target = new Vector3()
    const ray = new Ray(new Vector3(0, 0, 10), new Vector3(0.6, 0, -0.8))
    motion.setHomeLogoRearAttractor(target, ray, new Vector3(), 2)
    expect(target.length()).toBeGreaterThan(2)
    expect(target.length()).toBeLessThan(2.2)
    expect(target.x).toBeGreaterThan(0)
    expect(target.y).toBe(0)
    expect(target.z).toBeLessThan(0)
  })

  it('keeps air-wall expansion frame-rate independent and covers changes in logo scale', () => {
    expect(motion.createHomeLogoAirWall).toBeTypeOf('function')
    const results: number[] = []
    for (const frequency of [30, 60, 144]) {
      const wall = motion.createHomeLogoAirWall(2)
      for (let frame = 0; frame < frequency / 2; frame++) wall.update(1.5, true, 1 / frequency)
      results.push(wall.update(1.5, true, 0))
      expect(wall.update(2, false, 0)).toBeGreaterThan(4)
    }
    expect(results[0]).toBeCloseTo(results[1]!, 12)
    expect(results[1]).toBeCloseTo(results[2]!, 12)
  })
})

describe('home scene silhouette antialiasing', () => {
  it('multisamples the HDR scene target itself, not just the final screen canvas', () => {
    expect(bloom.createHomeSceneRenderTarget).toBeTypeOf('function')
    const target = bloom.createHomeSceneRenderTarget(1280, 800, 1.25, new Int32Array([8, 4, 2]), false)
    expect(target.width).toBe(1600)
    expect(target.height).toBe(1000)
    expect(target.samples).toBe(4)
    expect(target.depthBuffer).toBe(true)
    expect(target.stencilBuffer).toBe(false)
    // HDR values must reach bloom without clipping or converting to gamma space.
    expect(target.texture.type).toBe(1016)
    expect(target.texture.colorSpace).toBe('')
    target.dispose()
  })

  it('selects only supported samples and keeps the coarse-pointer memory budget smaller', () => {
    expect(bloom.createHomeSceneRenderTarget).toBeTypeOf('function')
    const coarse = bloom.createHomeSceneRenderTarget(390, 844, 0.8, new Int32Array([8, 4, 2]), true)
    const lowSamples = bloom.createHomeSceneRenderTarget(390, 844, 1, new Int32Array([2]), false)
    const unsupported = bloom.createHomeSceneRenderTarget(390, 844, 1, new Int32Array(), false)
    expect(coarse.samples).toBe(2)
    expect(coarse.width).toBe(312)
    expect(coarse.height).toBe(675)
    expect(lowSamples.samples).toBe(2)
    expect(unsupported.samples).toBe(0)
    for (const target of [coarse, lowSamples, unsupported]) target.dispose()
  })
})
