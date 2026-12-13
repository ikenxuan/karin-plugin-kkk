'use client'

import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'

import { useScrollSource } from '@/components/lenis-provider'
import { HOME_GROUND } from '@/lib/home-ground'
import {
  getHomeLogoEntranceGlow,
  getHomeLogoEntranceIgnition,
  getHomeLogoFlightPose,
  getHomeLogoTransitionShake,
  shouldRenderHomeScene,
  waitForHomeDrawing,
  HOME_LOGO_ANTICIPATION_DURATION
} from '@/lib/home-loading'
import type { HomeLoadProgress } from '@/lib/home-loading'
import {
  createFrameLoop,
  createHomeLogoAirWall,
  createHomeLogoHandoffProjection,
  createHomeLogoRotation,
  createHomeLogoShakeTransform,
  createHomeParticleFlow,
  createHomeParticleLifeSeeds,
  dampHomeLogoHover,
  getHomeLogoGeometryRadius,
  getHomeWorldJourney,
  getHomeWorldLighting,
  setHomeLogoRearAttractor,
  shouldContinueHomeWorldFrame,
  snapHomeGroundTravel,
  updatePointerNdc
} from '@/lib/home-motion'
import { createHomePreparationQueue, getHomePositionRenderTargetType, waitForHomeGpu } from '@/lib/home-preparation'
import { createHomeSceneRenderTarget, HomeReferenceBloomPass } from '@/lib/home-reference-bloom'
import { getHomeReferenceIntroPose, HOME_REFERENCE_INTRO_DURATION } from '@/lib/home-reference-intro'
import { HOME_SKY } from '@/lib/home-sky'
import { createTerrainHeightSampler, getTerrainHeight, intersectTerrainRay } from '@/lib/home-terrain'
import { createHomeTerrainGrid } from '@/lib/home-terrain-grid'
import { uploadHomeBitmapTexture } from '@/lib/home-texture-upload'
import {
  homeAtmosphereShader,
  homeLogoFresnelShader,
  particleEntrySnapshotFragmentShader,
  particleLightFragmentShader,
  particleLightVertexShader,
  particleRenderFragmentShader,
  particleRenderVertexShader,
  particleSimulationFragmentShader,
  particleSimulationVertexShader,
  terrainFragmentShader,
  terrainHeightFragmentShader,
  terrainVertexShader
} from '@/lib/home-world-shaders'
import { createHomeWorldTextureLoader } from '@/lib/home-world-textures'

interface HeroWorldCanvasProps {
  /** 0..1：Hero 过渡到内容区时，镜头转为俯瞰，粒子穿过镜头后退场 */
  transitionProgressRef: RefObject<number>
  /** 0..1：驱动持续存在的 3D 镜头路径 */
  journeyProgressRef: RefObject<number>
  /** 通知外部 WebGL 状态（成功或降级） */
  onFallback?: () => void
  onReady?: () => void
  loadProgress?: HomeLoadProgress
}

const POSITION_TARGET_COUNT = 3
const PARTICLE_TEXTURE_SIDE = 32

export function HeroWorldCanvas({ transitionProgressRef, journeyProgressRef, onFallback, onReady, loadProgress }: HeroWorldCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const logoControlRef = useRef<HTMLButtonElement>(null)
  const scrollSource = useScrollSource()

  useEffect(() => {
    const container = containerRef.current
    const logoControl = logoControlRef.current
    if (!container || !logoControl) return
    loadProgress?.moduleReady()

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const isCoarse = window.matchMedia('(pointer: coarse)').matches
    let renderer: THREE.WebGLRenderer

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        powerPreference: isCoarse ? 'low-power' : 'high-performance'
      })
    } catch {
      onFallback?.()
      return
    }

    const gl = renderer.getContext() as WebGL2RenderingContext
    const positionRenderTargetType = gl && getHomePositionRenderTargetType(gl)
    if (!positionRenderTargetType) {
      renderer.dispose()
      onFallback?.()
      return
    }

    let disposed = false
    const dpr = Math.min(window.devicePixelRatio || 1, isCoarse ? 0.8 : 1.25)
    const viewportWidth = container.clientWidth || window.innerWidth
    const viewportHeight = container.clientHeight || window.innerHeight
    const pointerViewport = { width: viewportWidth, height: viewportHeight }

    renderer.setPixelRatio(dpr)
    renderer.setSize(viewportWidth, viewportHeight)
    renderer.setClearColor(0x0a0a0a, 1)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.visibility = 'hidden'
    renderer.domElement.setAttribute('aria-hidden', 'true')
    renderer.domElement.setAttribute('data-home-world-canvas', '')
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, viewportWidth / viewportHeight, 0.1, 160)
    const baseCamPos = new THREE.Vector3(0, -2.09, 10.72)
    camera.position.copy(baseCamPos)

    // Provided rocks_ground_06 material; keep the existing scene's baked light and blue noise.
    const resourceAbort = new AbortController()
    const resourceSignal = AbortSignal.any([resourceAbort.signal, AbortSignal.timeout(180000)])
    const preparation = createHomePreparationQueue(resourceSignal)
    // Queue only GPU work behind the drawings. Network/decode workers continue immediately.
    void preparation.enqueue(() => waitForHomeDrawing(loadProgress, resourceSignal)).catch(() => {})
    const textureLoader = createHomeWorldTextureLoader(renderer, resourceSignal, loadProgress)
    const loadSceneTexture = async (path: string, colorSpace: THREE.ColorSpace, repeat = true) => {
      const texture = await textureLoader.load(path, colorSpace, repeat)
      if (path === HOME_SKY.asset || path === HOME_SKY.hazeAsset) texture.wrapT = THREE.ClampToEdgeWrapping
      // Decoding alone is not GPU readiness. Upload each native texture in its own
      // cooperative task instead of uploading all 8K maps in composer.render().
      if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) {
        await uploadHomeBitmapTexture(renderer, texture, preparation, resourceSignal)
      } else await preparation.enqueue(() => renderer.initTexture(texture))
      return texture
    }

    const groundColorPromise = loadSceneTexture(HOME_GROUND.color, THREE.SRGBColorSpace)
    const groundHeightPromise = loadSceneTexture(HOME_GROUND.height, THREE.NoColorSpace)
    const groundRoughnessPromise = loadSceneTexture(HOME_GROUND.roughness, THREE.NoColorSpace)
    const groundNormalPromise = loadSceneTexture(HOME_GROUND.normal, THREE.NoColorSpace)
    const groundLightPromise = loadSceneTexture('/home-world/ground-rocky-light.webp', THREE.NoColorSpace, false)
    const blueNoisePromise = loadSceneTexture('/home-world/blue-noise.webp', THREE.NoColorSpace)
    const skyPromise = loadSceneTexture(HOME_SKY.asset, THREE.NoColorSpace)
    const skyHazePromise = loadSceneTexture(HOME_SKY.hazeAsset, THREE.NoColorSpace)
    const sceneTexturesPromise = Promise.all([
      groundColorPromise,
      groundHeightPromise,
      groundRoughnessPromise,
      groundNormalPromise,
      groundLightPromise,
      blueNoisePromise,
      skyPromise,
      skyHazePromise
    ])

    const particleLightResolution = isCoarse ? 512 : 1024
    const particleLightTarget = new THREE.WebGLRenderTarget(particleLightResolution, particleLightResolution, {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter
    })
    particleLightTarget.texture.name = 'kkk-particle-ground-light'
    particleLightTarget.texture.colorSpace = THREE.NoColorSpace

    const positionTargetOptions: THREE.RenderTargetOptions = {
      format: THREE.RGBAFormat,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter
    }
    const particlePositionTargets = Array.from({ length: POSITION_TARGET_COUNT }, (_, index) => {
      const target = new THREE.WebGLRenderTarget(PARTICLE_TEXTURE_SIDE, PARTICLE_TEXTURE_SIDE, {
        ...positionTargetOptions,
        type: positionRenderTargetType === 'float' ? THREE.FloatType : THREE.HalfFloatType
      })
      target.texture.name = `kkk-particle-state-${index}`
      target.texture.colorSpace = THREE.NoColorSpace
      return target
    })
    const particleEntryOrigins = Array.from({ length: 2 }, (_, index) => {
      const target = new THREE.WebGLRenderTarget(PARTICLE_TEXTURE_SIDE, PARTICLE_TEXTURE_SIDE, {
        ...positionTargetOptions,
        type: positionRenderTargetType === 'float' ? THREE.FloatType : THREE.HalfFloatType
      })
      target.texture.name = `kkk-particle-entry-origin-${index}`
      target.texture.colorSpace = THREE.NoColorSpace
      return target
    })

    // Bake the same displaced surface once; drawing, collisions and particle light all sample it.
    const terrainSurfaceTarget = new THREE.WebGLRenderTarget(1024, 1024, {
      ...positionTargetOptions,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter
    })
    terrainSurfaceTarget.texture.name = 'kkk-terrain-normal-height'
    terrainSurfaceTarget.texture.wrapS = terrainSurfaceTarget.texture.wrapT = THREE.RepeatWrapping
    const terrainSurfaceMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uGroundHeightMap: { value: null as THREE.Texture | null } },
      vertexShader: particleSimulationVertexShader,
      fragmentShader: terrainHeightFragmentShader
    })
    const terrainSurfaceScene = new THREE.Scene()
    const terrainSurfaceGeometry = new THREE.PlaneGeometry(2, 2)
    terrainSurfaceScene.add(new THREE.Mesh(terrainSurfaceGeometry, terrainSurfaceMaterial))
    const terrainSurfaceCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

    const terrainSegments = isCoarse ? 256 : 512
    const terrainGeo = new THREE.BufferGeometry()
    const terrainGeometryPromise = createHomeTerrainGrid(terrainSegments, resourceSignal).then((grid) => {
      resourceSignal.throwIfAborted()
      terrainGeo.setAttribute('position', new THREE.BufferAttribute(grid.positions, 3))
      terrainGeo.setAttribute('uv', new THREE.BufferAttribute(grid.uvs, 2))
      terrainGeo.setIndex(new THREE.BufferAttribute(grid.indices, 1))
    })

    let terrainReady = false
    let sampleTerrainHeight = getTerrainHeight
    let groundScrollDistance = 0
    let logoRestHeight = 0.2
    let heroCameraLift = 0
    const repeatTerrain = (value: number) => THREE.MathUtils.euclideanModulo(value + 20, 40) - 20
    const sampleScrolledTerrain = (x: number, z: number) => sampleTerrainHeight(repeatTerrain(x), repeatTerrain(z + groundScrollDistance))
    let wakeSceneFrame: (() => void) | undefined
    let wakeRenderer: (() => void) | undefined

    const atmosphereUniforms = {
      uSkyColor: { value: new THREE.Color().setRGB(...HOME_SKY.irradiance) },
      uSkyMap: { value: null as THREE.Texture | null },
      uSkyHazeMap: { value: null as THREE.Texture | null },
      uSkyStorageTransform: {
        value: new THREE.Vector2(HOME_SKY.skyHeight / HOME_SKY.textureHeight, 1 - HOME_SKY.skyHeight / HOME_SKY.textureHeight)
      },
      uSkyRotation: {
        value: new THREE.Matrix3().setFromMatrix4(
          new THREE.Matrix4().makeRotationY(HOME_SKY.yaw).multiply(new THREE.Matrix4().makeRotationX(HOME_SKY.pitch))
        )
      },
      uSkyLogRange: { value: new THREE.Vector2(HOME_SKY.logMin, HOME_SKY.logRange) },
      uSkyUvTransform: {
        value: new THREE.Vector2(HOME_SKY.sourceHeight / HOME_SKY.skyHeight, 1 - HOME_SKY.sourceHeight / HOME_SKY.skyHeight)
      },
      uSkyExposure: { value: HOME_SKY.exposure },
      uFogDensity: { value: 0.03 },
      uEnvironmentStrength: { value: 1 },
      uHeroLight: { value: 1 }
    }
    const terrainUniforms = {
      ...atmosphereUniforms,
      uLogoPos: { value: new THREE.Vector3(0, 0, 0) },
      uLightColor: { value: new THREE.Color('#ffbd9e') },
      uLogoIntensity: { value: 0.6 },
      uCursorLamp: { value: new THREE.Vector3(0, 0, 0) },
      uCursorLampOn: { value: 0 },
      uCursorLampColor: { value: new THREE.Color('#ffe3d6') },
      uCursorLampIntensity: { value: 2.8 },
      uCursorLampRadius: { value: 5.5 },
      uParticleLightMap: { value: particleLightTarget.texture },
      uLightMap: { value: null as THREE.Texture | null },
      uBlueNoise: { value: null as THREE.Texture | null },
      uGroundColorMap: { value: null as THREE.Texture | null },
      uTerrainSurfaceMap: { value: terrainSurfaceTarget.texture },
      uGroundRoughnessMap: { value: null as THREE.Texture | null },
      uGroundNormalMap: { value: null as THREE.Texture | null },
      uFade: { value: 1 },
      uHoverBoost: { value: 0 },
      uGroundReadability: { value: 0 },
      uGroundScroll: { value: 0 },
      uTerrainYOffset: { value: 0 }
    }
    const terrainMat = new THREE.ShaderMaterial({
      uniforms: terrainUniforms,
      vertexShader: terrainVertexShader,
      fragmentShader: terrainFragmentShader
    })
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat)
    terrainMesh.frustumCulled = false
    terrainMesh.position.y = 0
    scene.add(terrainMesh)

    // A sky dome follows the camera so the scroll journey stays inside the environment.
    const skyUniforms = {
      ...atmosphereUniforms,
      uFade: { value: 1 }
    }
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFade;
        varying vec3 vDirection;
        ${homeAtmosphereShader}
        void main() {
          vec3 direction = normalize(vDirection);
          gl_FragColor = vec4(homeSkyRadiance(direction) * uFade, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    })
    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(80, 48, 32), skyMat)
    skyMesh.frustumCulled = false
    scene.add(skyMesh)

    // =========================================================================
    // Floating 3D KKK logo. HDR bloom follows its actual screen-space silhouette.
    // =========================================================================
    const logoGroup = new THREE.Group()
    logoGroup.position.set(0, 0, 0)
    scene.add(logoGroup)

    const scaleSvg = 1 / 89.115
    const cx = 89.115
    const cy = 89.115
    const point = (x: number, y: number) => new THREE.Vector2((x - cx) * scaleSvg, -(y - cy) * scaleSvg)

    const upperMark = new THREE.Shape()
    upperMark.moveTo(...point(55.7, 0).toArray())
    upperMark.lineTo(...point(170.8, 0).toArray())
    upperMark.quadraticCurveTo(...point(178.2, 0).toArray(), ...point(175.0, 12.6).toArray())
    upperMark.lineTo(...point(122.3, 65.9).toArray())
    upperMark.quadraticCurveTo(...point(113.3, 72.0).toArray(), ...point(104.3, 65.9).toArray())
    upperMark.lineTo(...point(50.5, 12.6).toArray())
    upperMark.quadraticCurveTo(...point(47.2, 0).toArray(), ...point(55.7, 0).toArray())

    const lowerMark = new THREE.Shape()
    lowerMark.moveTo(...point(0, 165.5).toArray())
    lowerMark.lineTo(...point(0, 114.0).toArray())
    lowerMark.quadraticCurveTo(...point(0, 105.0).toArray(), ...point(12.6, 108.8).toArray())
    lowerMark.lineTo(...point(69.6, 165.8).toArray())
    lowerMark.quadraticCurveTo(...point(73.8, 178.2).toArray(), ...point(64.4, 178.2).toArray())
    lowerMark.lineTo(...point(13.0, 178.2).toArray())
    lowerMark.quadraticCurveTo(...point(0, 178.2).toArray(), ...point(0, 165.5).toArray())

    const diagonalMark = new THREE.Shape()
    diagonalMark.moveTo(...point(12.7, 2.2).toArray())
    diagonalMark.lineTo(...point(174.8, 164.3).toArray())
    diagonalMark.quadraticCurveTo(...point(179.4, 178.2).toArray(), ...point(170.8, 178.2).toArray())
    diagonalMark.lineTo(...point(121.6, 178.2).toArray())
    diagonalMark.quadraticCurveTo(...point(106.0, 178.2).toArray(), ...point(96.5, 165.3).toArray())
    diagonalMark.lineTo(...point(13.0, 81.6).toArray())
    diagonalMark.quadraticCurveTo(...point(0, 70.0).toArray(), ...point(0, 56.6).toArray())
    diagonalMark.lineTo(...point(0, 7.4).toArray())
    diagonalMark.quadraticCurveTo(...point(0, -1.5).toArray(), ...point(12.7, 2.2).toArray())

    const extrudeOptions: THREE.ExtrudeGeometryOptions = {
      depth: 0.34,
      bevelEnabled: true,
      bevelSegments: 4,
      steps: 1,
      bevelSize: 0.06,
      bevelThickness: 0.06
    }
    const logoUniforms = {
      uColor: { value: new THREE.Color('#ffe3d6') },
      uEmission: { value: new THREE.Color('#ffb995') },
      uHover: { value: 0 },
      uEntranceGlow: { value: 0 },
      uIgnition: { value: 1 },
      uFade: { value: 1 },
      uHandoffOpacity: { value: loadProgress ? 0 : 1 }
    }
    const logoMat = new THREE.ShaderMaterial({
      transparent: Boolean(loadProgress),
      depthWrite: true,
      toneMapped: false,
      uniforms: logoUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uEmission;
        uniform float uHover;
        uniform float uEntranceGlow;
        uniform float uIgnition;
        uniform float uFade;
        uniform float uHandoffOpacity;
        varying vec3 vNormal;
        varying vec3 vWorld;
        ${homeLogoFresnelShader}
        void main() {
          vec3 normal = normalize(vNormal);
          vec3 viewDir = normalize(cameraPosition - vWorld);
          float fresnel = homeLogoFresnel(dot(normal, viewDir));
          float faceShade = 0.9 + 0.1 * max(normal.y, 0.0);
          vec3 color = uColor * faceShade * 0.85 + uEmission * (0.1 + fresnel * 1.8 + uHover * 0.3 + uEntranceGlow * 0.3);
          // Inverse of the output ACES curve at the loader's off-white; no bloom on the first shared frame.
          color = mix(vec3(1.34, 1.34, 1.27), color, uIgnition);
          gl_FragColor = vec4(color * uFade, uHandoffOpacity);
        }
      `
    })

    for (const shape of [upperMark, lowerMark, diagonalMark]) {
      const geometry = new THREE.ExtrudeGeometry(shape, extrudeOptions)
      geometry.translate(0, 0, -0.17)
      logoGroup.add(new THREE.Mesh(geometry, logoMat))
    }
    // Centre the complete bevelled geometry once. All drag rotations share this physical pivot.
    const logoBounds = new THREE.Box3().setFromObject(logoGroup)
    const logoCentre = logoBounds.getCenter(new THREE.Vector3())
    for (const mesh of logoGroup.children) mesh.position.sub(logoCentre)
    logoBounds.translate(logoCentre.negate())
    const logoDimensions = logoBounds.getSize(new THREE.Vector3())
    const logoRadius = getHomeLogoGeometryRadius(logoGroup)
    const logoAirWall = createHomeLogoAirWall(logoRadius)
    logoGroup.scale.setScalar(1.65)
    const sceneTarget = createHomeSceneRenderTarget(
      viewportWidth,
      viewportHeight,
      dpr,
      gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array,
      isCoarse
    )
    const composer = new EffectComposer(renderer, sceneTarget)
    // A supplied target has physical dimensions; composer sizing still uses CSS pixels.
    composer.setSize(viewportWidth, viewportHeight)
    const renderPass = new RenderPass(scene, camera)
    const bloomPass = new HomeReferenceBloomPass(viewportWidth, viewportHeight)
    composer.addPass(renderPass)
    composer.addPass(bloomPass)
    // Only devices without usable HDR MSAA need a screen-space fallback.
    const antialiasPass = sceneTarget.samples < 2 ? new ShaderPass(FXAAShader) : null
    if (antialiasPass) {
      antialiasPass.uniforms.resolution.value.set(1 / (viewportWidth * dpr), 1 / (viewportHeight * dpr))
      composer.addPass(antialiasPass)
    }

    // =========================================================================
    // GPU curl-flow particles, short exposure trails and surface-aware ground light
    // =========================================================================
    const pointGeometry = new THREE.PlaneGeometry(2, 2)
    const particleSeedTexture = new THREE.DataTexture(
      createHomeParticleLifeSeeds(PARTICLE_TEXTURE_SIDE),
      PARTICLE_TEXTURE_SIDE,
      PARTICLE_TEXTURE_SIDE,
      THREE.RGBAFormat,
      THREE.FloatType
    )
    particleSeedTexture.needsUpdate = true
    const logoCollisionUniforms = {
      uLogoPosition: { value: logoGroup.position },
      uLogoRadius: { value: logoAirWall.update(logoGroup.scale.x, false, 0) }
    }
    const simulationUniforms = {
      ...logoCollisionUniforms,
      uPositions1: { value: particleSeedTexture as THREE.Texture },
      uPositions2: { value: particleSeedTexture as THREE.Texture },
      uTerrainSurfaceMap: { value: terrainSurfaceTarget.texture },
      uLifeSeeds: { value: particleSeedTexture },
      uAttractor: { value: new THREE.Vector3(0, -0.7, 0.8) },
      uRushCamera: { value: camera.position },
      uEmitterPosition: { value: new THREE.Vector3(0, -0.7, 0.8) },
      uAttractorOn: { value: 0 },
      uDeltaTime: { value: 0 },
      uPreviousDeltaTime: { value: 1 / 60 },
      uFrame: { value: 0 },
      uTerrainOffsetZ: { value: 5.72 },
      uTerrainOffsetDeltaZ: { value: 0 },
      uGroundScroll: { value: 0 },
      uCurlFrequency: { value: 0.2 },
      uCurlAmplitude: { value: 0.5 },
      uInertia: { value: 0.95 },
      uAging: { value: 0.3 },
      uRush: { value: 0 },
      uAllowRespawn: { value: 1 },
      uEntering: { value: 0 },
      uEntryProgress: { value: 1 },
      uEntryPreviousProgress: { value: 1 },
      uEntryHistoryProgress: { value: 1 },
      uEntryOrigin: { value: particleEntryOrigins[0]!.texture },
      uEntryOriginPrevious: { value: particleEntryOrigins[1]!.texture },
      uEntryOriginDt: { value: 1 / 60 },
      uEntryFromCurrent: { value: 0 },
      uPreserveEntryVelocity: { value: 0 },
      uEntrySeed: { value: 0 },
      uEntryCameraMatrix: { value: new THREE.Matrix4() },
      uReset: { value: 1 },
      uPointSpread: { value: 10 }
    }
    const simulationMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: simulationUniforms,
      vertexShader: particleSimulationVertexShader,
      fragmentShader: particleSimulationFragmentShader
    })
    const simulationScene = new THREE.Scene()
    simulationScene.add(new THREE.Mesh(pointGeometry, simulationMaterial))
    const simulationCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const entrySnapshotMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { uSource: { value: particleSeedTexture as THREE.Texture }, uOffsetZ: { value: 0 } },
      vertexShader: particleSimulationVertexShader,
      fragmentShader: particleEntrySnapshotFragmentShader
    })
    const entrySnapshotScene = new THREE.Scene()
    entrySnapshotScene.add(new THREE.Mesh(pointGeometry, entrySnapshotMaterial))

    const particleSide = isCoarse ? 24 : PARTICLE_TEXTURE_SIDE
    const particleCount = particleSide * particleSide
    const trailPointCount = isCoarse ? 1 : 9
    const particleUv = new Float32Array(particleCount * trailPointCount * 2)
    const particleTrail = new Float32Array(particleCount * trailPointCount)

    for (let particle = 0; particle < particleCount; particle++) {
      const x = particle % particleSide
      const y = Math.floor(particle / particleSide)
      const uvX = (x + 0.5) / particleSide
      const uvY = (y + 0.5) / particleSide

      for (let trail = 0; trail < trailPointCount; trail++) {
        const index = particle * trailPointCount + trail
        particleUv[index * 2] = uvX
        particleUv[index * 2 + 1] = uvY
        const trailProgress = trail / Math.max(1, trailPointCount - 1)
        particleTrail[index] = trailProgress
      }
    }

    const particleGeometry = new THREE.BufferGeometry()
    particleGeometry.setAttribute('aParticleUv', new THREE.BufferAttribute(particleUv, 2))
    particleGeometry.setAttribute('aTrail', new THREE.BufferAttribute(particleTrail, 1))
    // Positions live in GPU textures, so Three.js cannot infer a vertex count from a position attribute.
    particleGeometry.setDrawRange(0, particleCount * trailPointCount)

    const particleViewHistory = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()]
    let particleViewReady = false
    const particleUniforms: Record<string, { value: THREE.Texture | number | THREE.Color | THREE.Vector3 | THREE.Matrix4 }> = {
      ...logoCollisionUniforms,
      uHistory0: { value: particlePositionTargets[0]!.texture },
      uHistory1: { value: particlePositionTargets[2]!.texture },
      uHistory2: { value: particlePositionTargets[1]!.texture },
      uViewProjection0: { value: particleViewHistory[0]! },
      uViewProjection1: { value: particleViewHistory[1]! },
      uViewProjection2: { value: particleViewHistory[2]! },
      uScreenHeight: { value: viewportHeight * dpr },
      uTrailSpan: { value: 0.5 },
      uPointSize: { value: 0.08 },
      uHardness: { value: 0.8 },
      uFade: { value: 1 },
      uEntryNearFade: { value: 0 },
      uEntryOrigin: simulationUniforms.uEntryOrigin,
      uEntryFromCurrent: simulationUniforms.uEntryFromCurrent,
      uBrightness: { value: isCoarse ? 0.15 * 9 : 0.15 },
      // The reference squares gamma-space colour channels before lighting.
      uColor0: { value: new THREE.Color().setRGB(1, 0.7 ** 2, 0.4 ** 2) },
      uColor1: { value: new THREE.Color().setRGB((158 / 255) ** 2, (93 / 255) ** 2, (223 / 255) ** 2) }
    }
    const particleMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: particleUniforms,
      vertexShader: particleRenderVertexShader,
      fragmentShader: particleRenderFragmentShader
    })
    const particleSystem = new THREE.Points(particleGeometry, particleMaterial)
    particleSystem.frustumCulled = false
    scene.add(particleSystem)

    const particleLightGeometry = new THREE.BufferGeometry()
    const lightUv = new Float32Array(particleCount * 2)
    for (let particle = 0; particle < particleCount; particle++) {
      lightUv[particle * 2] = ((particle % particleSide) + 0.5) / particleSide
      lightUv[particle * 2 + 1] = (Math.floor(particle / particleSide) + 0.5) / particleSide
    }
    particleLightGeometry.setAttribute('aParticleUv', new THREE.BufferAttribute(lightUv, 2))
    particleLightGeometry.setDrawRange(0, particleCount)

    const particleLightUniforms = {
      uPositions: { value: particlePositionTargets[0]!.texture },
      uTerrainSurfaceMap: { value: terrainSurfaceTarget.texture },
      uGroundNormalMap: { value: null as THREE.Texture | null },
      uTerrainOffsetZ: { value: 0 },
      uGroundScroll: { value: 0 },
      uPointSize: { value: 0.04 },
      uResolution: { value: particleLightResolution },
      uBrightness: { value: 2 },
      uColor0: { value: particleUniforms.uColor0!.value as THREE.Color },
      uColor1: { value: particleUniforms.uColor1!.value as THREE.Color }
    }
    const particleLightMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: particleLightUniforms,
      vertexShader: particleLightVertexShader,
      fragmentShader: particleLightFragmentShader
    })
    const particleLightScene = new THREE.Scene()
    const particleLightPoints = new THREE.Points(particleLightGeometry, particleLightMaterial)
    particleLightPoints.frustumCulled = false
    particleLightScene.add(particleLightPoints)
    const particleLightCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

    // =========================================================================
    // Interaction: camera parallax, cursor lamp and local particle attraction
    // =========================================================================
    const pointerNdc = new THREE.Vector2(0, 0)
    const smoothPointer = new THREE.Vector2(0, 0)
    const raycaster = new THREE.Raycaster()
    const logoHits: THREE.Intersection[] = []
    const logoRotation = createHomeLogoRotation()
    const applyLogoShake = createHomeLogoShakeTransform()
    const projectLogoHandoff = createHomeLogoHandoffProjection()
    const handoffLogo = document.querySelector<HTMLElement>('[data-home-loading-logo-handoff]')
    const particleFlow = createHomeParticleFlow()
    const logoIdleRotation = new THREE.Quaternion()
    const logoIdleEuler = new THREE.Euler()
    const logoEntranceIdle = new THREE.Quaternion()
    const logoEntranceCenter = new THREE.Vector3()
    const logoFinalPosition = new THREE.Vector3()
    const projectedLogo = new THREE.Vector3()
    const projectedCorner = new THREE.Vector3()
    const keyboardAxis = new THREE.Vector3()
    const logoScreen = { x: 0, y: 0, radius: 1 }
    let logoAvailable = false
    let logoFocused = false
    let logoPointerHover = false
    let pointerInside = false
    let pointerTarget: EventTarget | null = null
    let dragPointer = -1
    let dragX = 0
    let dragY = 0
    let dragMoved = false
    let entranceRotationTaken = false
    const attractorWorld = new THREE.Vector3(0, -0.7, 0.8)
    const lampTarget = new THREE.Vector3(0, -0.5, 0)
    const hitPoint = new THREE.Vector3()
    let lampTargetOn = 0
    let lampOn = 0
    let lampSeen = false
    let lampWasOnLogo = false
    let lampMotion = 0
    let lastMouseX = Number.NaN
    let lastMouseY = Number.NaN
    let hoverVal = 0
    // The 2D cover owns the entrance; prepare the resting shot behind it instead of stacking two intros.
    let introVal = reducedMotion || loadProgress ? 1 : 0
    let firstFrameFired = false
    let preparedFrames = 0
    let framePreparationPending = false
    let previousTime = performance.now()
    let previousSimulationDt = 1 / 60
    let previousSimulationTerrainDeltaZ = 0
    let particleFrame = 1
    let particleTargetIndex = 0
    let particleTerrainCenterZ = 5.72
    let particleLightCleared = false

    const publishLogoPointer = (hovered: boolean, dragging: boolean) => {
      window.dispatchEvent(new CustomEvent('home-logo-pointer', { detail: { hovered, dragging } }))
    }
    const setLogoPointerHover = (hovered: boolean) => {
      if (logoPointerHover === hovered) return
      logoPointerHover = hovered
      publishLogoPointer(hovered, logoRotation.dragging)
    }
    const picksLogo = (target: EventTarget | null) => {
      if (!terrainReady || !logoAvailable) return
      if (target instanceof Element && target !== logoControl && target.closest('a, button, input, [role="dialog"], dialog[open]')) return
      raycaster.setFromCamera(pointerNdc, camera)
      logoHits.length = 0
      raycaster.intersectObjects(logoGroup.children, false, logoHits)
      return logoHits[0]
    }
    const applyDrag = (event: PointerEvent) => {
      if (event.pointerId !== dragPointer) return
      const radius = Math.max(44, logoScreen.radius)
      logoRotation.drag(
        (event.clientX - logoScreen.x) / radius,
        (logoScreen.y - event.clientY) / radius,
        camera.quaternion,
        event.timeStamp / 1000
      )
      if (Math.hypot(event.clientX - dragX, event.clientY - dragY) > 4) dragMoved = true
      logoGroup.quaternion.copy(logoRotation.orientation)
    }
    const releaseLogo = (time: number) => {
      if (dragPointer < 0) return
      const pointerId = dragPointer
      dragPointer = -1
      logoRotation.release(time)
      if (logoControl.hasPointerCapture(pointerId)) logoControl.releasePointerCapture(pointerId)
      publishLogoPointer(logoPointerHover, false)
      wakeSceneFrame?.()
    }
    const onPointerMove = (event: PointerEvent) => {
      if (dragPointer >= 0 && event.pointerId !== dragPointer) return
      if (event.pointerType !== 'mouse' && event.pointerId !== dragPointer) return
      updatePointerNdc(pointerNdc, event.clientX, event.clientY, pointerViewport.width, pointerViewport.height)
      pointerTarget = event.target
      pointerInside = event.pointerType === 'mouse'
      if (event.pointerType === 'mouse') lampTargetOn = 1
      applyDrag(event)
      wakeSceneFrame?.()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || dragPointer >= 0) return
      updatePointerNdc(pointerNdc, event.clientX, event.clientY, pointerViewport.width, pointerViewport.height)
      if (!picksLogo(event.target)) return
      event.preventDefault()
      dragPointer = event.pointerId
      dragX = event.clientX
      dragY = event.clientY
      dragMoved = false
      logoFocused = false
      const radius = Math.max(44, logoScreen.radius)
      const catchingEntrance = (loadProgress?.getLogoEntranceProgress() ?? 1) < 1
      if (catchingEntrance) entranceRotationTaken = true
      logoRotation.begin(
        (event.clientX - logoScreen.x) / radius,
        (logoScreen.y - event.clientY) / radius,
        event.timeStamp / 1000,
        catchingEntrance ? logoGroup.quaternion : undefined
      )
      logoControl.focus({ preventScroll: true })
      logoControl.setPointerCapture(event.pointerId)
      setLogoPointerHover(true)
      publishLogoPointer(true, true)
      wakeSceneFrame?.()
    }
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId !== dragPointer) return
      applyDrag(event)
      releaseLogo(event.timeStamp / 1000)
      // Pointer focus should not keep the source lit after the cursor leaves.
      logoControl.blur()
    }
    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerId !== dragPointer) return
      releaseLogo(event.timeStamp / 1000)
      pointerInside = false
      setLogoPointerHover(false)
      logoControl.blur()
    }
    const onLogoClick = (event: MouseEvent) => {
      if (dragMoved) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const onLogoFocus = () => {
      logoFocused = logoControl.matches(':focus-visible')
      wakeSceneFrame?.()
    }
    const onLogoBlur = () => {
      logoFocused = false
      wakeSceneFrame?.()
    }
    const onLogoKey = (event: KeyboardEvent) => {
      let angle = 0.24
      switch (event.key) {
        case 'ArrowLeft':
          keyboardAxis.set(0, 1, 0)
          angle *= -1
          break
        case 'ArrowRight':
          keyboardAxis.set(0, 1, 0)
          break
        case 'ArrowUp':
          keyboardAxis.set(1, 0, 0)
          angle *= -1
          break
        case 'ArrowDown':
          keyboardAxis.set(1, 0, 0)
          break
        case 'Escape':
        case 'Home':
        case 'Enter':
        case ' ':
          angle = 0
          break
        default:
          return
      }
      event.preventDefault()
      if (dragPointer >= 0) releaseLogo(event.timeStamp / 1000)
      keyboardAxis.applyQuaternion(camera.quaternion)
      logoRotation.rotate(keyboardAxis, angle, event.timeStamp / 1000)
      wakeSceneFrame?.()
    }
    const onPointerLeave = () => {
      lampTargetOn = 0
      pointerInside = false
      if (dragPointer < 0) setLogoPointerHover(false)
      wakeSceneFrame?.()
    }
    const onBlur = () => {
      lampTargetOn = 0
      pointerInside = false
      logoFocused = false
      releaseLogo(performance.now() / 1000)
      setLogoPointerHover(false)
      wakeSceneFrame?.()
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { capture: true })
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    logoControl.addEventListener('lostpointercapture', onPointerCancel)
    logoControl.addEventListener('click', onLogoClick)
    logoControl.addEventListener('focus', onLogoFocus)
    logoControl.addEventListener('blur', onLogoBlur)
    logoControl.addEventListener('keydown', onLogoKey)
    window.addEventListener('blur', onBlur)
    document.documentElement.addEventListener('mouseleave', onPointerLeave)

    const onResize = () => {
      const width = container.clientWidth || window.innerWidth
      const height = container.clientHeight || window.innerHeight
      pointerViewport.width = width
      pointerViewport.height = height
      camera.aspect = width / Math.max(1, height)
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
      composer.setSize(width, height)
      antialiasPass?.uniforms.resolution.value.set(1 / (width * dpr), 1 / (height * dpr))
      particleUniforms.uScreenHeight.value = height * dpr
      wakeRenderer?.()
    }
    window.addEventListener('resize', onResize)

    const frameLoop = createFrameLoop((now) => {
      const elapsed = Math.max(0, (now - previousTime) / 1000)
      const dt = Math.min(0.05, elapsed)
      previousTime = now
      if (document.hidden || framePreparationPending || !shouldRenderHomeScene(loadProgress, firstFrameFired)) return false

      const time = now * 0.001
      const fadeOut = Math.max(0, Math.min(1, transitionProgressRef.current))
      const journey = getHomeWorldJourney(journeyProgressRef.current, fadeOut)
      const lighting = getHomeWorldLighting(journey.pitch)
      const particleTransition = particleFlow.update(fadeOut, elapsed, reducedMotion, dt)
      const rush = particleTransition.rush
      const logoEntrance = loadProgress?.getLogoEntranceProgress() ?? 1
      const entranceSettle = THREE.MathUtils.smoothstep(logoEntrance, 0.55, 1)
      if (renderer.domElement.style.visibility !== 'visible') renderer.domElement.style.visibility = 'visible'

      introVal = Math.min(1, introVal + dt * 0.85)
      const introEase = 1 - Math.pow(1 - introVal, 3)
      if (reducedMotion) smoothPointer.copy(pointerNdc)
      else smoothPointer.lerp(pointerNdc, 1 - Math.exp(-dt * 6))

      const camParallaxX = reducedMotion ? 0 : smoothPointer.x * 0.65 * journey.parallax * entranceSettle
      const camParallaxY = reducedMotion ? 0 : smoothPointer.y * 0.38 * journey.parallax * entranceSettle
      // Recycle only full grid cells: vertices never slide over the height texture and make the rocks ripple.
      groundScrollDistance = snapHomeGroundTravel(journey.groundTravel, terrainSegments)
      const terrainCenterZ = 5.72 + groundScrollDistance
      camera.position.set(
        baseCamPos.x + camParallaxX,
        journey.cameraY + heroCameraLift * journey.parallax + camParallaxY,
        journey.cameraZ + (1 - introEase) * 2.2
      )
      camera.rotation.set(-journey.pitch - camParallaxY / 10.72, Math.atan2(camParallaxX, 10.72) * journey.parallax, 0, 'YXZ')
      camera.updateMatrixWorld()
      particleViewHistory[2]!.copy(particleViewHistory[1]!)
      particleViewHistory[1]!.copy(particleViewHistory[0]!)
      particleViewHistory[0]!.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      if (!particleViewReady) {
        particleViewHistory[1]!.copy(particleViewHistory[0]!)
        particleViewHistory[2]!.copy(particleViewHistory[0]!)
        particleViewReady = true
      }
      skyMesh.position.copy(camera.position)

      terrainMesh.position.z = terrainCenterZ

      const floatY = reducedMotion ? 0 : Math.sin(time * 1.15) * 0.09 * entranceSettle
      const entranceLayout = loadProgress?.getLogoEntranceLayout()
      const sceneReveal = loadProgress?.getSceneRevealProgress() ?? introEase
      const entranceGlow = loadProgress ? getHomeLogoEntranceGlow(logoEntrance) : 0
      const logoHandoffOpacity = loadProgress?.getLogoHandoffProgress() ?? 1
      const finalLogoScale = (1.65 + hoverVal * 0.06) * Math.min(1, camera.aspect / 0.85)
      logoFinalPosition.set(0, logoRestHeight + floatY, 0)
      if (entranceLayout && logoEntrance < 1) {
        // Project the same oversized flat mark, then follow the reference's vertical throw and landing.
        projectedLogo.copy(logoFinalPosition).project(camera)
        const depth = -logoEntranceCenter.copy(logoFinalPosition).applyMatrix4(camera.matrixWorldInverse).z
        const projectionScale = pointerViewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth)
        const modelDiameter = Math.max(logoDimensions.x, logoDimensions.y)
        const pose = getHomeLogoFlightPose(
          logoEntrance,
          {
            x: projectedLogo.x * 0.5 * pointerViewport.width,
            y: -projectedLogo.y * 0.5 * pointerViewport.height,
            scale: (modelDiameter * finalLogoScale * projectionScale) / entranceLayout.logoSize
          },
          { y: entranceLayout.launchY, scale: entranceLayout.launchScale }
        )
        // Keep the enlarged, lower 2D mark in front of the rocks, then let it enter the world as it rises.
        const flightDepth = depth * (0.55 + 0.45 * THREE.MathUtils.smoothstep(logoEntrance, 0, 0.24))
        const flightProjectionScale = pointerViewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * flightDepth)
        projectedCorner.set(0, 0, -flightDepth).applyMatrix4(camera.matrixWorld).project(camera)
        logoGroup.position.set((pose.x * 2) / pointerViewport.width, (-pose.y * 2) / pointerViewport.height, projectedCorner.z)
        logoGroup.position.unproject(camera)
        const scale = (pose.scale * entranceLayout.logoSize) / (modelDiameter * flightProjectionScale)
        const reference = getHomeReferenceIntroPose(logoEntrance)
        logoGroup.scale.set(scale, scale, scale * reference.depth)
      } else {
        logoGroup.position.copy(logoFinalPosition)
        logoGroup.scale.setScalar(finalLogoScale)
      }
      logoIdleEuler.set(
        reducedMotion ? 0 : -smoothPointer.y * 0.16,
        reducedMotion ? 0 : smoothPointer.x * 0.24 + Math.sin(time * 0.55) * 0.06,
        0
      )
      logoIdleRotation.setFromEuler(logoIdleEuler)
      logoRotation.step(elapsed, reducedMotion, logoIdleRotation)
      logoGroup.quaternion.copy(logoRotation.orientation)
      if (entranceLayout && logoEntrance < 1) {
        if (!entranceRotationTaken) {
          logoGroup.quaternion.fromArray(getHomeReferenceIntroPose(logoEntrance).rotation)
          logoEntranceIdle.identity().slerp(logoRotation.orientation, entranceSettle)
          logoGroup.quaternion.premultiply(logoEntranceIdle)
        }
        // Continue the SVG's exact phase rather than restarting or dropping the shake at the 3D cut.
        const shakeTime =
          loadProgress?.getLogoTransitionShakeTime() ?? HOME_LOGO_ANTICIPATION_DURATION + logoEntrance * HOME_REFERENCE_INTRO_DURATION
        const shake = getHomeLogoTransitionShake(reducedMotion ? 0 : shakeTime)
        if (entranceRotationTaken) shake.rotation = 0
        applyLogoShake(logoGroup, camera.quaternion, Math.max(logoDimensions.x, logoDimensions.y), shake)
      }
      const heroLight = lighting.heroLight
      const logoEntranceAlpha = !loadProgress || entranceLayout || logoEntrance === 1 ? 1 : 0
      const logoFade = lighting.logo * introEase * logoEntranceAlpha
      logoUniforms.uFade.value = logoFade
      logoUniforms.uHandoffOpacity.value = logoHandoffOpacity
      logoUniforms.uEntranceGlow.value = entranceGlow
      const ignition = loadProgress ? getHomeLogoEntranceIgnition(logoEntrance) : 1
      logoUniforms.uIgnition.value = ignition
      logoGroup.visible = logoFade > 0.001 && logoHandoffOpacity > 0.001
      logoGroup.updateMatrixWorld(true)
      if (handoffLogo && entranceLayout && logoHandoffOpacity < 1 && loadProgress?.getInteractionSnapshot().logoInteractive) {
        const matrix = projectLogoHandoff(
          camera,
          logoGroup.matrixWorld,
          Math.max(logoDimensions.x, logoDimensions.y),
          pointerViewport.width,
          pointerViewport.height,
          entranceLayout.logoSize
        )
        handoffLogo.style.transform = `matrix3d(${matrix.elements.join(',')})`
      }
      logoAvailable = logoFade > 0.4 && (!loadProgress || loadProgress.getInteractionSnapshot().logoInteractive) && fadeOut < 0.52
      logoControl.tabIndex = logoAvailable ? 0 : -1
      if (!logoAvailable && dragPointer >= 0) releaseLogo(now / 1000)
      if (!logoAvailable && document.activeElement === logoControl) logoControl.blur()
      const logoHit = logoAvailable && (pointerInside || logoRotation.dragging) ? picksLogo(pointerTarget) : undefined
      setLogoPointerHover(logoAvailable && (logoRotation.dragging || !!logoHit))
      const logoHovered = logoAvailable && (logoPointerHover || logoFocused || logoRotation.dragging)
      logoCollisionUniforms.uLogoRadius.value = logoAirWall.update(logoGroup.scale.x, logoHovered, elapsed)
      hoverVal = dampHomeLogoHover(hoverVal, logoHovered, elapsed)
      logoUniforms.uHover.value = hoverVal

      // The transparent input follows the projected geometry, while mouse hit-testing uses actual triangles.
      if (logoAvailable) {
        projectedLogo.copy(logoGroup.position).project(camera)
        logoScreen.x = (projectedLogo.x * 0.5 + 0.5) * pointerViewport.width
        logoScreen.y = (0.5 - projectedLogo.y * 0.5) * pointerViewport.height
        const depth = logoGroup.position.distanceTo(camera.position)
        logoScreen.radius =
          (logoRadius * logoGroup.scale.x * pointerViewport.height) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth)
        let left = Infinity
        let top = Infinity
        let right = -Infinity
        let bottom = -Infinity
        for (let corner = 0; corner < 8; corner++) {
          projectedCorner.set(
            corner & 1 ? logoBounds.max.x : logoBounds.min.x,
            corner & 2 ? logoBounds.max.y : logoBounds.min.y,
            corner & 4 ? logoBounds.max.z : logoBounds.min.z
          )
          projectedCorner.applyMatrix4(logoGroup.matrixWorld).project(camera)
          const x = (projectedCorner.x * 0.5 + 0.5) * pointerViewport.width
          const y = (0.5 - projectedCorner.y * 0.5) * pointerViewport.height
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
        logoControl.style.transform = `translate3d(${left}px, ${top}px, 0)`
        logoControl.style.width = `${Math.max(44, right - left)}px`
        logoControl.style.height = `${Math.max(44, bottom - top)}px`
      } else if (loadProgress && logoEntrance < 1) {
        // Keep a hidden but measurable destination for the 2D loader while the 3D mark waits behind it.
        projectedLogo.copy(logoFinalPosition).project(camera)
        const depth = -logoEntranceCenter.copy(logoFinalPosition).applyMatrix4(camera.matrixWorldInverse).z
        const projectionScale = pointerViewport.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth)
        const centerX = (projectedLogo.x * 0.5 + 0.5) * pointerViewport.width
        const centerY = (0.5 - projectedLogo.y * 0.5) * pointerViewport.height
        const halfWidth = (logoDimensions.x * finalLogoScale * projectionScale) / 2
        const halfHeight = (logoDimensions.y * finalLogoScale * projectionScale) / 2
        logoControl.style.transform = `translate3d(${centerX - halfWidth}px, ${centerY - halfHeight}px, 0)`
        logoControl.style.width = `${Math.max(44, halfWidth * 2)}px`
        logoControl.style.height = `${Math.max(44, halfHeight * 2)}px`
      }
      logoControl.style.visibility = logoAvailable ? 'visible' : 'hidden'
      logoControl.style.pointerEvents = logoAvailable && (isCoarse || logoPointerHover || logoRotation.dragging) ? 'auto' : 'none'
      terrainUniforms.uLogoPos.value.copy(logoGroup.position)

      raycaster.setFromCamera(pointerNdc, camera)
      raycaster.ray.at(9.92, attractorWorld)
      const hasLogoTarget = logoPointerHover && lampTargetOn > 0.001
      const hasTerrainHit =
        !hasLogoTarget && lampTargetOn > 0.001 && intersectTerrainRay(raycaster.ray, hitPoint, terrainCenterZ, sampleScrolledTerrain)
      if (hasLogoTarget) {
        setHomeLogoRearAttractor(attractorWorld, raycaster.ray, logoGroup.position, logoCollisionUniforms.uLogoRadius.value)
        lampTarget.copy(attractorWorld)
      } else if (hasTerrainHit) {
        lampTarget.copy(hitPoint)
        lampTarget.y += 0.5
        attractorWorld.set(hitPoint.x * 0.75, hitPoint.y + 1.1, hitPoint.z)
      }
      if (hasLogoTarget || hasTerrainHit) {
        // Switching between logo and ground changes depth immediately, keeping the lamp at the particle target.
        if (!lampSeen || lampOn < 0.01 || hasLogoTarget !== lampWasOnLogo) {
          terrainUniforms.uCursorLamp.value.copy(lampTarget)
          lampSeen = true
        }
      } else if (lampTargetOn > 0.001) {
        lampTargetOn = 0
      }
      lampWasOnLogo = hasLogoTarget
      terrainUniforms.uCursorLamp.value.lerp(lampTarget, 1 - Math.exp(-dt / 0.07))
      if (reducedMotion) lampOn = lampTargetOn
      else lampOn += (lampTargetOn - lampOn) * (1 - Math.exp(-dt / 0.18))

      const pointerSpeed =
        Number.isNaN(lastMouseX) || lampOn < 0.01 ? 0 : Math.hypot(smoothPointer.x - lastMouseX, smoothPointer.y - lastMouseY)
      lastMouseX = smoothPointer.x
      lastMouseY = smoothPointer.y
      const motionTarget = reducedMotion || dt <= 0 ? 0 : Math.min(1, pointerSpeed / dt / 0.6)
      const motionEase = motionTarget > lampMotion ? 0.15 : 0.9
      lampMotion += (motionTarget - lampMotion) * (1 - Math.exp(-dt / motionEase))
      const lampFar = THREE.MathUtils.smoothstep(terrainUniforms.uCursorLamp.value.distanceTo(camera.position), 4, 14)
      const lampFarFactor = 1 + (0.45 - 1) * lampFar

      terrainUniforms.uCursorLampOn.value = lampOn
      terrainUniforms.uCursorLampIntensity.value = 2.8 * lampFarFactor * (0.82 + lampMotion * 0.18) * lighting.cursor
      terrainUniforms.uFade.value = introEase * sceneReveal
      terrainUniforms.uHoverBoost.value = hoverVal
      terrainUniforms.uLogoIntensity.value = 0.6 + hoverVal * 12 + entranceGlow * 24
      terrainUniforms.uHeroLight.value = heroLight
      terrainUniforms.uGroundReadability.value = lighting.groundReadability
      atmosphereUniforms.uEnvironmentStrength.value = lighting.environment
      terrainUniforms.uGroundScroll.value = -groundScrollDistance / 40
      // The reference brings diffuse ground light up before the distant sky, without an overlay crossfade.
      skyUniforms.uFade.value = introEase * (loadProgress ? logoEntrance : 1)
      bloomPass.strength = (0.5 + 0.5 * Math.max(0, 1 - introVal / 0.68) ** 2) * ignition

      particleSystem.visible = particleTransition.active && particleTransition.opacity > 0.001
      particleUniforms.uEntryNearFade.value = particleTransition.nearFade
      if (terrainReady && (particleTransition.active || rush < 1 || particleTransition.entering)) {
        simulationUniforms.uPositions1.value = particlePositionTargets[particleTargetIndex]!.texture
        simulationUniforms.uPositions2.value =
          particlePositionTargets[(particleTargetIndex + POSITION_TARGET_COUNT - 1) % POSITION_TARGET_COUNT]!.texture
        simulationUniforms.uAttractor.value.copy(attractorWorld)
        simulationUniforms.uEmitterPosition.value.set(0, -0.7, 0.8)
        simulationUniforms.uAttractorOn.value = reducedMotion ? 0 : lampOn
        simulationUniforms.uDeltaTime.value = dt
        simulationUniforms.uPreviousDeltaTime.value = previousSimulationDt
        previousSimulationDt = Math.max(dt, 0.001)
        simulationUniforms.uFrame.value = particleFrame++
        simulationUniforms.uTerrainOffsetZ.value = terrainCenterZ
        simulationUniforms.uTerrainOffsetDeltaZ.value = terrainCenterZ - particleTerrainCenterZ
        particleTerrainCenterZ = terrainCenterZ
        simulationUniforms.uGroundScroll.value = -groundScrollDistance / 40
        simulationUniforms.uRush.value = reducedMotion ? 0 : rush
        simulationUniforms.uAllowRespawn.value = particleTransition.allowRespawn ? 1 : 0
        simulationUniforms.uEntering.value = !reducedMotion && (particleTransition.entering || particleTransition.settlingEntry) ? 1 : 0
        simulationUniforms.uEntryProgress.value = particleTransition.entryProgress
        simulationUniforms.uEntryPreviousProgress.value = particleTransition.previousEntryProgress
        simulationUniforms.uEntryHistoryProgress.value = particleTransition.entryHistoryProgress
        simulationUniforms.uEntryFromCurrent.value = particleTransition.entryFromCurrent ? 1 : 0
        simulationUniforms.uPreserveEntryVelocity.value = particleTransition.preserveEntryVelocity ? 1 : 0
        simulationUniforms.uReset.value = 0

        if (particleTransition.resumeEntry) {
          // Catch live particles without overwriting their histories or moving them behind the camera.
          // The only new buffers are two tiny, event-only snapshots (32 KiB total), never a second particle field.
          simulationUniforms.uEntryCameraMatrix.value.copy(camera.matrixWorld)
          simulationUniforms.uEntryOriginDt.value = simulationUniforms.uPreviousDeltaTime.value
          const offsetZ = simulationUniforms.uTerrainOffsetDeltaZ.value
          entrySnapshotMaterial.uniforms.uSource!.value = simulationUniforms.uPositions1.value
          entrySnapshotMaterial.uniforms.uOffsetZ!.value = offsetZ
          renderer.setRenderTarget(particleEntryOrigins[0]!)
          renderer.render(entrySnapshotScene, simulationCamera)
          entrySnapshotMaterial.uniforms.uSource!.value = simulationUniforms.uPositions2.value
          entrySnapshotMaterial.uniforms.uOffsetZ!.value = offsetZ + previousSimulationTerrainDeltaZ
          renderer.setRenderTarget(particleEntryOrigins[1]!)
          renderer.render(entrySnapshotScene, simulationCamera)
        }

        if (particleTransition.resetEntry) {
          simulationUniforms.uEntryCameraMatrix.value.copy(camera.matrixWorld)
          simulationUniforms.uEntrySeed.value = particleFrame
          simulationUniforms.uPositions1.value = particleSeedTexture
          simulationUniforms.uPositions2.value = particleSeedTexture
          simulationUniforms.uTerrainOffsetDeltaZ.value = 0
          simulationUniforms.uReset.value = reducedMotion ? 1 : 0
          // Replace all position and camera histories while the new field is still behind the lens.
          // Leaving one old buffer alive would create a screen-spanning trail on the first visible frame.
          for (const target of particlePositionTargets) {
            renderer.setRenderTarget(target)
            renderer.render(simulationScene, simulationCamera)
          }
          particleTargetIndex = 0
          particleViewHistory[1]!.copy(particleViewHistory[0]!)
          particleViewHistory[2]!.copy(particleViewHistory[0]!)
          previousSimulationDt = Math.max(dt, 0.001)
          simulationUniforms.uPositions1.value = particlePositionTargets[0]!.texture
          simulationUniforms.uPositions2.value = particlePositionTargets[2]!.texture
          simulationUniforms.uReset.value = 0
        }

        const nextTargetIndex = (particleTargetIndex + 1) % POSITION_TARGET_COUNT
        renderer.setRenderTarget(particlePositionTargets[nextTargetIndex]!)
        renderer.render(simulationScene, simulationCamera)
        particleTargetIndex = nextTargetIndex
        previousSimulationTerrainDeltaZ = simulationUniforms.uTerrainOffsetDeltaZ.value

        for (let historyIndex = 0; historyIndex < POSITION_TARGET_COUNT; historyIndex++) {
          const targetIndex = (particleTargetIndex + POSITION_TARGET_COUNT - historyIndex) % POSITION_TARGET_COUNT
          particleUniforms[`uHistory${historyIndex}`]!.value = particlePositionTargets[targetIndex]!.texture
        }
        particleUniforms.uFade.value = particleTransition.opacity * introEase * sceneReveal
        particleUniforms.uTrailSpan.value = 0.5
        particleLightUniforms.uPositions.value = particlePositionTargets[particleTargetIndex]!.texture
        particleLightUniforms.uTerrainOffsetZ.value = terrainCenterZ
        particleLightUniforms.uGroundScroll.value = -groundScrollDistance / 40
        particleLightUniforms.uBrightness.value = 2 * particleTransition.light * introEase * sceneReveal

        if (particleTransition.light > 0.001) {
          renderer.setRenderTarget(particleLightTarget)
          renderer.setClearColor(0x000000, 0)
          renderer.clear(true, false, false)
          renderer.render(particleLightScene, particleLightCamera)
          particleLightCleared = false
        }
      }
      if ((!particleTransition.active || particleTransition.light <= 0.001) && !particleLightCleared) {
        renderer.setRenderTarget(particleLightTarget)
        renderer.setClearColor(0x000000, 0)
        renderer.clear(true, false, false)
        particleLightCleared = true
      }

      renderer.setRenderTarget(null)
      renderer.setClearColor(0x0a0a0a, 1)
      composer.render(dt)
      if (!firstFrameFired) preparedFrames++
      const publishFrame = () => {
        if (entranceLayout) loadProgress?.markLogoEntranceRendered()
        if (!firstFrameFired) {
          loadProgress?.sceneFrame(introVal * Math.min(1, preparedFrames / 2))
          if (introVal === 1 && preparedFrames >= 2) {
            firstFrameFired = true
            onReady?.()
          }
        }
      }
      if (loadProgress && ((!firstFrameFired && preparedFrames >= 2) || (entranceLayout && !loadProgress.isLogoEntranceRendered()))) {
        framePreparationPending = true
        void waitForHomeGpu(gl, resourceSignal)
          .then(() => {
            if (disposed) return
            framePreparationPending = false
            publishFrame()
            wakeRenderer?.()
          })
          .catch(() => {
            if (!disposed) onFallback?.()
          })
      } else publishFrame()
      return (
        shouldContinueHomeWorldFrame({
          firstFramePending: !firstFrameFired,
          intro: introVal < 1,
          logoEntrance: loadProgress !== undefined && logoEntrance < 1,
          particles: (!reducedMotion && particleTransition.active) || particleTransition.entering,
          logoReturn: logoRotation.returning,
          hover: Math.abs(hoverVal - Number(logoHovered)) > 0.001,
          pointer: Math.abs(smoothPointer.x - pointerNdc.x) > 0.001 || Math.abs(smoothPointer.y - pointerNdc.y) > 0.001,
          cursorLight:
            Math.abs(lampOn - lampTargetOn) > 0.001 ||
            (lampTargetOn > 0.001 && terrainUniforms.uCursorLamp.value.distanceTo(lampTarget) > 0.01)
        }) &&
        !framePreparationPending &&
        shouldRenderHomeScene(loadProgress, firstFrameFired) &&
        !document.hidden
      )
    })
    wakeSceneFrame = () => wakeRenderer?.()

    wakeRenderer = () => {
      if (terrainReady && !document.hidden && !framePreparationPending && shouldRenderHomeScene(loadProgress, firstFrameFired))
        frameLoop.start()
    }
    const unsubscribeLoading = loadProgress?.subscribe(wakeRenderer)
    const unsubscribeScrollSource = scrollSource?.subscribe(() => wakeRenderer?.())
    const onVisibilityChange = () => {
      if (document.hidden) {
        onBlur()
        frameLoop.stop()
      } else wakeRenderer?.()
    }
    const onScroll = () => wakeRenderer?.()
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibilityChange)

    const preparePrograms = async () => {
      // compileAsync also visits the currently hidden logo. Its first visible
      // hand-off must not trigger another synchronous shader compile.
      for (const [object, view, target] of [
        [scene, camera, composer.readBuffer],
        [terrainSurfaceScene, terrainSurfaceCamera, terrainSurfaceTarget],
        [simulationScene, simulationCamera, particlePositionTargets[0]!],
        [entrySnapshotScene, simulationCamera, particleEntryOrigins[0]!],
        [particleLightScene, particleLightCamera, particleLightTarget]
      ] as const) {
        await preparation.enqueue(async () => {
          renderer.setRenderTarget(target)
          await renderer.compileAsync(object, view)
          resourceSignal.throwIfAborted()
          renderer.setRenderTarget(null)
        })
      }
      await preparation.enqueue(() => bloomPass.prepare(renderer, composer.writeBuffer, resourceSignal))
      if (antialiasPass) {
        await preparation.enqueue(async () => {
          const geometry = new THREE.PlaneGeometry(2, 2)
          try {
            await renderer.compileAsync(new THREE.Mesh(geometry, antialiasPass.material), simulationCamera)
          } finally {
            geometry.dispose()
          }
        })
      }
    }

    void Promise.all([sceneTexturesPromise, terrainGeometryPromise, preparePrograms()])
      .then(async ([textures]) => {
        if (disposed) return

        const [colorTexture, heightTexture, roughnessTexture, normalTexture, lightTexture, blueNoiseTexture, skyTexture, skyHazeTexture] =
          textures
        atmosphereUniforms.uSkyMap.value = skyTexture
        atmosphereUniforms.uSkyHazeMap.value = skyHazeTexture
        const heightCanvas = document.createElement('canvas')
        heightCanvas.width = heightCanvas.height = 256
        const heightContext = heightCanvas.getContext('2d', { willReadFrequently: true })
        const heightImage = heightTexture.image
        if (heightContext && heightImage instanceof HTMLImageElement) {
          heightContext.drawImage(heightImage, 0, 0, 256, 256)
          sampleTerrainHeight = createTerrainHeightSampler(heightContext.getImageData(0, 0, 256, 256).data, 256, 256)
        }
        // Clear the initial low hero shot once; rock relief must never control the scrolling camera height.
        heroCameraLift = Math.max(0, sampleTerrainHeight(0, baseCamPos.z - 5.72) + 0.75 - baseCamPos.y)
        // A bounding sphere covers every dragged orientation, not only the resting frontal footprint.
        let logoGround = -Infinity
        const clearanceRadius = logoRadius * 1.71
        for (let column = 0; column <= 16; column++) {
          for (let row = 0; row <= 16; row++) {
            const x = -clearanceRadius + column * (clearanceRadius / 8)
            const z = -clearanceRadius + row * (clearanceRadius / 8)
            const sphereDepth = Math.sqrt(Math.max(0, clearanceRadius * clearanceRadius - x * x - z * z))
            logoGround = Math.max(logoGround, sampleTerrainHeight(x, z - 5.72) + sphereDepth)
          }
        }
        logoRestHeight = Math.max(0.2, logoGround + 0.2)
        logoGroup.position.y = logoRestHeight
        terrainUniforms.uGroundColorMap.value = colorTexture
        terrainUniforms.uGroundRoughnessMap.value = roughnessTexture
        terrainUniforms.uGroundNormalMap.value = normalTexture
        particleLightUniforms.uGroundNormalMap.value = normalTexture
        terrainUniforms.uLightMap.value = lightTexture
        terrainUniforms.uBlueNoise.value = blueNoiseTexture
        terrainSurfaceMaterial.uniforms.uGroundHeightMap!.value = heightTexture
        await preparation.enqueue(() => {
          renderer.setRenderTarget(terrainSurfaceTarget)
          renderer.render(terrainSurfaceScene, terrainSurfaceCamera)
          renderer.setRenderTarget(null)
        })

        simulationUniforms.uPositions1.value = particleSeedTexture
        simulationUniforms.uPositions2.value = particleSeedTexture
        simulationUniforms.uFrame.value = 0
        simulationUniforms.uReset.value = 1
        for (const target of particlePositionTargets) {
          await preparation.enqueue(() => {
            renderer.setClearColor(0x000000, 0)
            renderer.setRenderTarget(target)
            renderer.render(simulationScene, simulationCamera)
            renderer.setRenderTarget(null)
          })
        }
        resourceSignal.throwIfAborted()
        renderer.setRenderTarget(null)
        renderer.setClearColor(0x0a0a0a, 1)
        simulationUniforms.uReset.value = 0
        simulationUniforms.uFrame.value = 1

        terrainReady = true
        loadProgress?.scenePrepared()
        wakeRenderer?.()
      })
      .catch(() => {
        if (!disposed) onFallback?.()
      })

    return () => {
      disposed = true
      resourceAbort.abort()
      unsubscribeLoading?.()
      unsubscribeScrollSource?.()
      onBlur()
      frameLoop.stop()
      wakeSceneFrame = undefined
      wakeRenderer = undefined
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      logoControl.removeEventListener('lostpointercapture', onPointerCancel)
      logoControl.removeEventListener('click', onLogoClick)
      logoControl.removeEventListener('focus', onLogoFocus)
      logoControl.removeEventListener('blur', onLogoBlur)
      logoControl.removeEventListener('keydown', onLogoKey)
      window.removeEventListener('blur', onBlur)
      document.documentElement.removeEventListener('mouseleave', onPointerLeave)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibilityChange)

      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose()
      })
      terrainMat.dispose()
      skyMat.dispose()
      logoMat.dispose()
      bloomPass.dispose()
      antialiasPass?.dispose()
      composer.dispose()
      terrainSurfaceMaterial.dispose()
      terrainSurfaceGeometry.dispose()
      terrainSurfaceTarget.dispose()
      simulationMaterial.dispose()
      entrySnapshotMaterial.dispose()
      particleMaterial.dispose()
      particleLightMaterial.dispose()
      particleLightGeometry.dispose()
      particleSeedTexture.dispose()
      pointGeometry.dispose()
      particleLightTarget.dispose()
      for (const target of particlePositionTargets) target.dispose()
      for (const target of particleEntryOrigins) target.dispose()
      textureLoader.dispose()

      renderer.dispose()
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement)
    }
  }, [journeyProgressRef, loadProgress, onFallback, onReady, scrollSource, transitionProgressRef])

  return (
    <>
      <div ref={containerRef} className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true" />
      <button
        ref={logoControlRef}
        type="button"
        aria-label="旋转 3D Logo，方向键旋转，Escape 复原"
        data-home-logo-control
        data-lenis-prevent-touch
        tabIndex={-1}
        className="pointer-events-none invisible fixed top-0 left-0 z-20 touch-none select-none border-0 bg-transparent p-0 outline-none"
      />
    </>
  )
}
