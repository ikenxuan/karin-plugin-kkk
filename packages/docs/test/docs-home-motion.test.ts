import { readFileSync, statSync } from 'node:fs'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AmbientParticles } from '../components/home/AmbientParticles'
import {
  createFrameLoop,
  createHomeParticleLifeSeeds,
  dampHomeLogoHover,
  getHomeParticleTransition,
  getHomeWorldJourney,
  shouldContinueHomeWorldFrame,
  snapHomeGroundTravel,
  updatePointerNdc
} from '../lib/home-motion'
import { bakeTerrain, bakeTerrainAsync, createTerrainHeightSampler, getTerrainHeight, intersectTerrainRay } from '../lib/home-terrain'
import { getHomeWorldScrollState } from '../lib/home-world-scroll'

const source = (name: string) => readFileSync(new URL(`../components/home/${name}.tsx`, import.meta.url), 'utf8')
const rootLayout = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8')
const homeLayout = readFileSync(new URL('../app/(home)/layout.tsx', import.meta.url), 'utf8')
const homeWorldShaders = readFileSync(new URL('../lib/home-world-shaders.ts', import.meta.url), 'utf8')
const referenceBloom = readFileSync(new URL('../lib/home-reference-bloom.ts', import.meta.url), 'utf8')
const asset = (name: string) => new URL(`../public/home-world/${name}`, import.meta.url)

describe('homepage media and immediate pointer contract', () => {
  it('does not keep the full 3D world rendering after all visible motion settles', () => {
    const idle = {
      firstFramePending: false,
      intro: false,
      logoEntrance: false,
      particles: false,
      logoReturn: false,
      hover: false,
      pointer: false,
      cursorLight: false
    }

    expect(shouldContinueHomeWorldFrame(idle)).toBe(false)
    for (const activity of Object.keys(idle) as Array<keyof typeof idle>) {
      expect(shouldContinueHomeWorldFrame({ ...idle, [activity]: true }), `${activity} must keep its animation live`).toBe(true)
    }
  })

  it('rotates from the reference frontal shot into a vertical ground view before travelling', () => {
    const start = getHomeWorldJourney(0, 0)
    const halfway = getHomeWorldJourney(0.05, 0.5)
    const overhead = getHomeWorldJourney(0.1, 1)
    const end = getHomeWorldJourney(1, 1)

    expect(start.cameraY).toBeCloseTo(-2.09)
    expect(start.cameraZ).toBeCloseTo(10.72)
    expect(start.pitch).toBeCloseTo(-0.138898)
    expect(halfway.pitch).toBeGreaterThan(start.pitch)
    expect(halfway.pitch).toBeLessThan(Math.PI / 2)
    expect(halfway.cameraZ).toBeGreaterThan(start.cameraZ)
    expect(overhead.pitch).toBeCloseTo(Math.PI / 2)
    expect(end.pitch).toBe(overhead.pitch)
    expect(end.cameraZ).toBeGreaterThan(overhead.cameraZ)
    expect(end.groundTravel).toBeGreaterThan(overhead.groundTravel)
    expect(end.cameraY).toBe(overhead.cameraY)
  })

  it('finishes an unrolled vertical view by the time the logo has disappeared', () => {
    const logoExit = getHomeWorldJourney(0, 0.82)
    const content = getHomeWorldJourney(0.5, 1)

    expect(logoExit.pitch).toBe(Math.PI / 2)
    expect(logoExit.parallax).toBe(0)
    expect(content.pitch).toBe(logoExit.pitch)
    expect(logoExit.cameraY).toBeGreaterThanOrEqual(11)
    expect(content.cameraY).toBe(logoExit.cameraY)
  })

  it('keeps the overhead camera well above even the tallest rocks without following their relief', () => {
    const world = source('HeroWorldCanvas')
    const rockyPeak = getTerrainHeight(20, 20) + 0.7
    for (let step = 0; step <= 100; step++) {
      const view = getHomeWorldJourney(step / 100, 1)
      expect(view.cameraY - rockyPeak).toBeGreaterThan(6)
      expect(view.cameraY).toBe(getHomeWorldJourney(0, 1).cameraY)
    }
    expect(world).not.toContain('floorFollow')
    expect(world).not.toContain('cameraGround')
  })

  it('anchors the moving terrain window to complete grid cells instead of resampling moving vertices', () => {
    expect(source('HeroWorldCanvas')).toContain('snapHomeGroundTravel(journey.groundTravel, terrainSegments)')
    for (const segments of [256, 512]) {
      const cell = 40 / segments
      const worldVertexZ = 5.72 + 15
      for (const travel of [0, 0.013, 0.07, 0.16, 2.74, 7.39, 16.78, 30]) {
        const windowTravel = snapHomeGroundTravel(travel, segments)
        expect(windowTravel / cell).toBe(Math.round(windowTravel / cell))
        expect(windowTravel).toBeLessThanOrEqual(travel)
        expect(travel - windowTravel).toBeLessThan(cell)
        const row = (worldVertexZ - (5.72 + windowTravel - 20)) / cell
        expect(row).toBeCloseTo(Math.round(row), 10)
        const surfaceUv = 0.5 - (worldVertexZ - (5.72 + windowTravel)) / 40 - windowTravel / 40
        expect(surfaceUv).toBeCloseTo(0.125, 12)
      }
    }
  })

  it('uses the reference continuous bloom prefilter without discrete hover thresholds', () => {
    const threshold = Number(referenceBloom.match(/readonly threshold = ([\d.]+)/)?.[1])
    const strength = Number(referenceBloom.match(/strength = ([\d.]+)/)?.[1])
    expect(threshold).toBe(0.1)
    expect(strength).toBe(0.5)
    expect(referenceBloom).toContain('color * (contribution * uStrength * uStrength)')
    const bloomEnergy = (hover: number) => {
      const luminance = 0.678 + hover * 0.174
      return luminance * Math.max(0, luminance - threshold) * strength ** 2
    }
    expect(bloomEnergy(0)).toBeGreaterThan(0)
    expect(bloomEnergy(1)).toBeGreaterThan(bloomEnergy(0))
    for (let step = 1; step <= 1000; step++) {
      const difference = bloomEnergy(step / 1000) - bloomEnergy((step - 1) / 1000)
      expect(difference).toBeGreaterThanOrEqual(0)
      expect(difference).toBeLessThan(0.003)
    }
  })

  it('brightens and dims the logo continuously over real elapsed time, including interrupted hovers', () => {
    for (const frequency of [30, 60, 144]) {
      let hover = 0
      for (let frame = 0; frame < frequency * 2; frame++) {
        const next = dampHomeLogoHover(hover, true, 1 / frequency)
        expect(next).toBeGreaterThan(hover)
        expect(next - hover).toBeLessThan(0.072)
        hover = next
      }
      expect(hover).toBeCloseTo(1 - Math.exp(-2 / 0.45), 10)
      const fading = dampHomeLogoHover(hover, false, 0.2)
      expect(fading).toBeGreaterThan(0)
      expect(fading).toBeLessThan(hover)
      const reversed = dampHomeLogoHover(fading, true, 0.1)
      expect(reversed).toBeGreaterThan(fading)
      expect(reversed).toBeLessThan(1)
    }
    expect(dampHomeLogoHover(0.4, true, 0)).toBe(0.4)
    expect(dampHomeLogoHover(0.4, false, -1)).toBe(0.4)
    expect(dampHomeLogoHover(0, true, 2)).toBeCloseTo(0.988256, 5)
    expect(source('HeroWorldCanvas')).toContain('dampHomeLogoHover(hoverVal, logoHovered, elapsed)')
  })

  it('scrubs the exit in both directions and stops particles and their lights after it', () => {
    expect(getHomeParticleTransition(0)).toEqual({ opacity: 1, light: 1, active: true })
    const middle = getHomeParticleTransition(0.5)
    expect(middle.opacity).toBe(1)
    expect(middle.light).toBe(0)
    expect(getHomeParticleTransition(0.15).light).toBeCloseTo(0.5)
    expect(getHomeParticleTransition(0.85).opacity).toBe(1)
    expect(getHomeParticleTransition(0.925).opacity).toBeCloseTo(0.5)
    expect(getHomeParticleTransition(1)).toEqual({ opacity: 0, light: 0, active: false })
    expect(getHomeParticleTransition(2)).toEqual(getHomeParticleTransition(1))
    expect(getHomeParticleTransition(0.5)).toEqual(middle)
    expect(getHomeParticleTransition(-1)).toEqual(getHomeParticleTransition(0))
  })

  it('gives particles different life lengths so stationary replenishment never repeats one shared cycle', () => {
    const seeds = createHomeParticleLifeSeeds(32)
    expect(seeds).toEqual(createHomeParticleLifeSeeds(32))
    expect(seeds).toHaveLength(32 * 32 * 4)
    const rates = Array.from({ length: 1024 }, (_, index) => seeds[index * 4 + 1]!)
    expect(new Set(rates).size).toBeGreaterThan(1000)
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(0.55)
    expect(Math.max(...rates)).toBeLessThanOrEqual(1.65)
    const ages = Array.from({ length: 1024 }, (_, index) => seeds[index * 4]!)
    const birthWindows = new Array(40).fill(0)
    for (let frame = 0; frame < 1200; frame++) {
      for (let particle = 0; particle < ages.length; particle++) {
        ages[particle]! += (0.3 * rates[particle]!) / 60
        if (ages[particle]! >= 1) {
          ages[particle]! -= 1
          birthWindows[Math.floor(frame / 30)]!++
        }
      }
    }
    expect(Math.min(...birthWindows)).toBeGreaterThan(90)
    expect(Math.max(...birthWindows)).toBeLessThan(230)
  })

  it('keeps WebGL browser-only and uses the lightweight scene settings for touch devices', () => {
    const home = source('OrchestratedHome')
    const world = source('HeroWorldCanvas')
    const cursor = source('CustomCursor')

    expect(home).toContain('ssr: false')
    expect(world).toContain("matchMedia('(pointer: coarse)')")
    expect(cursor).toContain("matchMedia('(pointer:fine)')")
  })

  it('keeps the 3D camera travelling across the whole page after the hero transition', () => {
    const start = getHomeWorldJourney(0, 0)
    const middle = getHomeWorldJourney(0.5, 1)
    const end = getHomeWorldJourney(1, 1)

    expect(middle.cameraZ).toBeGreaterThan(start.cameraZ)
    expect(end.cameraZ).toBeGreaterThan(middle.cameraZ)
    expect(end.groundTravel).toBeGreaterThan(middle.groundTravel)
    expect(end.cameraY).toBeGreaterThan(start.cameraY)
    expect(getHomeWorldJourney(2, 2)).toEqual(end)
  })

  it('keeps visible GPU particles and their ground lights over the original wide terrain during the camera journey', () => {
    const world = `${source('HeroWorldCanvas')}\n${homeWorldShaders}`

    expect(world).toContain('POSITION_TARGET_COUNT = 3')
    expect(world).toContain('const trailPointCount = isCoarse ? 1 : 9')
    expect(world).toContain('uCurlFrequency')
    expect(world).toContain('uCurlAmplitude')
    expect(world).toContain('uParticleLightMap')
    expect(world).toContain('particleLightScene')
    expect(world).toContain('renderer.setRenderTarget(particleLightTarget)')
    expect(world).toContain('particlePositionTargets')
    expect(world).toContain('dot(normal, lightDirection)')
    expect(world).toContain('journeyProgressRef.current')
    expect(world).not.toContain('worldFade <= 0.002')
  })

  it('shares the baked surface between terrain drawing, particle collisions and particle lighting', () => {
    const world = source('HeroWorldCanvas')
    expect(world.match(/uTerrainSurfaceMap: \{ value: terrainSurfaceTarget.texture \}/g)).toHaveLength(3)
    expect(homeWorldShaders).not.toContain('varying vec3 vLocalXZ;')
  })

  it('uses a defined particle life curve so particle size is not stuck at its one-pixel minimum', () => {
    expect(homeWorldShaders).not.toContain('smoothstep(0.5, 0.4, abs(head.w - 0.5))')
    expect(homeWorldShaders).toContain('(1.0 - smoothstep(0.4, 0.5, abs(head.w - 0.5))) * aParticleUv.x')
    expect(homeWorldShaders).toContain('size <= 0.0 || clipPosition.w <= 0.0')
    expect(homeWorldShaders).toContain('gl_PointSize = 0.0')
  })

  it('uses the provided ground material together with the existing baked light and blue-noise textures', () => {
    const world = `${source('HeroWorldCanvas')}\n${homeWorldShaders}`
    const assets = ['rocks-ground-06-8k-height-2k.webp', 'ground-rocky-light.webp', 'blue-noise.webp']

    expect(world).toContain('createHomeWorldTextureLoader(renderer, resourceSignal, loadProgress)')
    expect(world).toContain('HOME_GROUND.color')
    expect(world).toContain('HOME_GROUND.height')
    expect(world).toContain('HOME_GROUND.roughness')
    expect(world).toContain('HOME_GROUND.normal')
    expect(world).toContain('/home-world/ground-rocky-light.webp')
    expect(world).toContain('/home-world/blue-noise.webp')
    expect(world).toContain('THREE.RepeatWrapping')
    expect(world).toContain('THREE.SRGBColorSpace')
    expect(world).toContain('uGroundHeightMap')
    expect(world).toContain('uLightMap')
    expect(world).toContain('terrainHeightAt')
    expect(world).toContain('texture2D(uGroundHeightMap, uv * 4.0)')
    expect(world).toContain('surfaceRoughness')
    expect(world).toContain('textureLoader.dispose()')

    for (const name of assets) {
      const bytes = statSync(asset(name)).size
      expect(bytes).toBeGreaterThan(1_000)
      expect(bytes).toBeLessThan(name.endsWith('.ktx2') ? 100_000_000 : 5_000_000)
    }
  })

  it('uses scene-space HDR bloom with a single output transform instead of radial glow sprites', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('new EffectComposer(renderer,')
    expect(world).toContain('new HomeReferenceBloomPass(')
    expect(world).not.toContain('new OutputPass()')
    expect(referenceBloom).toContain('color = referenceAces(color)')
    expect(world).toContain('composer.setSize(width, height)')
    expect(world).not.toContain('new THREE.SpriteMaterial')
  })

  it('keeps the camera above the elevated far terrain for the entire scroll journey', () => {
    for (let step = 0; step <= 100; step++) {
      const view = getHomeWorldJourney(0, step / 100)
      expect(view.cameraY - getTerrainHeight(0, view.cameraZ - 5.72)).toBeGreaterThan(0.6)
    }
  })

  it('matches the source terrain valley height and uses a dense rocky surface mesh', () => {
    const world = source('HeroWorldCanvas')

    expect(getTerrainHeight(0, 0)).toBeCloseTo(-4, 3)
    expect(getTerrainHeight(20, 0)).toBeGreaterThan(3)
    expect(getTerrainHeight(20, 0)).toBeLessThan(5)
    expect(world).toContain('const terrainSegments = isCoarse ? 256 : 512')
    expect(homeWorldShaders).toContain('return (bowl - 0.5) * 8.0 + rockRelief * 1.4;')
    expect(homeWorldShaders).toContain('texture2D(uTerrainSurfaceMap, vSurfaceUv)')
    expect(homeWorldShaders).toContain('textureLod(uTerrainSurfaceMap, uv, 0.0)')
    expect(homeWorldShaders).toContain('#include <colorspace_fragment>')
  })

  it('samples the same repeated rock relief on the CPU, including image orientation and bilinear seams', () => {
    const values = [0, 64, 128, 255]
    const pixels = new Uint8ClampedArray(values.flatMap((value) => [value, value, value, 255]))
    const sample = createTerrainHeightSampler(pixels, 2, 2)
    const relief = (x: number, z: number) => sample(x, z) - getTerrainHeight(x, z)

    expect(relief(-2.5, 2.5)).toBeCloseTo(-0.7, 6)
    expect(relief(-2.5, -2.5)).toBeCloseTo((128 / 255 - 0.5) * 1.4, 6)
    expect(relief(0, 0)).toBeCloseTo((values.reduce((a, b) => a + b) / 4 / 255 - 0.5) * 1.4, 6)
    expect(relief(1.2, -3.4)).toBeCloseTo(relief(11.2, -13.4), 6)
  })

  it('keeps the mouse lamp under a stationary pointer instead of extinguishing with motion', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('raycaster.setFromCamera(pointerNdc, camera)')
    expect(world).toContain('uCursorLampRadius: { value: 5.5 }')
    expect(world).toContain('uCursorLampIntensity.value = 2.8 * lampFarFactor * (0.82 + lampMotion * 0.18)')
    expect(world).toContain('1 - Math.exp(-dt / 0.18)')
    expect(world).not.toContain('uCursorLampIntensity.value = 2.8 * lampFarFactor * (reducedMotion ? lampTargetOn : lampMotion)')
  })

  it('uses the reference point brightness and derivative edge while the bloom pyramid spreads its glow', () => {
    expect(homeWorldShaders).toContain('1.0 - smoothstep(min(1.0 - derivative, uHardness), 1.0, radius)')
    expect(homeWorldShaders).toContain('gl_FragColor = vec4(vColor * uBrightness, 1.0) * (alpha * vOpacity)')
    expect(source('HeroWorldCanvas')).toContain('uBrightness: { value: isCoarse ? 0.15 * 9 : 0.15 }')
    expect(source('HeroWorldCanvas')).toContain('uPointSize: { value: 0.08 }')
    expect(source('HeroWorldCanvas')).toContain('uHardness: { value: 0.8 }')
    expect(homeWorldShaders).not.toContain('outerScatter')
    expect(homeWorldShaders).not.toContain('uHaloScale')
  })

  it('casts the reference radius, fourth-power distance falloff and diffuse particle light onto the terrain', () => {
    expect(source('HeroWorldCanvas')).toContain('uPointSize: { value: 0.04 }')
    expect(homeWorldShaders).toContain('vRadius = size * uPointSize * 20.0')
    expect(homeWorldShaders).toContain('pow(1.0 - min(dist / vRadius, 1.0), 4.0)')
    expect(homeWorldShaders).toContain('brightness *= diffuse * uBrightness')
    expect(homeWorldShaders).toContain('vec3 lightDirection = normalize(vParticlePosition - surface + vec3(0.0, 0.001, 0.0));')
    expect(homeWorldShaders).toContain('gl_FragColor = vec4(vColor, 1.0) * brightness')
  })

  it('adds bloom after the 3D scene and disposes its complete render pipeline', () => {
    const world = source('HeroWorldCanvas')

    expect(world.indexOf('composer.addPass(renderPass)')).toBeLessThan(world.indexOf('composer.addPass(bloomPass)'))
    expect(world).toContain('bloomPass.dispose()')
    expect(referenceBloom).toContain('for (const target of this.targets) target.dispose()')
    expect(referenceBloom).toContain('this.material.dispose()')
    expect(referenceBloom).toContain('this.quad.dispose()')
    expect(world).toContain('composer.dispose()')
    expect(world).not.toContain('logoBloomSprite')
  })

  it('keeps particle flow in a stationary curl field and scales acceleration by real elapsed time', () => {
    expect(homeWorldShaders).toContain('curlNoise(position * uCurlFrequency) * uCurlAmplitude * (seed.y + 0.5)')
    expect(homeWorldShaders).toContain('velocity = mix(impulse * uDeltaTime, velocity, pow(uInertia, uDeltaTime * 60.0));')
    expect(homeWorldShaders).not.toContain('uTime * 0.06')
    expect(homeWorldShaders).not.toContain('uDeltaTime * 2.5')
  })

  it('distributes particles volumetrically around the logo instead of flattening respawns onto the valley floor', () => {
    expect(homeWorldShaders).toContain('vec3 sphereRandom(float seed)')
    expect(homeWorldShaders).toContain('vec3 position = uEmitterPosition + sphereRandom(seed) * uPointSpread;')
    expect(homeWorldShaders).toContain('position.y = max(position.y, terrainHeightAt(localXZ) + 0.2);')
    expect(homeWorldShaders).toContain('float initialAge = uReset > 0.5 ? texture2D(uLifeSeeds, vUv).r')
    expect(source('HeroWorldCanvas')).toContain('uPointSpread: { value: 10 }')
  })

  it('matches the reference UV-distributed radii and nine samples spanning half a frame', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('const trailPointCount = isCoarse ? 1 : 9')
    expect(world).toContain('particleUniforms.uTrailSpan.value = 0.5')
    expect(world).toContain('particleViewHistory[1]!.copy(particleViewHistory[0]!)')
    expect(homeWorldShaders).toContain('uViewProjection1 * vec4(position, 1.0)')
    expect(homeWorldShaders).toContain('float historyIndex = aTrail * uTrailSpan')
    expect(homeWorldShaders).toContain('size * uPointSize * uScreenHeight / clipPosition.w')
  })

  it('squares the reference gamma particle palette once and leaves existing linear terrain colours intact', () => {
    expect(source('HeroWorldCanvas')).toContain('setRGB(1, 0.7 ** 2, 0.4 ** 2)')
    expect(source('HeroWorldCanvas')).toContain('setRGB((158 / 255) ** 2, (93 / 255) ** 2, (223 / 255) ** 2)')
    expect(homeWorldShaders).toContain('vColor = mix(uColor0, uColor1, aParticleUv.y * aParticleUv.y)')
    expect(homeWorldShaders).toContain('uLightColor * logoAttenuation')
    expect(homeWorldShaders).toContain('uCursorLampColor * attenuation')
    expect(homeWorldShaders).not.toContain('uColor0 * uColor0')
    expect(homeWorldShaders).not.toContain('uLightColor * uLightColor')
    expect(homeWorldShaders).not.toContain('uCursorLampColor * uCursorLampColor')
  })

  it('matches terrain normal samples to the height-map scale that actually displaces the ground', () => {
    expect(homeWorldShaders).toContain('vec3(-sourceNormal.x, sourceNormal.y, -sourceNormal.z)')
    expect(homeWorldShaders).not.toContain('vNormal = normalize(normalMatrix * normal);')
    expect(homeWorldShaders).toContain('float west = heightAt(vUv - vec2(e, 0.0))')
    expect(homeWorldShaders).not.toContain('vec2 detailUv = uv * 8.0;')
  })

  it('places the cursor lamp on the actual displaced terrain with allocation-free heightfield picking', () => {
    const target = { x: 0, y: 0, z: 0 }
    const terrainY = getTerrainHeight(3, -12)

    expect(intersectTerrainRay({ origin: { x: 3, y: 10, z: -12 }, direction: { x: 0, y: -1, z: 0 } }, target)).toBe(true)
    expect(target).toEqual({ x: 3, y: terrainY, z: -12 })
    expect(intersectTerrainRay({ origin: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 1, z: 0 } }, target)).toBe(false)
  })

  it('picks rising hills above the low camera and follows displaced surfaces while scrolling', () => {
    const target = { x: 0, y: 0, z: 0 }
    const ray = { origin: { x: 0, y: -2, z: -30 }, direction: { x: 1, y: 0.08, z: 0 } }

    expect(intersectTerrainRay(ray, target, -30)).toBe(true)
    expect(target.x).toBeGreaterThan(0)
    expect(target.y).toBeCloseTo(-2 + target.x * 0.08, 3)
    expect(target.z).toBe(-30)

    const rocks = () => 0.35
    expect(intersectTerrainRay({ origin: { x: 2, y: 3, z: -30 }, direction: { x: 0, y: -1, z: 0 } }, target, -30, rocks)).toBe(true)
    expect(target).toEqual({ x: 2, y: 0.35, z: -30 })
  })

  it('shows the authentic template directly in the gallery without a detail dialog', () => {
    const gallery = source('CasesGallerySection')
    const card = source('TemplateShowcaseCard')

    expect(gallery).toContain('SHOWCASE_ITEMS.map')
    expect(gallery).toContain('<TemplateShowcaseCard')
    expect(gallery).toContain('<Link')
    expect(gallery).not.toContain('HomeDialog')
    expect(card).not.toContain('aria-haspopup="dialog"')
    expect(card).not.toContain('查看案例')
  })

  it('never mounts a video or raster image in the home composition', () => {
    for (const name of ['OrchestratedHome', 'BottomSpacerSection', 'CasesGallerySection', 'KtrTemplatePreview']) {
      expect(source(name), name).not.toMatch(/<(?:video|img|Image)\b/)
      expect(source(name), name).not.toMatch(/(?:UI-example\/|\.mp4)/)
    }
  })

  it('positions the cursor from pointer events without interpolation or transform transitions', () => {
    const cursor = source('CustomCursor')
    expect(cursor).not.toContain('requestAnimationFrame')
    expect(cursor).not.toContain('transition-[opacity,transform]')
    const pointerMoveHandler = cursor.slice(cursor.indexOf('const onMove'), cursor.indexOf('const onPointerOver'))
    expect(pointerMoveHandler).not.toContain('setActive')
    expect(pointerMoveHandler).not.toContain('opacity')
    expect(cursor).toContain('pointerover')
    expect(cursor).toContain('pointerdown')
    expect(cursor).toContain('blur')
    const follower = source('CollaborationsSection')
    expect(follower).not.toContain('setCursorPos')
    expect(follower).toContain('follower.style.transform')
    expect(follower).toContain('if (isCoarse || !activePanel) return')
  })

  it('keeps pointer positioning on an outer layer so hover scale cannot shift the cursor center', () => {
    const cursor = source('CustomCursor')
    const position = cursor.slice(cursor.indexOf('const setPosition'), cursor.indexOf('const setActive'))
    const active = cursor.slice(cursor.indexOf('const setActive'), cursor.indexOf('const onMove'))

    expect(position).toContain('position.style.transform')
    expect(position).not.toContain('halo.style.transform')
    expect(position).not.toContain('dot.style.transform')
    expect(active).toContain('halo.style.scale')
    expect(active).toContain('dot.style.scale')
    expect(active).not.toContain('position.style.transform')
  })

  it('keeps the particle field present without redrawing a full-screen canvas every frame', () => {
    const markup = renderToStaticMarkup(createElement(AmbientParticles))

    expect(markup).not.toContain('<canvas')
    expect(markup.match(/data-particle="star"/g)).toHaveLength(104)
    expect(markup).toContain('motion-reduce:animate-none')
  })
})

describe('homepage animation budget', () => {
  afterEach(() => vi.unstubAllGlobals())

  const frameClock = () => {
    let id = 0
    const pending = new Map<number, FrameRequestCallback>()
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pending.set(++id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => pending.delete(handle))
    return {
      pending,
      tick(time: number) {
        const callbacks = [...pending.values()]
        pending.clear()
        callbacks.forEach((callback) => callback(time))
      }
    }
  }

  it('renders on every browser animation frame without imposing an FPS cap', () => {
    const clock = frameClock()
    const rendered: number[] = []
    const loop = createFrameLoop((time) => {
      rendered.push(time)
    })
    loop.start()
    for (let frame = 0; frame < 240; frame++) clock.tick((frame * 1000) / 240)
    expect(rendered).toHaveLength(240)
    loop.stop()
  })

  it('does not disable GSAP lag smoothing and fast-forward Lenis after a main-thread stall', () => {
    const provider = readFileSync(new URL('../components/lenis-provider.tsx', import.meta.url), 'utf8')

    expect(provider).not.toContain('lagSmoothing(0)')
    expect(provider).toContain('gsap.ticker.add(raf)')
  })

  it('keeps homepage Lenis scrolling out of documentation routes', () => {
    expect(rootLayout).not.toContain('LenisProvider')
    expect(homeLayout).toContain('<LenisProvider>')
  })

  it('keeps the 3D camera journey continuous when lazy content changes the refreshed page end', () => {
    const previous = getHomeWorldScrollState(2400, 0, 900, 10000)
    const range = getHomeWorldScrollState as typeof getHomeWorldScrollState &
      ((
        scroll: number,
        start: number,
        heroSpan: number,
        end: number,
        anchor: { scroll: number; journey: number }
      ) => {
        transition: number
        journey: number
      })

    expect(range(2400, 0, 900, 15000, { scroll: 2400, journey: previous.journey }).journey).toBeCloseTo(previous.journey, 8)
    expect(range(2600, 0, 900, 15000, { scroll: 2400, journey: previous.journey }).journey).toBeGreaterThan(previous.journey)
    expect(range(15000, 0, 900, 15000, { scroll: 2400, journey: previous.journey }).journey).toBe(1)
  })

  it('maps cached viewport coordinates to normalized device coordinates', () => {
    const pointer = { x: 0, y: 0 }

    updatePointerNdc(pointer, 450, 225, 900, 450)
    expect(pointer).toEqual({ x: 0, y: 0 })

    updatePointerNdc(pointer, 0, 0, 900, 450)
    expect(pointer).toEqual({ x: -1, y: 1 })

    updatePointerNdc(pointer, 900, 450, 900, 450)
    expect(pointer).toEqual({ x: 1, y: -1 })
  })

  it('bakes terrain in yielding chunks with the same vertex detail as the synchronous reference', async () => {
    const vertexCount = 2049
    const positions = new Float32Array(vertexCount * 3)
    for (let vertex = 0; vertex < vertexCount; vertex++) {
      positions[vertex * 3] = (vertex % 129) * 0.25 - 16
      positions[vertex * 3 + 2] = Math.floor(vertex / 129) * 0.25 - 2
    }
    const originalPositions = positions.slice()
    const referencePositions = originalPositions.slice()
    const referenceRoughness = bakeTerrain(referencePositions)
    let yields = 0

    const terrain = await bakeTerrainAsync(positions, new AbortController().signal, async () => {
      yields++
    })

    expect(yields).toBe(2)
    expect(positions).toEqual(originalPositions)
    expect(terrain?.positions).toEqual(referencePositions)
    expect(terrain?.roughness).toEqual(referenceRoughness)
  })

  it('abandons a cancelled terrain bake without mutating its input', async () => {
    const positions = new Float32Array(2049 * 3)
    const original = positions.slice()
    const controller = new AbortController()

    const terrain = await bakeTerrainAsync(positions, controller.signal, async () => {
      controller.abort()
    })

    expect(terrain).toBeNull()
    expect(positions).toEqual(original)
  })

  it('has no scheduled work while paused and wakes with just one frame loop', () => {
    const clock = frameClock()
    const rendered: number[] = []
    const loop = createFrameLoop((time) => {
      rendered.push(time)
    })
    loop.start()
    loop.start()
    clock.tick(0)
    expect(rendered).toEqual([0])
    loop.stop()
    expect(clock.pending.size).toBe(0)
    clock.tick(1000)
    expect(rendered).toEqual([0])
    loop.start()
    clock.tick(2000)
    expect(rendered).toEqual([0, 2000])
    loop.stop()
  })

  it('stops scheduling after a render reports that its scene is no longer visible', () => {
    const clock = frameClock()
    let rendered = 0
    const loop = createFrameLoop(() => {
      rendered++
      return false
    })
    loop.start()
    clock.tick(0)
    clock.tick(1000)
    expect(rendered).toBe(1)
    expect(clock.pending.size).toBe(0)
  })

  it('wakes terrain-ready scenes after scrolling back from the hidden hero', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain(
      'if (document.hidden || framePreparationPending || !shouldRenderHomeScene(loadProgress, firstFrameFired)) return false'
    )
    expect(world).toContain("document.addEventListener('visibilitychange', onVisibilityChange)")
    expect(world).toContain(
      'terrainReady && !document.hidden && !framePreparationPending && shouldRenderHomeScene(loadProgress, firstFrameFired)'
    )
    expect(world).not.toContain('terrainReady && !document.hidden && transitionProgressRef.current < 1')
  })

  it('wakes the idle 3D scene on Lenis updates instead of scheduling a permanent render loop', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('const unsubscribeScrollSource = scrollSource?.subscribe(() => wakeRenderer?.())')
    expect(world).toContain('shouldContinueHomeWorldFrame({')
    expect(world).not.toContain('!reducedMotion ||')
  })

  it('keeps particle positions on the GPU instead of uploading a rewritten buffer every frame', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('uAttractor')
    expect(world).not.toContain('posAttr.needsUpdate')
    expect(world).not.toContain('float hash12(vec2 p)')
    expect(world).not.toContain('uParticleLights[8]')
  })

  it('submits finite draw ranges for both GPU-only particle geometries', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('particleGeometry.setDrawRange(0, particleCount * trailPointCount)')
    expect(world).toContain('particleLightGeometry.setDrawRange(0, particleCount)')
    expect(world).toContain('particleLightPoints.frustumCulled = false')
  })

  it('seeds simulation from a separate texture so a render target is never read while it is being written', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('simulationUniforms.uPositions1.value = particleSeedTexture')
    expect(world).toContain('simulationUniforms.uPositions2.value = particleSeedTexture')
    expect(world).toContain('particleSeedTexture.dispose()')
  })

  it('keeps cards as scroll-only KTR frames while the gallery uses its shared shader surface', () => {
    const card = source('TemplateShowcaseCard')

    expect(card).toContain('scrollWithPage')
    expect(card).toContain('data-home-gallery-frame')
    expect(card).toContain('data-home-gallery-critical')
    expect(card).not.toContain('onPointerMove')
    expect(card).not.toContain('button.style.transform')
    const gallery = readFileSync(new URL('../components/home/HomeGalleryCanvas.tsx', import.meta.url), 'utf8')
    expect(gallery).toContain('homeGalleryVertexShader')
    expect(gallery).toContain('createHomeGalleryCloth')
    expect(gallery).toContain("canvas!.dataset.homeGalleryState = 'fallback'")
  })

  it('does not force-loss the shared WebGL context during React StrictMode effect replay', () => {
    const gallery = readFileSync(new URL('../components/home/HomeGalleryCanvas.tsx', import.meta.url), 'utf8')

    expect(gallery).toContain('renderer?.dispose()')
    expect(gallery).not.toContain('renderer?.forceContextLoss()')
  })

  it('does not read layout from the WebGL pointermove hot path', () => {
    const world = source('HeroWorldCanvas')

    expect(world).not.toContain('getBoundingClientRect')
    expect(world).toContain('updatePointerNdc(pointerNdc, event.clientX, event.clientY, pointerViewport.width, pointerViewport.height)')
  })

  it('releases every scene geometry when the WebGL renderer unmounts', () => {
    const world = source('HeroWorldCanvas')

    expect(world).toContain('scene.traverse')
    expect(world).toContain('object.geometry.dispose()')
  })

  it('uses the supplied sky instead of a procedural moon and avoids redundant light normalization', () => {
    const world = `${source('HeroWorldCanvas')}\n${homeWorldShaders}`

    expect(world).toContain('uSkyMap')
    expect(world).toContain('logoDelta * inversesqrt(max(logoDistanceSquared, 0.0001))')
    expect(world).not.toContain('uMoonDir')
    expect(world).not.toContain('normalize(uSkyRotation * direction)')
    expect(world).toContain('float logoDistanceSquared = dot(logoDelta, logoDelta)')
  })

  it('bakes a deterministic non-flat valley and bounded roughness without moving vertices horizontally', () => {
    const vertices = () => new Float32Array([-12, 0, -8, 0, 0, -8, 12, 0, -8, 0, 0, 0])
    const positions = vertices()
    const roughness = bakeTerrain(positions)
    const second = vertices()
    expect(bakeTerrain(second)).toEqual(roughness)
    expect(second).toEqual(positions)
    expect(positions[1]).toBeGreaterThan(positions[4]! + 1)
    expect(positions[7]).toBeGreaterThan(positions[4]! + 1)
    expect([...positions].every(Number.isFinite)).toBe(true)
    expect(roughness).toHaveLength(4)
    for (let i = 0; i < 4; i++) {
      expect(positions[i * 3]).toBe(vertices()[i * 3])
      expect(positions[i * 3 + 2]).toBe(vertices()[i * 3 + 2])
      expect(roughness[i]).toBeGreaterThan(0.349)
      expect(roughness[i]).toBeLessThanOrEqual(0.95)
    }
  })

  it('forms a broad 40-unit bowl like the source terrain instead of a narrow canyon', () => {
    const center = getTerrainHeight(0, 0)
    const shoulder = getTerrainHeight(15, 0)
    const edge = getTerrainHeight(19, 0)

    expect(center).toBeLessThan(shoulder)
    expect(shoulder).toBeLessThan(edge)
    expect(edge - center).toBeGreaterThan(5)
  })

  it('starts WebGL rendering only after baking the detailed GPU surface', () => {
    const world = source('HeroWorldCanvas')

    expect(world.indexOf('renderer.render(terrainSurfaceScene, terrainSurfaceCamera)')).toBeLessThan(world.indexOf('terrainReady = true'))
    expect(world).toContain('if (disposed) return')
    expect(world).toContain('terrainSurfaceTarget.dispose()')
    expect(world).not.toContain('computeVertexNormals()')
  })
})
