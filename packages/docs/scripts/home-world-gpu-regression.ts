import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  GLSL3,
  HalfFloatType,
  Matrix3,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Points,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget
} from 'three'

import { HOME_GROUND } from '../lib/home-ground'
import { HomeReferenceBloomPass } from '../lib/home-reference-bloom'
import { HOME_SKY } from '../lib/home-sky'
import {
  homeAtmosphereShader,
  homeLogoFresnelShader,
  particleRenderFragmentShader,
  particleRenderVertexShader,
  particleSimulationFragmentShader,
  particleSimulationVertexShader,
  terrainFragmentShader
} from '../lib/home-world-shaders'
import { createHomeWorldTextureLoader } from '../lib/home-world-textures'

/** Probe the actual native image/worker/compressed deliveries and GPU uploads. */
export async function checkHomeWorldTextureUploads() {
  const renderer = new WebGLRenderer({ antialias: false })
  renderer.setSize(1, 1, false)
  const controller = new AbortController()
  const loader = createHomeWorldTextureLoader(renderer, controller.signal)
  const results: Array<{ asset: string; width: number; height: number; format: number; mips: number; gpuBytes: number; error: number }> = []
  try {
    for (const [asset, colorSpace] of [
      [HOME_SKY.asset, ''],
      [HOME_GROUND.color, 'srgb'],
      [HOME_GROUND.normal, ''],
      [HOME_GROUND.roughness, '']
    ] as const) {
      const texture = await loader.load(asset!, colorSpace!)
      renderer.initTexture(texture)
      const image = texture.image as { width: number; height: number }
      const mips = texture.mipmaps as Array<{ data: Uint8Array }>
      results.push({
        asset: asset!,
        width: image.width,
        height: image.height,
        format: texture.format,
        mips: mips.length || Math.floor(Math.log2(Math.max(image.width, image.height))) + 1,
        gpuBytes: mips.length
          ? mips.reduce((sum, mip) => sum + mip.data.byteLength, 0)
          : Math.round(image.width * image.height * 4 * (4 / 3)),
        error: renderer.getContext().getError()
      })
    }
    loader.dispose()
    return { results, remainingGpuTextures: renderer.info.memory.textures }
  } finally {
    controller.abort()
    loader.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

/**
 * Browser-only regression, kept out of the homepage bundle.
 * Bundle this module with esbuild --bundle --format=esm into a temporary QA asset,
 * import it in a local test tab, then require nonFinitePixels, darkPixels and all three error fields to be zero.
 * Omit the source to probe the actual glow function at the float32 rounding boundary; a captured live fragment is optional.
 */
export function checkHomeWorldGpuStability(logoFragmentShader?: string) {
  const width = 128
  const height = 128
  const renderer = new WebGLRenderer({ antialias: false })
  renderer.setSize(width, height, false)
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const geometry = new PlaneGeometry(2, 2)
  const fragmentShader =
    logoFragmentShader ??
    `#version 300 es
      precision highp float;
      uniform float uFacing;
      uniform float uHover;
      out vec4 color;
      ${homeLogoFresnelShader}
      void main() {
        // Undefined pow on a negative base may return either NaN or zero depending on the driver.
        // Observe the actual base as well, so a driver that hides NaN cannot give a false green.
        float base = homeLogoFresnelBase(uFacing);
        if (base < 0.0 || base > 1.0) {
          color = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        float fresnel = homeLogoFresnel(uFacing);
        color = vec4(vec3(0.85) + vec3(1.0, 0.48, 0.3) * (0.1 + fresnel * 1.8 + uHover * 0.3), 1.0);
      }
    `
  const material = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: `
      precision highp float;
      in vec3 position;
      out vec3 vNormal;
      out vec3 vWorld;
      void main() {
        vNormal = vec3(position.xy, 1.0);
        vWorld = -vNormal - vec3(0.00001, 0.00001, 0.0);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: fragmentShader.replace(/^#version 300 es\s*/, '').replace(/^#define SHADER_(TYPE|NAME).*$/gm, ''),
    uniforms: {
      cameraPosition: { value: new Vector3() },
      uColor: { value: new Vector3(1, 0.768, 0.672) },
      uEmission: { value: new Vector3(1, 0.48, 0.3) },
      uHover: { value: 0 },
      // One float32 ULP above 1 is a valid rounded result of two separately normalized vectors.
      uFacing: { value: 1.0000001192092896 },
      uFade: { value: 1 }
    }
  })
  scene.add(new Mesh(geometry, material))
  const hdr = new WebGLRenderTarget(width, height, { type: HalfFloatType, depthBuffer: false })
  const output = new WebGLRenderTarget(width, height, { depthBuffer: false })
  const bloom = new HomeReferenceBloomPass(width, height)

  try {
    renderer.setRenderTarget(hdr)
    renderer.render(scene, camera)
    const gl = renderer.getContext() as WebGL2RenderingContext
    const renderError = gl.getError()
    const readType = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) as number
    const readFormat = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) as number
    const hdrPixels = readType === gl.FLOAT ? new Float32Array(width * height * 4) : new Uint16Array(width * height * 4)
    gl.readPixels(0, 0, width, height, readFormat, readType, hdrPixels)
    const readError = gl.getError()
    let nonFinitePixels = 0
    for (let index = 0; index < hdrPixels.length; index += 4) {
      if (
        [0, 1, 2].some((channel) =>
          readType === gl.FLOAT ? !Number.isFinite(hdrPixels[index + channel]) : (hdrPixels[index + channel]! & 0x7c00) === 0x7c00
        )
      )
        nonFinitePixels++
    }

    bloom.render(renderer, output, hdr)
    const pixels = new Uint8Array(width * height * 4)
    renderer.readRenderTargetPixels(output, 0, 0, width, height, pixels)
    let darkPixels = 0
    let sum = 0
    for (let index = 0; index < pixels.length; index += 4) {
      const brightness = (pixels[index]! + pixels[index + 1]! + pixels[index + 2]!) / 3
      const column = (index / 4) % width
      const row = Math.floor(index / 4 / width)
      // The reference vignette deliberately darkens the extreme corners, not the interior.
      if (brightness < 16 && column >= 8 && column < width - 8 && row >= 8 && row < height - 8) darkPixels++
      sum += brightness
    }
    const error = gl.getError()
    return { pixels: width * height, nonFinitePixels, darkPixels, meanBrightness: sum / (width * height), error, renderError, readError }
  } finally {
    geometry.dispose()
    material.dispose()
    hdr.dispose()
    output.dispose()
    bloom.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

/** The shipped ground shader must light tilted OpenGL normals, not merely download an unused normal map. */
export function checkHomeTerrainNormalLighting() {
  const renderer = new WebGLRenderer({ antialias: false })
  renderer.setSize(32, 32, false)
  const textures: DataTexture[] = []
  const texture = (values: number[]) => {
    const result = new DataTexture(new Float32Array(values), 1, 1, RGBAFormat, FloatType)
    result.needsUpdate = true
    textures.push(result)
    return result
  }
  const normalTexture = texture([0.5, 0.5, 1, 1])
  const uniforms = {
    uLogoPos: { value: new Vector3() },
    uLightColor: { value: new Vector3() },
    uLogoIntensity: { value: 0 },
    uCursorLamp: { value: new Vector3(3, 2, 0) },
    uCursorLampOn: { value: 1 },
    uCursorLampColor: { value: new Vector3(1, 1, 1) },
    uCursorLampIntensity: { value: 1 },
    uCursorLampRadius: { value: 5.5 },
    uParticleLightMap: { value: texture([0, 0, 0, 1]) },
    uLightMap: { value: texture([0, 0, 0, 1]) },
    uBlueNoise: { value: texture([0.5, 0.5, 0.5, 1]) },
    uGroundColorMap: { value: texture([1, 1, 1, 1]) },
    uTerrainSurfaceMap: { value: texture([0, 1, 0, 0]) },
    uGroundRoughnessMap: { value: texture([1, 1, 1, 1]) },
    uGroundNormalMap: { value: normalTexture },
    uFade: { value: 1 },
    uHoverBoost: { value: 0 },
    uGroundReadability: { value: 0 },
    uSkyColor: { value: new Vector3() },
    uSkyMap: { value: texture([0, 0, 0, 1]) },
    uSkyHazeMap: { value: texture([0, 0, 0, 1]) },
    uSkyStorageTransform: { value: new Vector2(1, 0) },
    uSkyRotation: { value: new Matrix3() },
    uSkyLogRange: { value: new Vector2(HOME_SKY.logMin, HOME_SKY.logRange) },
    uSkyUvTransform: { value: new Vector2(1, 0) },
    uSkyExposure: { value: HOME_SKY.exposure },
    uFogDensity: { value: 0 },
    uEnvironmentStrength: { value: 0 },
    uHeroLight: { value: 1 }
  }
  const geometry = new PlaneGeometry(2, 2)
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: `
      varying vec3 vWorld;
      varying vec2 vUv;
      varying vec2 vSurfaceUv;
      void main() {
        vUv = uv;
        vSurfaceUv = uv;
        vWorld = vec3(1.0 - uv.x * 2.0, 0.0, 1.0 - uv.y * 2.0);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: terrainFragmentShader
  })
  const scene = new Scene()
  scene.add(new Mesh(geometry, material))
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const target = new WebGLRenderTarget(32, 32, { type: FloatType, depthBuffer: false })
  const pixels = new Float32Array(32 * 32 * 4)
  const measure = (red: number) => {
    const data = normalTexture.image.data as Float32Array
    data.set([red, 0.5, red === 0.5 ? 1 : 0.9, 1])
    normalTexture.needsUpdate = true
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.readRenderTargetPixels(target, 0, 0, 32, 32, pixels)
    let sum = 0
    for (let row = 14; row < 18; row++) {
      for (let column = 14; column < 18; column++) sum += pixels[(row * 32 + column) * 4]!
    }
    return sum / 16
  }
  try {
    const neutral = measure(0.5)
    const toward = measure(0.2)
    const away = measure(0.8)
    return { neutral, toward, away, error: renderer.getContext().getError() }
  } finally {
    for (const item of textures) item.dispose()
    geometry.dispose()
    material.dispose()
    target.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

/** Verify the shipped sky shader restores HDR radiance once and shares reversible night-time dimming. */
export function checkHomeSkyEnvironment() {
  const renderer = new WebGLRenderer({ antialias: false })
  renderer.setSize(1, 1, false)
  const encoded = [128 / 255, 149 / 255, 1]
  const sky = new DataTexture(new Float32Array([...encoded, 1]), 1, 1, RGBAFormat, FloatType)
  sky.needsUpdate = true
  const uniforms = {
    uSkyMap: { value: sky },
    uSkyStorageTransform: { value: new Vector2(1, 0) },
    uSkyRotation: { value: new Matrix3() },
    uSkyLogRange: { value: new Vector2(HOME_SKY.logMin, HOME_SKY.logRange) },
    uSkyUvTransform: { value: new Vector2(1, 0) },
    uSkyExposure: { value: HOME_SKY.exposure },
    uEnvironmentStrength: { value: 1 }
  }
  const geometry = new PlaneGeometry(2, 2)
  const material = new ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `${homeAtmosphereShader}
      void main() { gl_FragColor = vec4(homeSkyRadiance(vec3(1.0, 0.0, 0.0)), 1.0); }
    `
  })
  const scene = new Scene()
  scene.add(new Mesh(geometry, material))
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const target = new WebGLRenderTarget(1, 1, { type: FloatType, depthBuffer: false })
  const pixel = new Float32Array(4)
  const errors: number[] = []
  const sample = (strength: number) => {
    uniforms.uEnvironmentStrength.value = strength
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel)
    errors.push(renderer.getContext().getError())
    return [...pixel].slice(0, 3)
  }
  try {
    const expected = encoded.map((value) => 2 ** (value * HOME_SKY.logRange + HOME_SKY.logMin) * HOME_SKY.exposure)
    const frontal = sample(1)
    const night = sample(0.03)
    const restored = sample(1)
    const relativeError = Math.max(...frontal.map((value, index) => Math.abs(value / expected[index]! - 1)))
    const nightRatios = night.map((value, index) => value / frontal[index]!)
    const restoreError = Math.max(...restored.map((value, index) => Math.abs(value - frontal[index]!)))
    return { frontal, expected, relativeError, nightRatios, restoreError, errors }
  } finally {
    for (const item of [sky, geometry, material, target]) item.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}

/** Exercise the shipped GPU simulation, not just the controller's reset flags. */
export function checkHomeParticleRetargetContinuity(
  simulationFragment = particleSimulationFragmentShader,
  renderVertex = particleRenderVertexShader
) {
  const renderer = new WebGLRenderer({ antialias: false })
  renderer.setSize(2, 2, false)
  const origin = new Float32Array([-4, 3, 4, 0.37, 4, 4, 3, 0.64, 2, 4, 1, 1.2, -3, 2, 0, 0.8])
  const incomingVelocity = [0.5, -0.25, 0.8]
  const previous = origin.slice()
  for (let index = 0; index < previous.length; index += 4) {
    for (let axis = 0; axis < 3; axis++) previous[index + axis]! -= incomingVelocity[axis]! / 60
  }
  const texture = (values: Float32Array) => {
    const result = new DataTexture(values, 2, 2, RGBAFormat, FloatType)
    result.needsUpdate = true
    return result
  }
  const start = texture(origin)
  const history = texture(previous)
  const surface = texture(new Float32Array([0, 1, 0, -6, 0, 1, 0, -6, 0, 1, 0, -6, 0, 1, 0, -6]))
  const seeds = texture(new Float32Array([0.3, 1, 0.08, 0.84, 0.6, 1, 0.1, 0.88, 0.5, 1, 0.05, 0.8, 0.4, 1, 0.12, 0.9]))
  const target = new WebGLRenderTarget(2, 2, { type: FloatType, depthBuffer: false })
  const uniforms = {
    uPositions1: { value: start },
    uPositions2: { value: history },
    uEntryOrigin: { value: start },
    uEntryOriginPrevious: { value: history },
    uEntryOriginDt: { value: 1 / 60 },
    uEntryFromCurrent: { value: 1 },
    uPreserveEntryVelocity: { value: 0 },
    uTerrainSurfaceMap: { value: surface },
    uLifeSeeds: { value: seeds },
    uLogoPosition: { value: new Vector3() },
    uLogoRadius: { value: 1 },
    uAttractor: { value: new Vector3(0, -0.7, 0.8) },
    uRushCamera: { value: new Vector3(0, 5, 10) },
    uEmitterPosition: { value: new Vector3(0, -0.7, 0.8) },
    uAttractorOn: { value: 0 },
    uDeltaTime: { value: 1 / 60 },
    uPreviousDeltaTime: { value: 1 / 60 },
    uFrame: { value: 32 },
    uTerrainOffsetZ: { value: 5.72 },
    uTerrainOffsetDeltaZ: { value: 0 },
    uGroundScroll: { value: 0 },
    uCurlFrequency: { value: 0.2 },
    uCurlAmplitude: { value: 0.5 },
    uInertia: { value: 0.95 },
    uAging: { value: 0.3 },
    uRush: { value: 0 },
    uAllowRespawn: { value: 0 },
    uEntering: { value: 1 },
    uEntryProgress: { value: 0 },
    uEntryPreviousProgress: { value: 0 },
    uEntryHistoryProgress: { value: 0 },
    uEntrySeed: { value: 17 },
    uEntryCameraMatrix: { value: new Matrix4().makeTranslation(0, 5, 10) },
    uReset: { value: 0 },
    uPointSpread: { value: 10 }
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: particleSimulationVertexShader,
    fragmentShader: simulationFragment,
    depthTest: false,
    depthWrite: false
  })
  const geometry = new PlaneGeometry(2, 2)
  const scene = new Scene()
  scene.add(new Mesh(geometry, material))
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const pixels = new Float32Array(16)
  const gl = renderer.getContext()
  const errors: number[] = []
  const additionalResources: Array<{ dispose(): void }> = []
  const sample = () => {
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    renderer.readRenderTargetPixels(target, 0, 0, 2, 2, pixels)
    errors.push(gl.getError())
  }
  try {
    sample()
    let positionError = 0
    let ageError = 0
    for (const particle of [0, 1, 3]) {
      for (let axis = 0; axis < 3; axis++)
        positionError = Math.max(positionError, Math.abs(pixels[particle * 4 + axis]! - origin[particle * 4 + axis]!))
      ageError = Math.max(ageError, Math.abs(pixels[particle * 4 + 3]! - origin[particle * 4 + 3]!))
    }
    const expiredStartsBehindCamera = pixels[10]! > 10
    const caughtPositions = texture(pixels.slice())
    additionalResources.push(caughtPositions)
    // A retarget at phase zero writes P/P into the rotating history pair. Its next frame may already depart again.
    // Compare that interrupted path with the same free-flow step taken directly from the original P/previous-P pair.
    uniforms.uEntering.value = 0
    uniforms.uEntryFromCurrent.value = 0
    sample()
    const uninterrupted = pixels.slice()
    uniforms.uPositions1.value = caughtPositions
    uniforms.uPositions2.value = start
    uniforms.uEntryFromCurrent.value = 1
    uniforms.uPreserveEntryVelocity.value = 1
    sample()
    let immediateExitError = 0
    for (const particle of [0, 1, 3]) {
      for (let axis = 0; axis < 3; axis++)
        immediateExitError = Math.max(immediateExitError, Math.abs(pixels[particle * 4 + axis]! - uninterrupted[particle * 4 + axis]!))
    }
    uniforms.uPositions1.value = start
    uniforms.uPositions2.value = history
    uniforms.uPreserveEntryVelocity.value = 0
    uniforms.uEntering.value = 1
    const step = 0.0001
    uniforms.uEntryProgress.value = step / 0.9
    sample()
    let momentumError = 0
    for (const particle of [0, 1, 3]) {
      for (let axis = 0; axis < 3; axis++) {
        const speed = (pixels[particle * 4 + axis]! - origin[particle * 4 + axis]!) / step
        momentumError = Math.max(momentumError, Math.abs(speed - incomingVelocity[axis]!))
      }
    }
    uniforms.uEntryFromCurrent.value = 0
    uniforms.uEntryProgress.value = 0
    sample()
    let freshStartsBehindCamera = 0
    for (let index = 2; index < pixels.length; index += 4) if (pixels[index]! > 10) freshStartsBehindCamera++

    // At clip W=1 the near-plane fade would dim a caught particle by 96%. Exercise the real point shaders too.
    const pointPositions = texture(new Float32Array([0, 0, 0, 0.37, 0, 0, 0, 0.37, 0, 0, 0, 0.37, 0, 0, 0, 0.37]))
    const pointGeometry = new BufferGeometry()
    pointGeometry.setAttribute('aParticleUv', new BufferAttribute(new Float32Array([0.25, 0.25]), 2))
    pointGeometry.setAttribute('aTrail', new BufferAttribute(new Float32Array([0]), 1))
    pointGeometry.setDrawRange(0, 1)
    const pointUniforms = {
      uHistory0: { value: pointPositions },
      uHistory1: { value: pointPositions },
      uHistory2: { value: pointPositions },
      uEntryOrigin: { value: start },
      uEntryFromCurrent: { value: 1 },
      uViewProjection0: { value: new Matrix4() },
      uViewProjection1: { value: new Matrix4() },
      uViewProjection2: { value: new Matrix4() },
      uLogoPosition: { value: new Vector3(0, -10, 0) },
      uLogoRadius: { value: 0 },
      uScreenHeight: { value: 64 },
      uTrailSpan: { value: 0.5 },
      uPointSize: { value: 1 },
      uFade: { value: 1 },
      uEntryNearFade: { value: 1 },
      uColor0: { value: new Vector3(1, 1, 1) },
      uColor1: { value: new Vector3(1, 1, 1) },
      uBrightness: { value: 0.15 },
      uHardness: { value: 0.8 }
    }
    const pointMaterial = new ShaderMaterial({
      uniforms: pointUniforms,
      vertexShader: renderVertex,
      fragmentShader: particleRenderFragmentShader,
      depthTest: false,
      depthWrite: false
    })
    additionalResources.push(pointPositions, pointGeometry, pointMaterial)
    const point = new Points(pointGeometry, pointMaterial)
    point.frustumCulled = false
    scene.clear()
    scene.add(point)
    sample()
    const caughtParticleOpacity = pixels[3]
    pointUniforms.uEntryFromCurrent.value = 0
    sample()
    const freshParticleOpacity = pixels[3]
    return {
      positionError,
      ageError,
      momentumError,
      immediateExitError,
      expiredStartsBehindCamera,
      freshStartsBehindCamera,
      caughtParticleOpacity,
      freshParticleOpacity,
      errors
    }
  } finally {
    for (const item of additionalResources) item.dispose()
    for (const item of [start, history, surface, seeds, target, material, geometry]) item.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
