import {
  AdditiveBlending,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget
} from 'three'
import type { WebGLRenderer } from 'three'
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js'

import { yieldHomePreparation } from './home-preparation'

/** MSAA belongs on the HDR scene buffer; antialiasing the screen context cannot fix composer silhouettes. */
export function createHomeSceneRenderTarget(
  width: number,
  height: number,
  pixelRatio: number,
  supportedSamples: ArrayLike<number>,
  coarsePointer: boolean
) {
  const sampleBudget = coarsePointer ? 2 : 4
  const samples = Array.from(supportedSamples).reduce(
    (best, count) => (count >= 2 && count <= sampleBudget ? Math.max(best, count) : best),
    0
  )
  const target = new WebGLRenderTarget(Math.max(1, Math.floor(width * pixelRatio)), Math.max(1, Math.floor(height * pixelRatio)), {
    type: HalfFloatType,
    samples,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false
  })
  target.texture.name = 'kkk-antialiased-hdr-scene'
  return target
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

/** The local reference's four-tap pyramid, prefilter and ACES output, with no extra halo sprites. */
export class HomeReferenceBloomPass extends Pass {
  strength = 0.5
  readonly threshold = 0.1
  private targets: WebGLRenderTarget[] = []
  private levels = 2
  private material = new ShaderMaterial({
    toneMapped: false,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    premultipliedAlpha: true,
    uniforms: {
      uTexture: { value: null },
      uSource: { value: null },
      uTexel: { value: new Vector2() },
      uFirst: { value: false },
      uLast: { value: false },
      uThreshold: { value: 0.1 },
      uStrength: { value: 0.5 }
    },
    vertexShader,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTexture;
      uniform sampler2D uSource;
      uniform vec2 uTexel;
      uniform bool uFirst;
      uniform bool uLast;
      uniform float uThreshold;
      uniform float uStrength;
      varying vec2 vUv;

      vec3 sampleBloom(vec2 uv) {
        vec3 color = texture2D(uTexture, uv).rgb;
        if (!uFirst) return color;
        float brightness = max(color.r, max(color.g, color.b));
        float contribution = max(0.0, brightness - uThreshold);
        return color * (contribution * uStrength * uStrength);
      }

      vec3 referenceAces(vec3 color) {
        mat3 inputMatrix = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
        mat3 outputMatrix = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        vec3 v = inputMatrix * color;
        vec3 a = v * (v + 0.0245786) - 0.000090537;
        vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
        return clamp(outputMatrix * (a / b), 0.0, 1.0);
      }

      float triangleNoise(vec2 p) {
        uvec2 bits = floatBitsToUint(p);
        uvec2 hashed = 1103515245U * ((bits >> 1U) ^ bits.yx);
        uint h = 1103515245U * (hashed.x ^ (hashed.y >> 3U));
        h ^= h >> 16;
        uvec2 pair = uvec2(h, h * 48271U) & uvec2(0x7fffffffU);
        vec2 noise = vec2(pair) / float(0x7fffffff);
        return noise.x + noise.y - 1.0;
      }

      void main() {
        vec3 color = sampleBloom(vUv + vec2(-1.0, -1.0) * uTexel)
          + sampleBloom(vUv + vec2(1.0, -1.0) * uTexel)
          + sampleBloom(vUv + vec2(-1.0, 1.0) * uTexel)
          + sampleBloom(vUv + vec2(1.0, 1.0) * uTexel);
        color *= 0.25;
        if (uLast) {
          color += texture2D(uSource, vUv).rgb;
          color = referenceAces(color);
          color = max(1.055 * pow(color, vec3(0.416666667)) - 0.055, vec3(0.0));
          vec2 q = vUv - 0.5;
          color *= 1.0 - pow(dot(q, q), 2.0) * 4.0;
          color = max(color, vec3(10.0 / 255.0));
          color += triangleNoise(gl_FragCoord.xy) * 0.01;
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `
  })
  private quad = new FullScreenQuad(this.material)

  constructor(width: number, height: number) {
    super()
    for (let level = 0; level < 9; level++) {
      const target = new WebGLRenderTarget(1, 1, {
        type: HalfFloatType,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
        generateMipmaps: false
      })
      target.texture.name = `kkk-reference-bloom-${level}`
      this.targets.push(target)
    }
    this.setSize(width, height)
  }

  override setSize(width: number, height: number) {
    this.levels = Math.max(2, Math.floor(Math.min(9, Math.log2(width * 0.5), Math.log2(height * 0.5))))
    for (let level = 0; level < this.levels; level++) {
      width = Math.max(1, Math.floor(width * 0.5))
      height = Math.max(1, Math.floor(height * 0.5))
      this.targets[level]!.setSize(width, height)
    }
  }

  /** Allocate the unchanged HDR pyramid and compile both output variants before the first animated scene frame. */
  async prepare(renderer: WebGLRenderer, sceneTarget: WebGLRenderTarget, signal: AbortSignal) {
    const geometry = new PlaneGeometry(2, 2)
    const mesh = new Mesh(geometry, this.material)
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
    try {
      for (const target of [sceneTarget, ...this.targets.slice(0, this.levels)]) {
        await yieldHomePreparation()
        signal.throwIfAborted()
        renderer.initRenderTarget(target)
      }
      for (const target of [sceneTarget, null]) {
        await yieldHomePreparation()
        signal.throwIfAborted()
        renderer.setRenderTarget(target)
        await renderer.compileAsync(mesh, camera)
        signal.throwIfAborted()
      }
    } finally {
      geometry.dispose()
      if (!signal.aborted) renderer.setRenderTarget(null)
    }
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget) {
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    const uniforms = this.material.uniforms
    uniforms.uStrength!.value = this.strength
    uniforms.uThreshold!.value = this.threshold
    uniforms.uSource!.value = readBuffer.texture
    uniforms.uLast!.value = false
    this.material.blending = NoBlending
    let source = readBuffer
    for (let level = 0; level < this.levels; level++) {
      uniforms.uFirst!.value = level === 0
      uniforms.uTexture!.value = source.texture
      uniforms.uTexel!.value.set(1 / source.width, 1 / source.height)
      const target = this.targets[level]!
      renderer.setRenderTarget(target)
      this.quad.render(renderer)
      source = target
    }
    uniforms.uFirst!.value = false
    this.material.blending = AdditiveBlending
    for (let level = this.levels - 2; level >= 0; level--) {
      uniforms.uTexture!.value = source.texture
      uniforms.uTexel!.value.set(0.5 / source.width, 0.5 / source.height)
      if (level === 0) {
        uniforms.uLast!.value = true
        this.material.blending = NoBlending
        renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
      } else renderer.setRenderTarget(this.targets[level]!)
      this.quad.render(renderer)
      source = this.targets[level]!
    }
    renderer.autoClear = autoClear
  }

  override dispose() {
    for (const target of this.targets) target.dispose()
    this.material.dispose()
    this.quad.dispose()
  }
}
