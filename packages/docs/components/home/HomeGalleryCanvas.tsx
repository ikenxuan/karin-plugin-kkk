'use client'

import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useEffect, useRef, type RefObject } from 'react'
import {
  Camera,
  CanvasTexture,
  DataTexture,
  DoubleSide,
  FloatType,
  GLSL3,
  LinearFilter,
  Mesh,
  NoColorSpace,
  NoToneMapping,
  PlaneGeometry,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  WebGLRenderTarget,
  WebGLRenderer
} from 'three'

import { useHomeLoadProgress } from '@/components/home/HomeExperience'
import { useScrollSource } from '@/components/lenis-provider'
import {
  createHomeGalleryCloth,
  createHomeGalleryScrollDeformation,
  getHomeGalleryCoverScale,
  getHomeGalleryScreenTop,
  type HomeGalleryCloth
} from '@/lib/home-gallery-deformation'
import {
  combineHomeGalleryScrollOffset,
  getHomeGalleryPreparationPriority,
  getHomeGalleryScrollView,
  getHomeGalleryStickyOffset
} from '@/lib/home-gallery-presentation'
import {
  createHomeGalleryShaderUniforms,
  homeGalleryFragmentShader,
  homeGalleryVertexShader,
  type HomeGalleryShaderUniforms
} from '@/lib/home-gallery-shaders'
import { createKtrTemplateCanvas } from '@/lib/home-ktr-texture'
import { canPrepareHomeGallery } from '@/lib/home-loading'
import {
  createHomeGalleryPreparationQueue,
  createHomePreparationQueue,
  prepareHomeGalleryWithRetry,
  waitForHomeGpu
} from '@/lib/home-preparation'
import { createScrollReader } from '@/lib/scroll-source'

interface GalleryFrame {
  node: HTMLElement
  media: HTMLElement
  route: string
  depth: number
  ratio: number
  top: number
  readTop?: number
  scrollTravel?: number
  left: number
  width: number
  height: number
  screenTop: number
  displayed: boolean
  pending: boolean
  failed: boolean
  texture?: CanvasTexture
  uniforms?: HomeGalleryShaderUniforms
  material?: RawShaderMaterial
  mesh?: Mesh
  presented: boolean
  cloth?: HomeGalleryCloth
  clothTexture?: DataTexture
  lastHit: number
}

/** One shared, viewport-sized renderer for the original KTR documents and reference cloth meshes. */
export function HomeGalleryCanvas({ rootRef }: { rootRef: RefObject<HTMLElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrollSource = useScrollSource()
  const loadProgress = useHomeLoadProgress()

  useEffect(() => {
    const root = rootRef.current
    const canvas = canvasRef.current
    if (!root || !canvas) return
    canvas.dataset.homeGalleryState = 'waiting'
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const desktop = window.matchMedia('(min-width: 768px)')
    const controller = new AbortController()
    const frames: GalleryFrame[] = [...root.querySelectorAll<HTMLElement>('[data-home-gallery-frame]')].flatMap((node) => {
      const media = node.querySelector<HTMLElement>('[data-home-gallery-media]')
      const route = node.querySelector<HTMLElement>('[data-ktr-preview-route]')?.dataset.ktrPreviewRoute
      if (!media || !route) return []
      return [
        {
          node,
          media,
          route,
          depth: Number(node.dataset.depth) || 0,
          ratio: Number(node.dataset.ratio) || 0.8,
          top: 0,
          left: 0,
          width: 0,
          height: 0,
          screenTop: 0,
          displayed: true,
          pending: false,
          failed: false,
          presented: false,
          lastHit: 0
        }
      ]
    })
    let renderer: WebGLRenderer | undefined
    let geometry: PlaneGeometry | undefined
    let scene: Scene | undefined
    let camera: Camera | undefined
    let blankCloth: DataTexture | undefined
    let warmMaterial: RawShaderMaterial | undefined
    let warmTarget: WebGLRenderTarget | undefined
    let initializing = false
    let initializeTimer = 0
    let ticking = false
    let viewportWidth = window.innerWidth
    let viewportHeight = window.innerHeight
    let previousTime = performance.now()
    let pointerX = -10000
    let pointerY = -10000
    let failed = false
    let measureFrame = 0
    let drawingWidth = 0
    let drawingHeight = 0
    let drawingPixelRatio = 0
    const preparation = createHomePreparationQueue(controller.signal)
    const rasterPreparation = createHomeGalleryPreparationQueue(controller.signal)
    const deformation = createHomeGalleryScrollDeformation()
    const scroll = createScrollReader(scrollSource)
    let previousPreparationScroll = scroll()
    let preparationDirection = 1
    const readyFrames = new Set<GalleryFrame>()
    const preparedFrames = new Set<GalleryFrame>()
    const targetFrames = new Set(frames.filter((frame) => frame.node.hasAttribute('data-home-gallery-critical')))
    const publishGalleryProgress = () => {
      if (targetFrames.size === 0) {
        canvas.dataset.homeGalleryPrepared = '0/0'
        loadProgress?.galleryPrepared(1)
        return
      }
      const count = [...preparedFrames].filter((frame) => targetFrames.has(frame)).length
      canvas.dataset.homeGalleryPrepared = `${count}/${targetFrames.size}`
      loadProgress?.galleryPrepared(count / targetFrames.size)
    }
    const layoutTop = (node: HTMLElement) => {
      let top = 0
      let current: HTMLElement | null = node
      while (current) {
        top += current.offsetTop
        current = current.offsetParent as HTMLElement | null
      }
      return top
    }

    const preparationPriority = (frame: GalleryFrame) => {
      const position = scroll()
      const pinned = frame.readTop !== undefined && frame.scrollTravel !== undefined
      const stickyOffset = pinned
        ? getHomeGalleryStickyOffset({ scrollY: position, frameTop: frame.readTop!, viewportHeight, scrollTravel: frame.scrollTravel! })
        : 0
      return getHomeGalleryPreparationPriority(frame.top - position + stickyOffset, frame.height, viewportHeight, preparationDirection)
    }

    function releaseCloth(frame: GalleryFrame) {
      frame.cloth?.dispose()
      frame.clothTexture?.dispose()
      frame.cloth = undefined
      frame.clothTexture = undefined
      if (frame.uniforms && blankCloth) {
        frame.uniforms.uClothOn.value = 0
        frame.uniforms.uCloth.value = blankCloth
      }
    }

    function restoreDom() {
      for (const frame of frames) {
        frame.media.style.removeProperty('opacity')
        frame.media.style.removeProperty('visibility')
        frame.presented = false
        frame.node.style.removeProperty('transform')
        frame.node.removeAttribute('data-home-gallery-gl')
        frame.node.closest<HTMLElement>('[data-home-case-frame]')?.style.removeProperty('transform')
      }
      canvas!.style.opacity = '0'
    }

    function fallback(reason: unknown = 'unknown') {
      failed = true
      controller.abort()
      canvas!.dataset.homeGalleryState = 'fallback'
      canvas!.dataset.homeGalleryFailure =
        reason instanceof Error
          ? `${reason.name}: ${reason.message}`
          : reason instanceof WebGLContextEvent && reason.statusMessage
            ? reason.statusMessage
            : String(reason)
      gsap.ticker.remove(tick)
      ticking = false
      restoreDom()
      loadProgress?.galleryPrepared(1)
    }

    function measure() {
      if (controller.signal.aborted) return
      viewportWidth = window.innerWidth
      viewportHeight = window.innerHeight
      for (const frame of frames) frame.node.style.removeProperty('transform')
      for (const frame of frames) {
        const mobileInactive = frame.node.dataset.mobileActive === 'false' && !desktop.matches
        frame.displayed = !mobileInactive && getComputedStyle(frame.node).display !== 'none'
        let rect = frame.media.getBoundingClientRect()
        if (!frame.displayed) {
          // Mobile carousel siblings use display:none. Measure their real CSS geometry without
          // painting them so their KTR textures can be prepared before the user switches views.
          const display = frame.node.style.display
          frame.node.style.display = 'block'
          rect = frame.media.getBoundingClientRect()
          frame.node.style.display = display
        }
        const track = frame.node.closest<HTMLElement>('[data-home-case-card]')
        const sticky = frame.node.closest<HTMLElement>('[data-home-gallery-sticky]')
        if (track && sticky) {
          frame.readTop = layoutTop(track)
          frame.scrollTravel = Math.max(0, track.offsetHeight - sticky.offsetHeight)
          frame.top = frame.readTop + rect.top - sticky.getBoundingClientRect().top
        } else {
          frame.top = rect.top + window.scrollY
        }
        frame.left = rect.left
        frame.width = rect.width
        frame.height = rect.height
      }
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
      if (renderer && (drawingWidth !== viewportWidth || drawingHeight !== viewportHeight || drawingPixelRatio !== pixelRatio)) {
        renderer.setDrawingBufferSize(viewportWidth, viewportHeight, pixelRatio)
        drawingWidth = viewportWidth
        drawingHeight = viewportHeight
        drawingPixelRatio = pixelRatio
      }
    }

    function requestMeasure() {
      if (controller.signal.aborted) return
      cancelAnimationFrame(measureFrame)
      measureFrame = requestAnimationFrame(measure)
    }

    function createMaterial(uniforms: HomeGalleryShaderUniforms) {
      return new RawShaderMaterial({
        uniforms,
        vertexShader: homeGalleryVertexShader,
        fragmentShader: homeGalleryFragmentShader,
        glslVersion: GLSL3,
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        toneMapped: false
      })
    }

    function prepareTexture(frame: GalleryFrame) {
      const preview = frame.media.querySelector<HTMLElement>('[data-ktr-preview-route]')
      if (preview?.dataset.homeGalleryTemplateError) {
        frame.failed = true
        frame.node.dataset.homeGalleryTextureState = 'template-failed'
        preparedFrames.add(frame)
        publishGalleryProgress()
        return
      }
      const templateHeight = Number(preview?.dataset.homeGalleryTemplateHeight)
      if (frame.pending || frame.texture || frame.failed || frame.width <= 0 || templateHeight <= 0) return
      if (!readyFrames.has(frame)) return
      if (!ticking || !renderer || !scene || !geometry || !blankCloth || !canPrepareHomeGallery(loadProgress)) return
      const templateDocument = preview?.querySelector('iframe')?.contentDocument
      const templateRoot = templateDocument?.querySelector<HTMLElement>('#container > :first-child')
      const stylesheetUrl = templateDocument?.querySelector<HTMLLinkElement>('link[rel="stylesheet"]')?.href
      if (!templateRoot || !stylesheetUrl) return
      frame.pending = true
      frame.node.dataset.homeGalleryTextureState = 'preparing'
      delete frame.node.dataset.homeGalleryTextureError
      const rasterKey = `${frames.indexOf(frame)}:${frame.route}:${Math.round(frame.width)}:${templateHeight}`
      const scheduleRaster = (task: () => Promise<HTMLCanvasElement>) =>
        rasterPreparation.enqueue(rasterKey, () => preparationPriority(frame), task)
      void prepareHomeGalleryWithRetry(controller.signal, async () => {
        const bitmap = await createKtrTemplateCanvas(
          frame.route,
          frame.ratio,
          frame.width,
          controller.signal,
          templateRoot,
          stylesheetUrl,
          'dark',
          templateHeight,
          scheduleRaster
        )
        const texture = new CanvasTexture(bitmap)
        texture.colorSpace = NoColorSpace
        texture.premultiplyAlpha = false
        texture.anisotropy = Math.min(4, renderer!.capabilities.getMaxAnisotropy())
        try {
          // Upload while the frame is still ahead of the viewport, separate from SVG decode.
          await preparation.enqueue(async () => {
            renderer!.initTexture(texture)
            await waitForHomeGpu(renderer!.getContext() as WebGL2RenderingContext, controller.signal)
          })
          controller.signal.throwIfAborted()
          return { bitmap, texture }
        } catch (reason) {
          texture.dispose()
          bitmap.width = bitmap.height = 1
          throw reason
        }
      })
        .then(({ bitmap, texture }) => {
          if (controller.signal.aborted || failed || !scene || !geometry || !blankCloth || !renderer) {
            texture.dispose()
            bitmap.width = bitmap.height = 1
            return
          }
          const uniforms = createHomeGalleryShaderUniforms(texture, blankCloth)
          const scale = getHomeGalleryCoverScale(frame.ratio, bitmap.width / bitmap.height)
          uniforms.uScale.value = scale
          uniforms.uOffset.value[1] = (1 - scale[1]) / 2
          uniforms.uAlpha.value = 1
          const material = createMaterial(uniforms)
          const mesh = new Mesh(geometry, material)
          mesh.frustumCulled = false
          mesh.visible = false
          mesh.renderOrder = frames.indexOf(frame)
          Object.assign(frame, { texture, uniforms, material, mesh, pending: false })
          frame.node.dataset.homeGalleryTextureState = 'ready'
          scene.add(mesh)
          preparedFrames.add(frame)
          publishGalleryProgress()
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return
          frame.pending = false
          frame.failed = true
          frame.node.dataset.homeGalleryTextureState = 'failed'
          frame.node.dataset.homeGalleryTextureError = reason instanceof Error ? reason.message : String(reason)
          preparedFrames.add(frame)
          publishGalleryProgress()
        })
    }

    function onKtrReady(event: Event) {
      const target = event.target
      const frame = frames.find((candidate) => target instanceof Node && candidate.media.contains(target))
      if (!frame) return
      readyFrames.add(frame)
      prepareTexture(frame)
    }

    function watchGalleryTargets() {
      for (const frame of frames) {
        const preview = frame.media.querySelector<HTMLElement>('[data-ktr-preview-route]')
        if (!preview?.dataset.homeGalleryTemplateError && !(Number(preview?.dataset.homeGalleryTemplateHeight) > 0)) continue
        readyFrames.add(frame)
        prepareTexture(frame)
      }
      publishGalleryProgress()
    }

    function ensureCloth(frame: GalleryFrame) {
      if (frame.cloth || !frame.uniforms) return
      const active = frames.filter((candidate) => candidate.cloth)
      if (active.length >= 4) releaseCloth(active.sort((a, b) => a.lastHit - b.lastHit)[0]!)
      const cloth = createHomeGalleryCloth(frame.ratio)
      const texture = new DataTexture(cloth.data, cloth.cols, cloth.rows, RGBAFormat, FloatType)
      texture.internalFormat = 'RGBA16F'
      texture.minFilter = texture.magFilter = LinearFilter
      texture.generateMipmaps = false
      texture.flipY = false
      texture.needsUpdate = true
      frame.cloth = cloth
      frame.clothTexture = texture
      frame.uniforms.uCloth.value = texture
      frame.uniforms.uClothGrid.value = [cloth.cols, cloth.rows]
      frame.uniforms.uClothOn.value = 1
    }

    function tick() {
      if (failed || !renderer || !scene || !camera || document.hidden || controller.signal.aborted) return
      const now = performance.now()
      const dt = Math.min((now - previousTime) / 1000, 0.05)
      previousTime = now
      const position = scroll()
      if (Math.abs(position - previousPreparationScroll) > 0.5) {
        preparationDirection = position > previousPreparationScroll ? 1 : -1
        previousPreparationScroll = position
      }
      const state = deformation.step({ scrollY: position, deltaSeconds: dt, viewportHeight, plain: reduced.matches })
      let visible = false
      for (const frame of frames) {
        const pinned = frame.readTop !== undefined && frame.scrollTravel !== undefined
        const stickyOffset = pinned
          ? getHomeGalleryStickyOffset({ scrollY: position, frameTop: frame.readTop!, viewportHeight, scrollTravel: frame.scrollTravel! })
          : 0
        const rawTop = frame.top - position + stickyOffset
        // Every selected texture has already been prepared before the cover leaves.
        // Scrolling only updates uniforms; never initialise or rasterise from this loop.
        if (
          (!frame.displayed && !desktop.matches) ||
          frame.width <= 0 ||
          frame.height <= 0 ||
          rawTop > viewportHeight * 1.2 ||
          rawTop + frame.height < -viewportHeight * 0.5
        ) {
          if (frame.mesh) frame.mesh.visible = false
          releaseCloth(frame)
          continue
        }
        const uniforms = frame.uniforms
        if (!uniforms || !frame.mesh) continue
        const top = getHomeGalleryScreenTop({
          top: rawTop,
          height: frame.height,
          depth: frame.depth,
          viewportHeight,
          layered: desktop.matches,
          plain: reduced.matches || pinned
        })
        frame.screenTop = top
        frame.node.style.transform = `translate3d(0,${(top - rawTop).toFixed(2)}px,0)`
        frame.mesh.visible = top < viewportHeight * 1.5 && top + frame.height > -viewportHeight * 0.5
        if (!frame.mesh.visible) continue
        visible = true
        uniforms.uRect.value = [frame.left, top, frame.width, frame.height]
        uniforms.uFrame.value = [frame.width, frame.height]
        uniforms.uViewport.value = [viewportWidth, viewportHeight]
        uniforms.uCanvasH.value = viewportHeight
        uniforms.uTime.value = now / 1000
        uniforms.uCursor.value = [pointerX, pointerY]
        uniforms.uStretch.value = state.stretch
        uniforms.uActivity.value = state.speed
        uniforms.uFlowPhase.value = state.flowPhase
        uniforms.uAlpha.value = 1
        uniforms.uEffects.value = reduced.matches ? 0 : 1
        const scrollView = getHomeGalleryScrollView({
          scrollY: position,
          frameTop: frame.readTop ?? frame.top,
          frameHeight: frame.height,
          viewportHeight,
          scrollRange: 1 - uniforms.uScale.value[1],
          scrollTravel: frame.scrollTravel
        })
        const scrollRange = 1 - uniforms.uScale.value[1]
        const focusOffset = Number(frame.node.dataset.homeGalleryFocusOffset) || 0
        uniforms.uOffset.value[1] = combineHomeGalleryScrollOffset(scrollView.offsetY, -focusOffset * scrollRange, scrollRange)
        const u = (pointerX - frame.left) / frame.width
        const v = 1 - (pointerY - top) / frame.height
        const hit = !reduced.matches && u > 0 && u < 1 && v > 0 && v < 1 && !document.querySelector('dialog[open]')
        if (hit) {
          ensureCloth(frame)
          frame.lastHit = now
        }
        if (frame.cloth) {
          frame.cloth.setPointer(hit ? { u, v } : null)
          const energy = frame.cloth.step(dt)
          frame.clothTexture!.needsUpdate = true
          if (!hit && energy < 2e-5) releaseCloth(frame)
        }
      }
      if (visible) {
        try {
          renderer.render(scene, camera)
          if (failed) return
          if (renderer.getContext().isContextLost()) {
            fallback()
            return
          }
          // One successful draw is the handoff boundary. Do not crossfade the flat DOM
          // with a deforming mesh: they cannot align and create a translucent double.
          for (const frame of frames) {
            if (!frame.mesh?.visible || frame.presented) continue
            frame.media.style.visibility = 'hidden'
            // The iframe sets its own visibility, so opacity must also hide descendants.
            frame.media.style.opacity = '0'
            frame.node.closest<HTMLElement>('[data-home-case-frame]')?.style.removeProperty('transform')
            frame.node.setAttribute('data-home-gallery-gl', '')
            frame.node.dataset.homeGalleryTextureState = 'presented'
            frame.presented = true
          }
          canvas!.style.opacity = '1'
        } catch (reason) {
          fallback(reason)
        }
      } else {
        canvas!.style.opacity = '0'
      }
    }

    async function initialize() {
      if (initializing || ticking || failed || controller.signal.aborted) return
      initializing = true
      canvas!.dataset.homeGalleryState = 'starting'
      try {
        renderer = new WebGLRenderer({
          canvas: canvas!,
          alpha: true,
          antialias: true,
          premultipliedAlpha: true,
          powerPreference: 'high-performance'
        })
        renderer.setClearColor(0x000000, 0)
        renderer.toneMapping = NoToneMapping
        renderer.debug.onShaderError = () => fallback('shader compilation failed')
        scene = new Scene()
        camera = new Camera()
        geometry = new PlaneGeometry(1, 1, 24, 48)
        blankCloth = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType)
        blankCloth.needsUpdate = true
        measure()
        // Keep this material alive for the program cache. Every KTR mesh uses the
        // identical shader, so compilation and uniform discovery only happen here.
        warmMaterial = createMaterial(createHomeGalleryShaderUniforms(blankCloth, blankCloth))
        const warmMesh = new Mesh(geometry, warmMaterial)
        warmMesh.frustumCulled = false
        scene.add(warmMesh)
        await preparation.enqueue(async () => {
          if (renderer && scene && camera) await renderer.compileAsync(scene, camera)
        })
        await preparation.enqueue(async () => {
          warmTarget = new WebGLRenderTarget(1, 1)
          try {
            renderer!.setRenderTarget(warmTarget)
            renderer!.render(scene!, camera!)
          } finally {
            renderer!.setRenderTarget(null)
          }
          await waitForHomeGpu(renderer!.getContext() as WebGL2RenderingContext, controller.signal)
        })
        controller.signal.throwIfAborted()
        scene.remove(warmMesh)
        warmTarget?.dispose()
        warmTarget = undefined
        previousTime = performance.now()
        deformation.reset(scroll())
        previousPreparationScroll = scroll()
        canvas!.dataset.homeGalleryState = 'rendering'
        gsap.ticker.add(tick)
        ticking = true
        watchGalleryTargets()
      } catch (reason) {
        if (!controller.signal.aborted) fallback(reason)
      }
    }

    measure()
    const resize = new ResizeObserver(requestMeasure)
    for (const frame of frames) resize.observe(frame.media)
    const panelSelection = new MutationObserver(requestMeasure)
    panelSelection.observe(root, { subtree: true, attributes: true, attributeFilter: ['data-mobile-active'] })
    const prepareGallery = () => {
      if (!canPrepareHomeGallery(loadProgress)) return
      if (!ticking) void initialize()
      else watchGalleryTargets()
    }
    const unsubscribeLoad = loadProgress?.subscribe(prepareGallery)
    prepareGallery()
    if (!loadProgress) initializeTimer = Number(setTimeout(initialize, 0))
    const move = (event: PointerEvent) => {
      pointerX = event.clientX
      pointerY = event.clientY
    }
    const leave = () => {
      pointerX = pointerY = -10000
    }
    const contextLost = (event: Event) => {
      event.preventDefault()
      fallback(event)
    }
    root.addEventListener('pointermove', move, { passive: true })
    root.addEventListener('pointerleave', leave)
    root.addEventListener('home-ktr-ready', onKtrReady)
    window.addEventListener('home-gallery-layout-change', requestMeasure)
    canvas.addEventListener('webglcontextlost', contextLost)
    window.addEventListener('resize', requestMeasure)
    ScrollTrigger.addEventListener('refresh', requestMeasure)

    return () => {
      controller.abort()
      rasterPreparation.dispose()
      clearTimeout(initializeTimer)
      cancelAnimationFrame(measureFrame)
      resize.disconnect()
      panelSelection.disconnect()
      gsap.ticker.remove(tick)
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', leave)
      root.removeEventListener('home-ktr-ready', onKtrReady)
      window.removeEventListener('home-gallery-layout-change', requestMeasure)
      unsubscribeLoad?.()
      window.removeEventListener('resize', requestMeasure)
      ScrollTrigger.removeEventListener('refresh', requestMeasure)
      canvas.removeEventListener('webglcontextlost', contextLost)
      restoreDom()
      for (const frame of frames) {
        releaseCloth(frame)
        frame.texture?.dispose()
        if (frame.texture?.image instanceof HTMLCanvasElement) frame.texture.image.width = frame.texture.image.height = 1
        frame.material?.dispose()
      }
      geometry?.dispose()
      blankCloth?.dispose()
      warmMaterial?.dispose()
      warmTarget?.dispose()
      renderer?.dispose()
      renderer?.forceContextLoss()
    }
  }, [loadProgress, rootRef, scrollSource])

  return (
    <canvas
      ref={canvasRef}
      data-home-gallery-canvas
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[3] h-dvh w-full opacity-0"
    />
  )
}
