import { isGitLfsPointer } from './home-asset-integrity'
import homeAssetVersions from './home-asset-versions.json'
import { HOME_GROUND, HOME_GROUND_NORMAL_PARTS } from './home-ground'
import { getHomeReferenceIntroPose } from './home-reference-intro'
import { HOME_SKY } from './home-sky'

export const HOME_TEXTURE_DECODER_ASSETS = ['/home-world/basis/basis_transcoder.js', '/home-world/basis/basis_transcoder.wasm'] as const
const HOME_ASSET_CACHE_NAME = 'kkk-home-world-assets-v1'
const HOME_ASSET_CACHE_MAX_AGE = 30 * 24 * 60 * 60 * 1000
const HOME_ASSET_CACHE_TIMESTAMP_HEADER = 'x-kkk-cache-stored-at'
const LOADING_LOGO_MIN_SIZE = 188
const LOADING_LOGO_MAX_SIZE = 402
export const HOME_LOGO_ANTICIPATION_DURATION = 0.52
export const HOME_LOGO_3D_SHAKE_DURATION = 0.28
export const HOME_LOGO_HANDOFF_DURATION = HOME_LOGO_3D_SHAKE_DURATION
export const HOME_LOGO_SETTLE_DURATION = 0.12
export const HOME_LOGO_TRANSITION_SHAKE_DURATION = HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_HANDOFF_DURATION + HOME_LOGO_SETTLE_DURATION

/** Set before hydration so the browser never paints a refreshed homepage at its prior scroll offset. */
export const HOME_SCROLL_RESET_SCRIPT = `if (window.location.pathname === '/') { history.scrollRestoration = 'manual'; window.scrollTo(0, 0) }`

/** Also covers Next.js client navigation back into the homepage, without changing docs-page restoration. */
export function resetHomeScrollOnEntry(
  pathname: string,
  history: Pick<History, 'scrollRestoration'>,
  scrollTo: (x: number, y: number) => void
) {
  if (pathname !== '/') return () => {}
  history.scrollRestoration = 'manual'
  scrollTo(0, 0)
  return () => {
    history.scrollRestoration = 'auto'
  }
}

const HOME_INTRO_INTERACTIONS = {
  loading: { cursor: 'system', logoInteractive: false },
  anticipation: { cursor: 'hidden', logoInteractive: false },
  world: { cursor: 'hidden', logoInteractive: true },
  interactive: { cursor: 'custom', logoInteractive: true }
} as const

export type HomeCursorMode = (typeof HOME_INTRO_INTERACTIONS)[keyof typeof HOME_INTRO_INTERACTIONS]['cursor']

export const HOME_WORLD_ASSETS = [
  HOME_GROUND.color,
  HOME_GROUND.height,
  HOME_GROUND.roughness,
  HOME_GROUND.normal,
  '/home-world/ground-rocky-light.webp',
  '/home-world/blue-noise.webp',
  HOME_SKY.asset,
  HOME_SKY.hazeAsset,
  ...HOME_TEXTURE_DECODER_ASSETS
] as const

const homeAssetRequests = new Map<string, Promise<Blob>>()

interface HomeLoadSnapshot {
  progress: number
  ready: boolean
  fallback: boolean
}

interface HomeLogoEntranceLayout {
  logoSize: number
  launchY: number
  launchScale: number
}

/** Progress advances only for completed work; rendering owns the final readiness gate. */
export function createHomeLoadProgress({ waitForGallery = false, waitForContent = false } = {}) {
  let snapshot: HomeLoadSnapshot = { progress: 0, ready: false, fallback: false }
  let moduleReady = false
  let prepared = false
  let frameProgress = 0
  let logoEntranceProgress = 0
  let logoHandoffProgress = 0
  let logoTransitionShakeTime = 0
  let sceneRevealProgress = 0
  let logoEntranceLayout: HomeLogoEntranceLayout | undefined
  let logoEntranceRendered = false
  let drawingComplete = false
  let sceneFallback = false
  let galleryProgress = waitForGallery ? 0 : 1
  let contentPrepared = !waitForContent
  let interaction: (typeof HOME_INTRO_INTERACTIONS)[keyof typeof HOME_INTRO_INTERACTIONS] = HOME_INTRO_INTERACTIONS.loading
  const assets = new Map<string, { progress: number; decoded: boolean }>(
    HOME_WORLD_ASSETS.map((path) => [path, { progress: 0, decoded: false }])
  )
  const listeners = new Set<() => void>()
  const isSceneReady = () =>
    sceneFallback || (moduleReady && prepared && frameProgress === 1 && [...assets.values()].every((asset) => asset.decoded))
  const setInteractionPhase = (phase: keyof typeof HOME_INTRO_INTERACTIONS) => {
    const next = HOME_INTRO_INTERACTIONS[phase]
    if (interaction === next) return
    interaction = next
    for (const listener of listeners) listener()
  }

  const publish = () => {
    if (snapshot.ready) return
    const resources = [...assets.values()]
    const ready = isSceneReady() && galleryProgress === 1 && contentPrepared
    const resourceProgress = resources.reduce((sum, asset) => sum + asset.progress, 0) / resources.length
    const progress = ready
      ? 1
      : Math.max(
          snapshot.progress,
          Math.min(
            0.99,
            (Number(moduleReady) * 0.08 + resourceProgress * 0.76 + Number(prepared) * 0.06 + frameProgress * 0.1) *
              (waitForGallery ? 0.85 : 1) +
              (waitForGallery ? galleryProgress * 0.15 : 0)
          )
        )
    if (progress === snapshot.progress && ready === snapshot.ready && sceneFallback === snapshot.fallback) return
    snapshot = { progress, ready, fallback: sceneFallback }
    for (const listener of listeners) listener()
  }

  return {
    getSnapshot: () => snapshot,
    isSceneReady,
    getInteractionSnapshot: () => interaction,
    setInteractionPhase,
    getLogoEntranceProgress: () => logoEntranceProgress,
    getLogoHandoffProgress: () => logoHandoffProgress,
    getLogoTransitionShakeTime: () => logoTransitionShakeTime,
    getSceneRevealProgress: () => sceneRevealProgress,
    getLogoEntranceLayout: () => logoEntranceLayout,
    isLogoEntranceRendered: () => logoEntranceRendered,
    isDrawingComplete: () => drawingComplete,
    finishDrawing() {
      if (drawingComplete) return
      drawingComplete = true
      for (const listener of listeners) listener()
    },
    beginLogoEntrance(layout: HomeLogoEntranceLayout) {
      interaction = HOME_INTRO_INTERACTIONS.loading
      logoEntranceLayout = layout
      logoEntranceProgress = 0
      logoHandoffProgress = 0
      logoTransitionShakeTime = 0
      sceneRevealProgress = 0
      logoEntranceRendered = false
      for (const listener of listeners) listener()
    },
    markLogoEntranceRendered() {
      if (logoEntranceLayout) logoEntranceRendered = true
    },
    setLogoEntranceProgress(progress: number) {
      logoEntranceProgress = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
    },
    setLogoHandoffProgress(progress: number) {
      logoHandoffProgress = getHomeLogoHandoffOpacities(progress).solid
    },
    setLogoTransitionShakeTime(time: number) {
      logoTransitionShakeTime = Math.min(HOME_LOGO_TRANSITION_SHAKE_DURATION, Math.max(0, Number.isFinite(time) ? time : 0))
    },
    setSceneRevealProgress(progress: number) {
      sceneRevealProgress = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    moduleReady() {
      moduleReady = true
      publish()
    },
    assetProgress(path: string, loaded: number, total: number | null) {
      const asset = assets.get(path)
      if (!asset || !total || total <= 0 || !Number.isFinite(loaded)) return
      // Downloaded bytes are not decoded pixels: reserve the last 4% for TextureLoader.
      asset.progress = Math.max(asset.progress, Math.min(0.96, Math.max(0, loaded / total) * 0.96))
      publish()
    },
    assetReady(path: string) {
      const asset = assets.get(path)
      if (!asset) return
      asset.progress = 1
      asset.decoded = true
      publish()
    },
    scenePrepared() {
      prepared = true
      publish()
    },
    sceneFrame(progress: number) {
      frameProgress = Math.max(frameProgress, Math.min(1, Math.max(0, progress)))
      publish()
    },
    galleryPrepared(progress: number) {
      if (!Number.isFinite(progress)) return
      galleryProgress = Math.max(galleryProgress, Math.min(1, Math.max(0, progress)))
      publish()
    },
    contentPrepared() {
      contentPrepared = true
      publish()
    },
    fallbackReady() {
      sceneFallback = true
      publish()
    }
  }
}

export type HomeLoadProgress = ReturnType<typeof createHomeLoadProgress>

/** Keep the SVG outline and solid 3D mark at complementary opacity through their hand-off. */
export function getHomeLogoHandoffOpacities(progress: number) {
  const solid = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  return { outline: 1 - solid, solid }
}

/** Start the 3D flight while both marks are still fading and sharing the same shake. */
export function getHomeLogoHandoffSchedule({
  shakeDuration,
  worldStart,
  handoffDuration,
  interactiveDuration
}: {
  shakeDuration: number
  worldStart: number
  handoffDuration: number
  interactiveDuration: number
}) {
  const handoffEnd = worldStart + handoffDuration
  return {
    fillStart: shakeDuration,
    fillEnd: handoffEnd,
    handoffStart: worldStart,
    flightStart: worldStart,
    interactiveAt: Math.max(handoffEnd, worldStart + interactiveDuration)
  }
}

/** Keep a dropped main-thread frame from consuming most of the visible logo hand-off at once. */
export function advanceHomeRevealTime(current: number, elapsedMs: number, duration: number) {
  const end = Math.max(0, Number.isFinite(duration) ? duration : 0)
  const time = Math.min(end, Math.max(0, Number.isFinite(current) ? current : 0))
  const elapsed = Math.min(32, Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0))
  return Math.min(end, time + elapsed / 1000)
}

/** Keep expensive Three.js initialization outside the 2D loading storyboard. */
export function canLoadHomeSceneModules(progress: HomeLoadProgress | undefined) {
  return !progress || progress.isDrawingComplete()
}

/** Keep gallery WebGL compilation and expensive KTR rasterisation out of the loading storyboard. */
export function canPrepareHomeGallery(progress: HomeLoadProgress | undefined) {
  return !progress || progress.isDrawingComplete()
}

/** Downloads and decoding can run during the drawings; large GPU transfers must wait until they settle. */
export async function waitForHomeDrawing(progress: HomeLoadProgress | undefined, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!progress || progress.isDrawingComplete()) return
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      unsubscribe()
      signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(signal.reason)
    }
    const unsubscribe = progress.subscribe(() => {
      if (!progress.isDrawingComplete()) return
      cleanup()
      resolve()
    })
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** The covered scene needs two stable frames and one matching logo frame, not a continuous render loop. */
export function shouldRenderHomeScene(progress: HomeLoadProgress | undefined, prepared: boolean) {
  if (!progress || progress.getInteractionSnapshot().logoInteractive) return true
  if (!progress.isDrawingComplete()) return false
  return !prepared || (progress.getLogoEntranceLayout() !== undefined && !progress.isLogoEntranceRendered())
}

/** Prepare and render the hidden logo before starting any visible anticipation. Never wait mid-flight. */
export function createHomeLoadingHandoff() {
  let prepared = false
  let playing = false
  return {
    advance(storyComplete: boolean, ready: boolean, rendered: boolean, fallback = false) {
      if (playing) return 'playing'
      if (!storyComplete || !ready) return 'loading'
      if (fallback) {
        playing = true
        return 'start'
      }
      if (!prepared) {
        prepared = true
        return 'prepare'
      }
      if (!rendered) return 'waiting'
      playing = true
      return 'start'
    }
  }
}

export const getHomeLoadingPercentage = (progress: number, switching: boolean) =>
  switching ? 100 : Math.min(99, Math.max(0, Math.floor((Number.isFinite(progress) ? progress : 0) * 100)))

/** Keep the displayed counter monotonic when a settled hand-off receives another storyboard sample. */
export const getNextHomeLoadingPercentage = (progress: number, switching: boolean, displayed: number) =>
  Math.max(displayed, getHomeLoadingPercentage(progress, switching))

/** Keep the shared shake strong through the 2D/3D crossfade, then ease it out after the solid mark takes over. */
export function getHomeLogoTransitionShake(time: number) {
  const duration = HOME_LOGO_TRANSITION_SHAKE_DURATION
  const t = Math.min(duration, Math.max(0, Number.isFinite(time) ? time : 0))
  if (t === 0 || t === duration) return { x: 0, y: 0, rotation: 0, scale: 1 }
  const buildTime = Math.min(t, HOME_LOGO_ANTICIPATION_DURATION)
  const build = buildTime / HOME_LOGO_ANTICIPATION_DURATION
  const handoffEnd = HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_HANDOFF_DURATION
  const amount = build ** 5 * (1 - smootherStep(handoffEnd, duration, t))
  const phase =
    Math.PI *
    2 *
    (2 * buildTime + (13 * buildTime ** 2) / (2 * HOME_LOGO_ANTICIPATION_DURATION) + 15 * Math.max(0, t - HOME_LOGO_ANTICIPATION_DURATION))
  return {
    x: 0.05 * amount * Math.sin(phase),
    y: 0.035 * amount * Math.sin(phase * 1.37 + 1.7),
    rotation: 2 * amount * Math.sin(phase * 0.83 + 0.4),
    scale: 1 + 0.06 * amount
  }
}

/** Keep the drawn 2D mark deliberately larger than its scene counterpart until flight starts. */
export const getHomeLoadingLogoSize = (viewportWidth: number) =>
  Math.max(LOADING_LOGO_MIN_SIZE, Math.min(LOADING_LOGO_MAX_SIZE, Math.max(0, viewportWidth) * 0.236))

interface HomeAssetFetchOptions {
  signal: AbortSignal
  onProgress: (loaded: number, total: number | null) => void
}

class GitLfsPointerError extends Error {
  constructor(path: string) {
    super(`Scene asset is a Git LFS pointer instead of binary data: ${path}. Enable Git LFS in the Vercel project and redeploy.`)
    this.name = 'GitLfsPointerError'
  }
}

async function getHomeAssetPersistentCache() {
  if (typeof caches === 'undefined') return undefined
  return caches.open(HOME_ASSET_CACHE_NAME).catch(() => undefined)
}

function getHomeAssetCacheKey(path: string) {
  const version = (homeAssetVersions as Record<string, string>)[path]
  const versionedPath = version ? `${path}?v=${version}` : path
  return typeof location === 'undefined' ? versionedPath : new URL(versionedPath, location.origin).href
}

async function readHomeAssetResponse(path: string, response: Response, { signal, onProgress }: HomeAssetFetchOptions): Promise<Blob> {
  if (!response.ok) throw new Error(`Scene asset ${response.status}: ${path}`)
  signal.throwIfAborted()
  const contentLength = Number(response.headers.get('content-length'))
  const total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null
  onProgress(0, total)
  signal.throwIfAborted()
  if (!response.body) {
    const blob = await response.blob()
    signal.throwIfAborted()
    onProgress(blob.size, total)
    if (isGitLfsPointer(await blob.slice(0, 128).text())) throw new GitLfsPointerError(path)
    return blob
  }

  const reader = response.body.getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  let loaded = 0
  try {
    while (true) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      parts.push(value)
      loaded += value.byteLength
      onProgress(loaded, total)
    }
    const blob = new Blob(parts, { type: response.headers.get('content-type') || 'application/octet-stream' })
    if (isGitLfsPointer(await blob.slice(0, 128).text())) throw new GitLfsPointerError(path)
    return blob
  } finally {
    if (signal.aborted) await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function downloadHomeAsset(path: string, options: HomeAssetFetchOptions): Promise<Blob> {
  options.signal.throwIfAborted()
  const cache = await getHomeAssetPersistentCache()
  const cacheKey = getHomeAssetCacheKey(path)
  let reloadNetworkCache = false
  if (cache) {
    try {
      const cached = await cache.match(cacheKey)
      if (cached) {
        const cachedAt = Number(cached.headers.get(HOME_ASSET_CACHE_TIMESTAMP_HEADER))
        if (Number.isFinite(cachedAt) && Date.now() - cachedAt < HOME_ASSET_CACHE_MAX_AGE) {
          try {
            return await readHomeAssetResponse(path, cached, options)
          } catch {
            options.signal.throwIfAborted()
            // A bad or obsolete disk entry must not keep the scene broken on later visits.
          }
        }
        await cache.delete(cacheKey).catch(() => false)
        reloadNetworkCache = true
      }
    } catch {
      // Private browsing and storage-quota failures should fall back to the normal HTTP cache.
    }
  }

  options.signal.throwIfAborted()
  const request = (reload: boolean) => fetch(cacheKey, { signal: options.signal, ...(reload && { cache: 'reload' as const }) })
  let blob: Blob
  try {
    blob = await readHomeAssetResponse(path, await request(reloadNetworkCache), options)
  } catch (error) {
    if (!(error instanceof GitLfsPointerError) || reloadNetworkCache) throw error
    // A previous deployment may have cached a 133-byte LFS pointer with immutable headers.
    blob = await readHomeAssetResponse(path, await request(true), options)
  }

  options.signal.throwIfAborted()
  if (cache) {
    try {
      await cache.put(
        cacheKey,
        new Response(blob, {
          headers: {
            'content-type': blob.type || 'application/octet-stream',
            'content-length': String(blob.size),
            [HOME_ASSET_CACHE_TIMESTAMP_HEADER]: String(Date.now())
          }
        })
      )
    } catch {
      // CacheStorage may reject large entries or be unavailable; the downloaded asset still works.
    }
  }
  return blob
}

function getHomeAssetRequest(path: string, options: HomeAssetFetchOptions) {
  const existing = homeAssetRequests.get(path)
  if (existing) return existing

  const pending = downloadHomeAsset(path, options)
  homeAssetRequests.set(path, pending)
  void pending.catch(() => {
    if (homeAssetRequests.get(path) === pending) homeAssetRequests.delete(path)
  })
  return pending
}

/** Let the later texture decoder consume bytes fetched while the opening logo is being drawn. */
export function preloadHomeAsset(path: string, options: HomeAssetFetchOptions) {
  return getHomeAssetRequest(path, options)
}

/** TextureLoader cannot report byte progress. Fetch once, then decode the resulting local blob. */
export async function fetchHomeAsset(path: string, options: HomeAssetFetchOptions): Promise<Blob> {
  const pending = getHomeAssetRequest(path, options)
  try {
    const blob = await pending
    if (homeAssetRequests.get(path) === pending) homeAssetRequests.delete(path)
    options.signal.throwIfAborted()
    return blob
  } catch (error) {
    if (homeAssetRequests.get(path) === pending) homeAssetRequests.delete(path)
    throw error
  }
}

/** Drop fetched blobs when the homepage is left before WebGL gets a chance to consume them. */
export function clearHomeAssetRequestCache() {
  homeAssetRequests.clear()
}

/** Fetch all world bytes early; decoding and GPU uploads remain controlled by the scene preparation queues. */
export async function preloadHomeWorldAssets(progress: HomeLoadProgress | undefined, signal: AbortSignal) {
  signal.throwIfAborted()
  const normalPartProgress = HOME_GROUND_NORMAL_PARTS.map(() => 0)
  const normalPartsBytes = HOME_GROUND_NORMAL_PARTS.reduce((sum, part) => sum + part.bytes, 0)
  const tasks = [
    ...HOME_WORLD_ASSETS.filter((path) => path !== HOME_GROUND.normal).map(
      (path) => () => preloadHomeAsset(path, { signal, onProgress: (loaded, total) => progress?.assetProgress(path, loaded, total) })
    ),
    ...HOME_GROUND_NORMAL_PARTS.map(
      (part, index) => () =>
        preloadHomeAsset(part.asset, {
          signal,
          onProgress(loaded) {
            normalPartProgress[index] = Math.min(part.bytes, Math.max(normalPartProgress[index]!, loaded))
            progress?.assetProgress(
              HOME_GROUND.normal,
              normalPartProgress.reduce((sum, bytes) => sum + bytes, 0),
              normalPartsBytes
            )
          }
        })
    )
  ]

  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      signal.throwIfAborted()
      const task = tasks[next++]!
      try {
        await task()
      } catch {
        // Let the texture loader retry failed requests once it begins decoding the scene.
        signal.throwIfAborted()
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(8, tasks.length) }, worker))
  signal.throwIfAborted()
}

/** Large cache entries are often discarded by Chromium. Reassemble identical KTX bytes from small immutable entries. */
export async function fetchHomeAssetChunks(chunks: readonly { asset: string; bytes: number }[], options: HomeAssetFetchOptions) {
  const lifetime = new AbortController()
  const signal = AbortSignal.any([options.signal, lifetime.signal])
  signal.throwIfAborted()
  const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0)
  const progress = chunks.map(() => 0)
  const blobs: Blob[] = new Array(chunks.length)
  let next = 0
  const download = async () => {
    while (next < chunks.length) {
      signal.throwIfAborted()
      const index = next++
      const chunk = chunks[index]!
      const blob = await fetchHomeAsset(chunk.asset, {
        signal,
        onProgress: (loaded) => {
          if (signal.aborted) return
          progress[index] = Math.min(chunk.bytes, loaded)
          options.onProgress(
            progress.reduce((sum, bytes) => sum + bytes, 0),
            total
          )
        }
      })
      if (blob.size !== chunk.bytes) throw new Error(`Incomplete scene asset chunk: ${chunk.asset}`)
      blobs[index] = blob
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(4, chunks.length) }, download))
    signal.throwIfAborted()
    return new Blob(blobs, { type: 'image/ktx2' })
  } finally {
    lifetime.abort()
  }
}

/** 2D logo flight vector measured from the viewport centre to the live 3D hit-target bounds. */
export function getHomeLogoFlightTarget(
  viewportWidth: number,
  viewportHeight: number,
  logoSize: number,
  target: { left: number; top: number; width: number; height: number }
) {
  return {
    x: target.left + target.width / 2 - viewportWidth / 2,
    y: target.top + target.height / 2 - viewportHeight / 2,
    scale: Math.max(target.width, target.height) / Math.max(1, logoSize)
  }
}

const smoothStep = (start: number, end: number, progress: number) => {
  const value = Math.min(1, Math.max(0, (progress - start) / (end - start)))
  return value * value * (3 - 2 * value)
}

const smootherStep = (start: number, end: number, progress: number) => {
  const value = Math.min(1, Math.max(0, (progress - start) / (end - start)))
  return value ** 3 * (value * (value * 6 - 15) + 10)
}

/** Let the 3D logo flare before ambient sky and terrain rise out of the dark. */
export const getHomeSceneRevealProgress = (progress: number) => smoothStep(0, 0.5, progress)

/** Match the calibrated 2D stroke at the cut, then gradually reveal the 3D material and its real bloom. */
export const getHomeLogoEntranceIgnition = (progress: number) => smoothStep(0, 0.14, progress)

/** The arriving mark ignites first; its peak becomes a real diffuse terrain light and bloom source. */
export const getHomeLogoEntranceGlow = (progress: number) => smoothStep(0, 0.14, progress) * (1 - smoothStep(0.24, 0.98, progress))

/** Apply one shared entrance value to the 2D loader pose and the matching 3D scene pose. */
export function getHomeLogoFlightPose(progress: number, target: { x: number; y: number; scale: number }, launch = { y: 0, scale: 1 }) {
  const amount = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  if (amount === 1) return { ...target }
  const reference = getHomeReferenceIntroPose(amount)
  const x = target.x * amount
  const y = target.y + (launch.y - target.y) * (reference.y / -1.5005)
  const shrink = Math.min(1, Math.max(0, (reference.scale - 0.2823) / (1 - 0.2823)))
  return {
    x: x === 0 ? 0 : x,
    y: y === 0 ? 0 : y,
    scale: launch.scale + (target.scale - launch.scale) * shrink
  }
}

export const getHomeRevealTime = (startedAt: number, now: number, duration: number) =>
  Math.min(duration, Math.max(0, (now - startedAt) / 1000))

/** Hide only the scrollbar, not scrolling; restore the document's own setting when leaving home. */
export function hideHomeScrollbar(style: Pick<CSSStyleDeclaration, 'scrollbarWidth'>) {
  const previous = style.scrollbarWidth
  style.scrollbarWidth = 'none'
  return () => {
    style.scrollbarWidth = previous
  }
}
