import { afterEach, describe, expect, it, vi } from 'vitest'

import { HOME_GROUND, HOME_GROUND_NORMAL_PARTS } from '../lib/home-ground'
import {
  createHomeLoadProgress,
  createHomeLoadingHandoff,
  HOME_LOGO_HANDOFF_DURATION,
  HOME_LOGO_ANTICIPATION_DURATION,
  HOME_LOGO_3D_SHAKE_DURATION,
  HOME_LOGO_SETTLE_DURATION,
  HOME_LOGO_TRANSITION_SHAKE_DURATION,
  fetchHomeAsset,
  fetchHomeAssetChunks,
  canPrepareHomeGallery,
  clearHomeAssetRequestCache,
  canLoadHomeSceneModules,
  getHomeLogoEntranceIgnition,
  getHomeLogoEntranceGlow,
  getHomeLogoHandoffOpacities,
  getHomeLogoHandoffSchedule,
  getHomeLogoTransitionShake,
  getHomeLogoFlightTarget,
  getHomeLogoFlightPose,
  getHomeLoadingLogoSize,
  getHomeLoadingPercentage,
  getNextHomeLoadingPercentage,
  advanceHomeRevealTime,
  getHomeSceneRevealProgress,
  getHomeRevealTime,
  hideHomeScrollbar,
  shouldRenderHomeScene,
  preloadHomeWorldAssets,
  waitForHomeDrawing,
  HOME_WORLD_ASSETS
} from '../lib/home-loading'
import { getHomeReferenceIntroPose, HOME_REFERENCE_INTRO_DURATION } from '../lib/home-reference-intro'
import { createScrollLock } from '../lib/scroll-lock'

afterEach(() => {
  clearHomeAssetRequestCache()
  vi.unstubAllGlobals()
})

describe('homepage loading readiness', () => {
  it('keeps the heavy WebGL scene modules unloaded until the 2D drawing finishes', () => {
    const load = createHomeLoadProgress()
    load.moduleReady()
    load.assetProgress(HOME_WORLD_ASSETS[0]!, 100, 100)

    expect(canLoadHomeSceneModules(load)).toBe(false)
    expect(load.getSnapshot().progress).toBeGreaterThan(0)

    load.finishDrawing()
    expect(canLoadHomeSceneModules(load)).toBe(true)
  })

  it('does not release interaction until the content motion has been prepared alongside the gallery', () => {
    const load = createHomeLoadProgress({ waitForGallery: true, waitForContent: true })
    load.moduleReady()
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    load.scenePrepared()
    load.sceneFrame(1)
    load.galleryPrepared(1)
    expect(load.isSceneReady()).toBe(true)
    expect(load.getSnapshot().ready).toBe(false)
    load.contentPrepared()
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: false })
  })

  it('also prepares content motion before revealing a fallback world', () => {
    const load = createHomeLoadProgress({ waitForGallery: true, waitForContent: true })
    load.fallbackReady()
    load.galleryPrepared(1)
    expect(load.getSnapshot().ready).toBe(false)
    load.contentPrepared()
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: true })
  })

  it('prepares the gallery alongside unfinished world assets once the drawing has settled, without releasing the cover', () => {
    const load = createHomeLoadProgress({ waitForGallery: true })
    expect(canPrepareHomeGallery(load)).toBe(false)
    load.finishDrawing()
    expect(load.isSceneReady()).toBe(false)
    expect(canPrepareHomeGallery(load)).toBe(true)
    load.galleryPrepared(1)
    expect(load.getSnapshot().ready).toBe(false)
  })

  it('keeps the loading cover until gallery rasterisation and GPU uploads have also completed', () => {
    const load = createHomeLoadProgress({ waitForGallery: true })
    load.moduleReady()
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    load.scenePrepared()
    load.sceneFrame(1)
    expect(load.getSnapshot().ready).toBe(false)
    const before = load.getSnapshot().progress
    load.galleryPrepared(0.5)
    expect(load.getSnapshot().progress).toBeGreaterThan(before)
    expect(load.getSnapshot().ready).toBe(false)
    const partial = load.getSnapshot().progress
    load.galleryPrepared(0.25)
    expect(load.getSnapshot().progress).toBe(partial)
    load.galleryPrepared(1)
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: false })
  })

  it('allows the native gallery fallback to finish the gallery preparation gate', () => {
    const load = createHomeLoadProgress({ waitForGallery: true })
    load.galleryPrepared(1)
    expect(load.getSnapshot().ready).toBe(false)
    load.moduleReady()
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    load.scenePrepared()
    load.sceneFrame(1)
    expect(load.getSnapshot().ready).toBe(true)
  })

  it('prepares the gallery even when the 3D world has fallen back', () => {
    const load = createHomeLoadProgress({ waitForGallery: true })
    load.fallbackReady()
    expect(load.isSceneReady()).toBe(true)
    expect(load.getSnapshot().ready).toBe(false)
    load.galleryPrepared(1)
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: true })
  })

  it('reports real resource work and keeps the cover until every decoded texture and stable frame are ready', () => {
    const load = createHomeLoadProgress()
    expect(load.getSnapshot()).toEqual({ progress: 0, ready: false, fallback: false })
    load.moduleReady()
    const moduleProgress = load.getSnapshot().progress
    load.assetProgress(HOME_WORLD_ASSETS[0], 200, 1000)
    const partialProgress = load.getSnapshot().progress
    expect(partialProgress).toBeGreaterThan(moduleProgress)
    load.assetProgress(HOME_WORLD_ASSETS[0], 800, 1000)
    expect(load.getSnapshot().progress).toBeGreaterThan(partialProgress)

    // A renderer callback alone cannot dismiss a cover while resources are still missing.
    load.sceneFrame(1)
    load.scenePrepared()
    expect(load.getSnapshot().ready).toBe(false)
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: false })
  })

  it('does not turn completed downloads into 100% before decoding and rendering', () => {
    const load = createHomeLoadProgress()
    load.moduleReady()
    for (const path of HOME_WORLD_ASSETS) load.assetProgress(path, 100, 100)
    expect(load.getSnapshot().progress).toBeLessThan(0.9)
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    load.scenePrepared()
    load.sceneFrame(0.5)
    expect(load.getSnapshot().progress).toBeGreaterThan(0.9)
    expect(load.getSnapshot().ready).toBe(false)
    load.sceneFrame(1)
    expect(load.getSnapshot().ready).toBe(true)
  })

  it('keeps progress monotonic when size becomes known or parallel requests report out of order', () => {
    const load = createHomeLoadProgress()
    const values: number[] = []
    const unsubscribe = load.subscribe(() => values.push(load.getSnapshot().progress))
    load.assetProgress(HOME_WORLD_ASSETS[0], 500, null)
    expect(load.getSnapshot().progress).toBe(0)
    load.moduleReady()
    load.assetProgress(HOME_WORLD_ASSETS[1], 900, 1000)
    load.assetProgress(HOME_WORLD_ASSETS[1], 900, 2000)
    load.assetReady(HOME_WORLD_ASSETS[0])
    load.sceneFrame(0.4)
    load.sceneFrame(0.2)
    expect(values.every((value, index) => index === 0 || value >= values[index - 1]!)).toBe(true)
    unsubscribe()
    const before = values.length
    load.fallbackReady()
    expect(values).toHaveLength(before)
    expect(load.getSnapshot()).toEqual({ progress: 1, ready: true, fallback: true })
  })

  it('lets a rendered fallback complete even when a texture failed, ignoring late resource callbacks', () => {
    const load = createHomeLoadProgress()
    load.moduleReady()
    load.fallbackReady()
    const snapshot = load.getSnapshot()
    load.assetProgress(HOME_WORLD_ASSETS[0], 1, 1000)
    load.sceneFrame(0.1)
    expect(load.getSnapshot()).toBe(snapshot)
    expect(snapshot).toEqual({ progress: 1, ready: true, fallback: true })
  })

  it('shares a clamped logo entrance value with the prepared WebGL scene without publishing every frame to React', () => {
    const load = createHomeLoadProgress()
    const updates: number[] = []
    load.subscribe(() => updates.push(load.getSnapshot().progress))

    load.setLogoEntranceProgress(0.42)
    expect(load.getLogoEntranceProgress()).toBe(0.42)
    expect(updates).toEqual([])

    load.setLogoEntranceProgress(-1)
    expect(load.getLogoEntranceProgress()).toBe(0)
    load.setLogoEntranceProgress(1.4)
    expect(load.getLogoEntranceProgress()).toBe(1)
    load.setSceneRevealProgress(0.42)
    expect(load.getSceneRevealProgress()).toBe(0.42)
    load.setSceneRevealProgress(-1)
    expect(load.getSceneRevealProgress()).toBe(0)
    load.setSceneRevealProgress(1.4)
    expect(load.getSceneRevealProgress()).toBe(1)
  })
})

describe('real asset byte progress', () => {
  it('streams each response once and reports cumulative bytes before decoding', async () => {
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2]))
          controller.enqueue(new Uint8Array([3, 4, 5]))
          controller.close()
        }
      }),
      { headers: { 'content-length': '5', 'content-type': 'image/webp' } }
    )
    const fetch = vi.fn(async () => response)
    vi.stubGlobal('fetch', fetch)
    const progress: [number, number | null][] = []
    const signal = new AbortController().signal
    const blob = await fetchHomeAsset('/texture.webp', { signal, onProgress: (loaded, total) => progress.push([loaded, total]) })
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/texture.webp', { signal })
    expect(progress).toEqual([
      [0, 5],
      [2, 5],
      [5, 5]
    ])
    expect(blob.type).toBe('image/webp')
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([1, 2, 3, 4, 5])
  })

  it('reports bytes without guessing a percentage when Content-Length is absent', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1, 2, 3])))
    const values: [number, number | null][] = []
    await fetchHomeAsset('/unknown.webp', {
      signal: new AbortController().signal,
      onProgress: (loaded, total) => values.push([loaded, total])
    })
    expect(values).toEqual([
      [0, null],
      [3, null]
    ])
  })

  it('rejects an HTTP failure instead of reporting a texture as complete', async () => {
    vi.stubGlobal('fetch', async () => new Response('unavailable', { status: 503 }))
    const progress = vi.fn()
    await expect(fetchHomeAsset('/missing.webp', { signal: new AbortController().signal, onProgress: progress })).rejects.toThrow('503')
    expect(progress).not.toHaveBeenCalled()
  })

  it('bypasses an immutable Git LFS pointer response and fetches the actual asset', async () => {
    const signal = new AbortController().signal
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 3\n', {
          headers: { 'content-length': '73' }
        })
      )
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])))
    vi.stubGlobal('fetch', fetch)

    const blob = await fetchHomeAsset('/world/texture.avif', { signal, onProgress: () => {} })

    expect(fetch).toHaveBeenNthCalledWith(1, '/world/texture.avif', { signal })
    expect(fetch).toHaveBeenNthCalledWith(2, '/world/texture.avif', { signal, cache: 'reload' })
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([1, 2, 3])
  })

  it('stores valid scene asset bytes in CacheStorage and reuses them on the next load', async () => {
    const entries = new Map<string, Response>()
    const cache = {
      match: vi.fn(async (path: string) => entries.get(path)?.clone()),
      put: vi.fn(async (path: string, response: Response) => {
        entries.set(path, response.clone())
      }),
      delete: vi.fn(async (path: string) => entries.delete(path))
    }
    vi.stubGlobal('caches', { open: vi.fn(async () => cache) })
    const fetch = vi.fn(async () => new Response(new Uint8Array([4, 5, 6])))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal

    const first = await fetchHomeAsset('/world/normal-part.bin', { signal, onProgress: () => {} })
    const second = await fetchHomeAsset('/world/normal-part.bin', { signal, onProgress: () => {} })

    expect(fetch).toHaveBeenCalledOnce()
    expect(cache.put).toHaveBeenCalledOnce()
    expect([...new Uint8Array(await first.arrayBuffer())]).toEqual([4, 5, 6])
    expect([...new Uint8Array(await second.arrayBuffer())]).toEqual([4, 5, 6])
  })

  it('deletes a cached Git LFS pointer and reloads the corresponding asset', async () => {
    const path = '/world/texture.ktx2'
    const entries = new Map<string, Response>([
      [path, new Response('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 3\n')]
    ])
    const cache = {
      match: vi.fn(async (key: string) => entries.get(key)?.clone()),
      put: vi.fn(async (key: string, response: Response) => {
        entries.set(key, response.clone())
      }),
      delete: vi.fn(async (key: string) => entries.delete(key))
    }
    vi.stubGlobal('caches', { open: vi.fn(async () => cache) })
    const fetch = vi.fn(async (_path: string, _options: RequestInit) => new Response(new Uint8Array([7, 8, 9])))
    vi.stubGlobal('fetch', fetch)

    const blob = await fetchHomeAsset(path, { signal: new AbortController().signal, onProgress: () => {} })

    expect(cache.match).toHaveBeenCalledWith(path)
    expect(cache.delete).toHaveBeenCalledWith(path)
    expect(fetch).toHaveBeenCalledWith(path, { signal: expect.any(AbortSignal), cache: 'reload' })
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([7, 8, 9])
  })

  it('replaces disk entries older than 30 days using a fresh network response', async () => {
    const path = '/world/expired.bin'
    const expired = new Response(new Uint8Array([1]), {
      headers: { 'x-kkk-cache-stored-at': String(Date.now() - 31 * 24 * 60 * 60 * 1000) }
    })
    const cache = { match: vi.fn(async () => expired), delete: vi.fn(async () => true), put: vi.fn(async () => {}) }
    vi.stubGlobal('caches', { open: async () => cache })
    const fetch = vi.fn(async () => new Response(new Uint8Array([2])))
    vi.stubGlobal('fetch', fetch)
    const signal = new AbortController().signal

    const blob = await fetchHomeAsset(path, { signal, onProgress: () => {} })

    expect(cache.delete).toHaveBeenCalledWith(path)
    expect(fetch).toHaveBeenCalledExactlyOnceWith(path, { signal, cache: 'reload' })
    expect(cache.put).toHaveBeenCalledOnce()
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([2])
  })

  it('versions fixed resource URLs for both HTTP requests and persistent cache keys', async () => {
    const path = '/home-world/blue-noise.webp'
    const cache = { match: vi.fn(async (_key: string) => undefined), put: vi.fn(async () => {}) }
    vi.stubGlobal('caches', { open: async () => cache })
    const fetch = vi.fn(async () => new Response(new Uint8Array([1])))
    vi.stubGlobal('fetch', fetch)

    await fetchHomeAsset(path, { signal: new AbortController().signal, onProgress: () => {} })

    const versionedPath = cache.match.mock.calls[0]![0]
    expect(versionedPath).toMatch(/^\/home-world\/blue-noise\.webp\?v=[a-f0-9]{12}$/)
    expect(fetch).toHaveBeenCalledWith(versionedPath, { signal: expect.any(AbortSignal) })
    expect(cache.put).toHaveBeenCalledWith(versionedPath, expect.any(Response))
  })

  it('does not publish late bytes after the scene has been aborted', async () => {
    const abort = new AbortController()
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1, 2, 3])))
    const progress: number[] = []
    await expect(
      fetchHomeAsset('/cancelled.webp', {
        signal: abort.signal,
        onProgress: (loaded) => {
          progress.push(loaded)
          abort.abort()
        }
      })
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(progress).toEqual([0])
  })

  it('rejects a deployment that still serves LFS pointers after one reload without persisting them', async () => {
    const entries = new Map<string, Response>()
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (key: string) => entries.get(key)?.clone(),
        put: async (key: string, response: Response) => entries.set(key, response.clone())
      })
    })
    let attempts = 0
    vi.stubGlobal('fetch', async () => {
      attempts++
      return new Response('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 3\n')
    })

    await expect(fetchHomeAsset('/world/broken.ktx2', { signal: new AbortController().signal, onProgress: () => {} })).rejects.toThrow(
      'Git LFS pointer'
    )
    expect(attempts).toBe(2)
    expect(entries.size).toBe(0)
  })

  it('loads scene bytes when persistent storage is blocked or full', async () => {
    const signal = new AbortController().signal
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1, 2, 3])))
    vi.stubGlobal('caches', {
      open: async () => {
        throw new Error('Storage is blocked')
      }
    })
    const blocked = await fetchHomeAsset('/world/blocked.bin', { signal, onProgress: () => {} })
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async () => undefined,
        put: async () => {
          throw new Error('Quota exceeded')
        }
      })
    })
    const full = await fetchHomeAsset('/world/full.bin', { signal, onProgress: () => {} })

    expect([...new Uint8Array(await blocked.arrayBuffer())]).toEqual([1, 2, 3])
    expect([...new Uint8Array(await full.arrayBuffer())]).toEqual([1, 2, 3])
  })

  it('keeps a valid disk entry when leaving the page aborts its read', async () => {
    const path = '/world/cancelled.bin'
    const entries = new Map<string, Response>([
      [path, new Response(new Uint8Array([1, 2]), { headers: { 'x-kkk-cache-stored-at': String(Date.now()) } })]
    ])
    vi.stubGlobal('caches', {
      open: async () => ({
        match: async (key: string) => entries.get(key)?.clone(),
        delete: async (key: string) => entries.delete(key)
      })
    })
    let networkRequests = 0
    vi.stubGlobal('fetch', async () => {
      networkRequests++
      return new Response(new Uint8Array([3]))
    })
    const controller = new AbortController()

    await expect(fetchHomeAsset(path, { signal: controller.signal, onProgress: () => controller.abort() })).rejects.toMatchObject({
      name: 'AbortError'
    })
    expect(networkRequests).toBe(0)
    expect(entries.has(path)).toBe(true)
  })
})

describe('early scene network preloading', () => {
  it('downloads scene assets during the logo storyboard and reuses responses when WebGL starts loading textures', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', async (path: string) => {
      requested.push(path.split('?')[0]!)
      return new Response(new Uint8Array([1]), { headers: { 'content-length': '1' } })
    })
    const load = createHomeLoadProgress()
    const signal = new AbortController().signal

    await preloadHomeWorldAssets(load, signal)

    expect(load.isDrawingComplete()).toBe(false)
    expect(load.getSnapshot().progress).toBeGreaterThan(0)
    expect(new Set(requested)).toEqual(
      new Set([...HOME_WORLD_ASSETS.filter((path) => path !== HOME_GROUND.normal), ...HOME_GROUND_NORMAL_PARTS.map(({ asset }) => asset)])
    )

    const colorAsset = HOME_WORLD_ASSETS[0]!
    await fetchHomeAsset(colorAsset, { signal, onProgress: () => {} })
    expect(requested.filter((path) => path === colorAsset)).toHaveLength(1)
  })
})

describe('cacheable high-resolution asset chunks', () => {
  it('reconstructs the original bytes in manifest order even when requests finish out of order', async () => {
    const completions: string[] = []
    const releases = new Map<string, () => void>()
    vi.stubGlobal('fetch', async (path: string) => {
      await new Promise<void>((resolve) => releases.set(path, resolve))
      completions.push(path)
      return new Response(Uint8Array.from(path === '/a.bin' ? [1, 2] : [3, 4, 5]))
    })
    const progress: [number, number | null][] = []
    const promise = fetchHomeAssetChunks(
      [
        { asset: '/a.bin', bytes: 2 },
        { asset: '/b.bin', bytes: 3 }
      ],
      {
        signal: new AbortController().signal,
        onProgress: (loaded, total) => progress.push([loaded, total])
      }
    )
    await vi.waitFor(() => expect(releases.has('/b.bin')).toBe(true))
    releases.get('/b.bin')!()
    await vi.waitFor(() => expect(completions).toEqual(['/b.bin']))
    await vi.waitFor(() => expect(releases.has('/a.bin')).toBe(true))
    releases.get('/a.bin')!()
    const blob = await promise
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([1, 2, 3, 4, 5])
    expect(progress.at(-1)).toEqual([5, 5])
    expect(progress.every(([loaded, total], index) => total === 5 && (index === 0 || loaded >= progress[index - 1]![0]))).toBe(true)
  })

  it('rejects an incomplete chunk rather than marking a corrupt texture ready', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array([1])))
    await expect(
      fetchHomeAssetChunks([{ asset: '/short.bin', bytes: 2 }], {
        signal: new AbortController().signal,
        onProgress: () => {}
      })
    ).rejects.toThrow('Incomplete scene asset chunk')
  })

  it('aborts outstanding sibling requests when a chunk fails', async () => {
    let siblingSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
      if (path === '/fail.bin') return new Response('', { status: 503 })
      siblingSignal = options.signal as AbortSignal
      return new Promise<Response>((_resolve, reject) => siblingSignal!.addEventListener('abort', () => reject(siblingSignal!.reason)))
    })
    await expect(
      fetchHomeAssetChunks(
        [
          { asset: '/fail.bin', bytes: 2 },
          { asset: '/waiting.bin', bytes: 3 }
        ],
        {
          signal: new AbortController().signal,
          onProgress: () => {}
        }
      )
    ).rejects.toThrow('503')
    expect(siblingSignal?.aborted).toBe(true)
  })
})

describe('logo hand-off into the pre-rendered world', () => {
  it('starts 3D logo flight with the crossfade so its shared shake continues through the hand-off', () => {
    expect(HOME_LOGO_HANDOFF_DURATION).toBe(HOME_LOGO_3D_SHAKE_DURATION)
    const schedule = getHomeLogoHandoffSchedule({
      shakeDuration: 0.4,
      worldStart: 0.52,
      handoffDuration: HOME_LOGO_HANDOFF_DURATION,
      interactiveDuration: HOME_LOGO_HANDOFF_DURATION + HOME_LOGO_SETTLE_DURATION
    })

    expect(schedule).toEqual({ fillStart: 0.4, fillEnd: 0.8, handoffStart: 0.52, flightStart: 0.52, interactiveAt: 0.92 })
    expect(getHomeLogoTransitionShake(schedule.flightStart).scale).toBeGreaterThan(1)
    expect(getHomeLogoTransitionShake(schedule.fillEnd).scale).toBeCloseTo(1.06)
    expect(getHomeLogoTransitionShake(schedule.interactiveAt)).toEqual({ x: 0, y: 0, rotation: 0, scale: 1 })
  })

  it('crossfades the outlined SVG into the solid 3D logo without an opacity gap', () => {
    expect(HOME_LOGO_HANDOFF_DURATION).toBe(HOME_LOGO_3D_SHAKE_DURATION)
    expect(getHomeLogoHandoffOpacities(0)).toEqual({ outline: 1, solid: 0 })
    expect(getHomeLogoHandoffOpacities(0.5)).toEqual({ outline: 0.5, solid: 0.5 })
    expect(getHomeLogoHandoffOpacities(1)).toEqual({ outline: 0, solid: 1 })
    expect(getHomeLogoHandoffOpacities(2)).toEqual({ outline: 0, solid: 1 })
  })

  it('tracks and resets the 2D-to-3D logo hand-off progress', () => {
    const load = createHomeLoadProgress()

    expect(load.getLogoHandoffProgress()).toBe(0)
    load.setLogoHandoffProgress(0.4)
    expect(load.getLogoHandoffProgress()).toBe(0.4)

    load.beginLogoEntrance({ logoSize: 200, launchY: 10, launchScale: 1.1 })
    expect(load.getLogoHandoffProgress()).toBe(0)

    load.setLogoHandoffProgress(2)
    expect(load.getLogoHandoffProgress()).toBe(1)
  })

  it('shares the exact transition-shake time with the 3D renderer through the crossfade', () => {
    const load = createHomeLoadProgress()

    load.setLogoTransitionShakeTime(0.64)
    expect(load.getLogoTransitionShakeTime()).toBe(0.64)

    load.beginLogoEntrance({ logoSize: 200, launchY: 10, launchScale: 1.1 })
    expect(load.getLogoTransitionShakeTime()).toBe(0)

    load.setLogoTransitionShakeTime(HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_3D_SHAKE_DURATION)
    expect(load.getLogoTransitionShakeTime()).toBe(HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_3D_SHAKE_DURATION)
  })

  it('holds GPU preparation until the fourth shot and its percentage entrance finish, independently of asset readiness', async () => {
    const load = createHomeLoadProgress()
    const prepared: string[] = []
    const waiting = waitForHomeDrawing(load, new AbortController().signal).then(() => prepared.push('upload'))
    load.moduleReady()
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    await Promise.resolve()
    expect(prepared).toEqual([])
    load.finishDrawing()
    await waiting
    expect(prepared).toEqual(['upload'])
    expect(load.getSnapshot().ready).toBe(false)
    await waitForHomeDrawing(undefined, new AbortController().signal)
  })

  it('does not start gallery shader compilation or KTR rasterisation until the final loading shot settles', () => {
    const load = createHomeLoadProgress()
    load.fallbackReady()
    expect(load.isSceneReady()).toBe(true)
    expect(canPrepareHomeGallery(load)).toBe(false)
    load.finishDrawing()
    expect(canPrepareHomeGallery(load)).toBe(true)
    expect(canPrepareHomeGallery(undefined)).toBe(true)
  })

  it('cancels waiting GPU work when the drawing is unmounted', async () => {
    const load = createHomeLoadProgress()
    const lifetime = new AbortController()
    const waiting = waitForHomeDrawing(load, lifetime.signal)
    const rejected = expect(waiting).rejects.toThrow('unmounted')
    lifetime.abort(new Error('unmounted'))
    await rejected
    load.finishDrawing()
    await expect(waitForHomeDrawing(load, lifetime.signal)).rejects.toThrow('unmounted')
  })

  it('keeps full-scene GPU frames out of the four-shot drawing, then prepares only the frames needed for hand-off', () => {
    const load = createHomeLoadProgress()
    load.moduleReady()
    for (const path of HOME_WORLD_ASSETS) load.assetReady(path)
    load.scenePrepared()
    // Downloading and decoding may finish while shot four is still pulling back.
    expect(shouldRenderHomeScene(load, false)).toBe(false)
    load.finishDrawing()
    expect(shouldRenderHomeScene(load, false)).toBe(true)
    load.sceneFrame(0.5)
    expect(shouldRenderHomeScene(load, false)).toBe(true)
    load.sceneFrame(1)
    // A stable hidden scene must not run a perpetual terrain/bloom/particle loop.
    expect(shouldRenderHomeScene(load, true)).toBe(false)
    load.beginLogoEntrance({ logoSize: 302, launchY: -20, launchScale: 0.96 })
    expect(shouldRenderHomeScene(load, true)).toBe(true)
    load.markLogoEntranceRendered()
    expect(shouldRenderHomeScene(load, true)).toBe(false)
    load.setInteractionPhase('anticipation')
    expect(shouldRenderHomeScene(load, true)).toBe(false)
    load.setInteractionPhase('world')
    for (const progress of [0, 0.01, 0.5, 1]) {
      load.setLogoEntranceProgress(progress)
      expect(shouldRenderHomeScene(load, true)).toBe(true)
    }
    expect(shouldRenderHomeScene(undefined, true)).toBe(true)
  })

  it('wakes a parked renderer when the drawing finishes or the matching 3D logo needs its preparation frame', () => {
    const load = createHomeLoadProgress()
    const events: boolean[] = []
    load.subscribe(() => events.push(shouldRenderHomeScene(load, true)))
    load.finishDrawing()
    load.finishDrawing()
    load.beginLogoEntrance({ logoSize: 302, launchY: -20, launchScale: 0.96 })
    expect(events).toEqual([false, true])
  })

  it('prepares the actual logo before shaking and never pauses between anticipation and the 3D throw', () => {
    const handoff = createHomeLoadingHandoff()
    expect(handoff.advance(false, false, false)).toBe('loading')
    expect(handoff.advance(true, false, false)).toBe('loading')
    expect(handoff.advance(true, true, false)).toBe('prepare')
    // Slow first-time shader compilation must hold the percentage, not a finished shake.
    for (let frame = 0; frame < 600; frame++) expect(handoff.advance(true, true, false)).toBe('waiting')
    expect(handoff.advance(true, true, true)).toBe('start')
    expect(handoff.advance(true, true, false)).toBe('playing')
  })

  it('starts a rendered fallback without waiting for a WebGL logo that cannot render', () => {
    const handoff = createHomeLoadingHandoff()
    expect(handoff.advance(true, false, false, true)).toBe('loading')
    expect(handoff.advance(true, true, false, true)).toBe('start')
    expect(handoff.advance(true, true, false, true)).toBe('playing')
  })

  it('shows real monotonic resource percentages and reserves 100% for the prepared hand-off', () => {
    expect(getHomeLoadingPercentage(0, false)).toBe(0)
    expect(getHomeLoadingPercentage(0.427, false)).toBe(42)
    expect(getHomeLoadingPercentage(0.99, false)).toBe(99)
    expect(getHomeLoadingPercentage(1, false)).toBe(99)
    expect(getHomeLoadingPercentage(1, true)).toBe(100)
    expect(getHomeLoadingPercentage(Number.NaN, false)).toBe(0)
  })

  it('keeps the settled 100% target when later storyboard samples report resource progress again', () => {
    const beforeReady = getNextHomeLoadingPercentage(1, false, 99)
    const ready = getNextHomeLoadingPercentage(1, true, beforeReady)

    expect(beforeReady).toBe(99)
    expect(ready).toBe(100)
    expect(getNextHomeLoadingPercentage(1, false, ready)).toBe(100)
  })

  it('does not skip the logo hand-off after a long main-thread frame', () => {
    const afterStall = advanceHomeRevealTime(0.2, 373, 4.45)
    const nextFrame = advanceHomeRevealTime(afterStall, 16, 4.45)

    expect(afterStall).toBeCloseTo(0.232)
    expect(nextFrame).toBeCloseTo(0.248)
    expect(advanceHomeRevealTime(4.44, 100, 4.45)).toBe(4.45)
  })

  it('carries the same shake phase across the upward pop and the 2D to 3D hand-off without resetting it', () => {
    expect(getHomeLogoTransitionShake(0)).toEqual({ x: 0, y: 0, rotation: 0, scale: 1 })
    expect(getHomeLogoTransitionShake(0.52).scale).toBeCloseTo(1.06)
    expect(getHomeLogoTransitionShake(0.52).scale).toBeGreaterThan(getHomeLogoTransitionShake(0.4).scale)
    for (const boundary of [0.4, 0.52]) {
      const before = getHomeLogoTransitionShake(boundary - 0.00001)
      const after = getHomeLogoTransitionShake(boundary + 0.00001)
      expect(Math.abs(after.x - before.x)).toBeLessThan(0.001)
      expect(Math.abs(after.y - before.y)).toBeLessThan(0.001)
      expect(Math.abs(after.rotation - before.rotation)).toBeLessThan(0.01)
      expect(Math.abs(after.scale - before.scale)).toBeLessThan(0.001)
    }
  })

  it('keeps the 3D shake active until the outline-to-solid hand-off finishes', () => {
    expect(getHomeLogoTransitionShake(0.52 + 0.05).scale).toBeGreaterThan(1.03)
    expect(getHomeLogoTransitionShake(HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_HANDOFF_DURATION / 2).scale).toBeGreaterThan(1.05)
    expect(getHomeLogoTransitionShake(HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_HANDOFF_DURATION).scale).toBeCloseTo(1.06)
    expect(
      getHomeLogoTransitionShake(HOME_LOGO_ANTICIPATION_DURATION + HOME_LOGO_HANDOFF_DURATION + HOME_LOGO_SETTLE_DURATION / 2).scale
    ).toBeGreaterThan(1.02)
    expect(getHomeLogoTransitionShake(HOME_LOGO_TRANSITION_SHAKE_DURATION)).toEqual({ x: 0, y: 0, rotation: 0, scale: 1 })
    for (const time of [1, 2, 0.52 + HOME_REFERENCE_INTRO_DURATION])
      expect(getHomeLogoTransitionShake(time)).toEqual({
        x: 0,
        y: 0,
        rotation: 0,
        scale: 1
      })
  })

  it('settles the shake after the crossfade with zero velocity while the rest of the 3D flight keeps playing', () => {
    const end = HOME_LOGO_TRANSITION_SHAKE_DURATION
    const rest = { x: 0, y: 0, rotation: 0, scale: 1 }
    expect(getHomeLogoTransitionShake(end)).toEqual(rest)
    expect(getHomeLogoTransitionShake(end + 1)).toEqual(rest)
    expect(getHomeLogoTransitionShake(-1)).toEqual(rest)
    expect(getHomeLogoTransitionShake(Number.NaN)).toEqual(rest)
    const almost = getHomeLogoTransitionShake(end - 0.0001)
    expect(Math.abs(almost.x) / 0.0001).toBeLessThan(0.001)
    expect(Math.abs(almost.rotation) / 0.0001).toBeLessThan(0.01)
    expect(Math.abs(almost.scale - 1) / 0.0001).toBeLessThan(0.001)
  })

  it('hides the system cursor at anticipation, allows immediate 3D dragging, then enables only the custom cursor', () => {
    const load = createHomeLoadProgress()
    expect(load.getInteractionSnapshot()).toEqual({ cursor: 'system', logoInteractive: false })
    load.setInteractionPhase('anticipation')
    expect(load.getInteractionSnapshot()).toEqual({ cursor: 'hidden', logoInteractive: false })
    load.setInteractionPhase('world')
    // Neither a still-hidden cursor nor an unfinished flight may block the 3D logo.
    expect(load.getLogoEntranceProgress()).toBe(0)
    expect(load.getInteractionSnapshot()).toEqual({ cursor: 'hidden', logoInteractive: true })
    load.setInteractionPhase('interactive')
    expect(load.getInteractionSnapshot()).toEqual({ cursor: 'custom', logoInteractive: true })
    expect(load.getLogoEntranceProgress()).toBe(0)
  })

  it('publishes interaction milestones once, without per-frame React updates, and resets them for a fresh entrance', () => {
    const load = createHomeLoadProgress()
    const events: string[] = []
    load.subscribe(() => events.push(load.getInteractionSnapshot().cursor))
    load.setInteractionPhase('anticipation')
    load.setInteractionPhase('anticipation')
    load.setInteractionPhase('world')
    load.setLogoEntranceProgress(0.01)
    load.setLogoEntranceProgress(0.02)
    load.setInteractionPhase('interactive')
    expect(events).toEqual(['hidden', 'hidden', 'custom'])
    load.beginLogoEntrance({ logoSize: 302, launchY: -20, launchScale: 0.96 })
    expect(load.getInteractionSnapshot()).toEqual({ cursor: 'system', logoInteractive: false })
  })

  it('holds the flat mark until a matching opaque WebGL logo frame has actually rendered', () => {
    const load = createHomeLoadProgress()
    expect(load.isLogoEntranceRendered()).toBe(false)
    load.beginLogoEntrance({ logoSize: 302, launchY: -20, launchScale: 0.96 })
    expect(load.getLogoEntranceLayout()).toEqual({ logoSize: 302, launchY: -20, launchScale: 0.96 })
    load.markLogoEntranceRendered()
    expect(load.isLogoEntranceRendered()).toBe(true)
    load.beginLogoEntrance({ logoSize: 188, launchY: -30, launchScale: 0.9 })
    expect(load.isLogoEntranceRendered()).toBe(false)
  })

  it('ignites the model before the world instead of revealing both through a black overlay', () => {
    expect(getHomeLogoEntranceIgnition(0)).toBe(0)
    expect(getHomeLogoEntranceIgnition(0.07)).toBeCloseTo(0.5)
    expect(getHomeLogoEntranceIgnition(0.14)).toBe(1)
    expect(getHomeLogoEntranceGlow(0)).toBe(0)
    expect(getHomeLogoEntranceGlow(0.07)).toBeGreaterThan(0.4)
    expect(getHomeLogoEntranceGlow(0.14)).toBeGreaterThan(0.9)
    expect(getHomeLogoEntranceGlow(0.72)).toBeLessThan(getHomeLogoEntranceGlow(0.4))
    expect(getHomeLogoEntranceGlow(1)).toBe(0)
    expect(getHomeSceneRevealProgress(0)).toBe(0)
    expect(getHomeSceneRevealProgress(0.46)).toBeGreaterThan(0.8)
    expect(getHomeSceneRevealProgress(0.8)).toBeGreaterThan(0.8)
    expect(getHomeSceneRevealProgress(1)).toBe(1)
  })

  it('throws the logo above its rest height, lets it fall below and settle at its measured destination', () => {
    const target = getHomeLogoFlightTarget(1440, 900, 160, {
      left: 680,
      top: 275,
      width: 80,
      height: 90
    })

    expect(target).toEqual({ x: 0, y: -130, scale: 0.5625 })
    expect(getHomeLogoFlightPose(0, target)).toEqual({ x: 0, y: 0, scale: 1 })
    expect(getHomeLogoFlightPose(0.4 / 3.433333396911621, target).y).toBeLessThan(-230)
    expect(getHomeLogoFlightPose(1.6 / 3.433333396911621, target).y).toBeGreaterThan(-130)
    expect(getHomeLogoFlightPose(1.6 / 3.433333396911621, target).y).toBeLessThan(-115)
    expect(getHomeLogoFlightPose(1, target)).toEqual(target)
    expect(getHomeLogoFlightPose(2, target)).toEqual(target)
  })

  it('uses the reference baked physical turn and reaches the resting orientation without a final snap', () => {
    const start = getHomeReferenceIntroPose(0)
    const top = getHomeReferenceIntroPose(0.4 / 3.433333396911621)
    const end = getHomeReferenceIntroPose(1)
    expect(start.y).toBeCloseTo(-1.5005)
    expect(top.y).toBeCloseTo(1.2619)
    expect(end.y).toBe(0)
    expect(start.rotation.slice(0, 3)).toEqual([0, 0, 0])
    expect(Math.abs(start.rotation[3])).toBe(1)
    expect(Math.abs(top.rotation[0])).toBeGreaterThan(0.8)
    expect(Math.abs(end.rotation[3])).toBeCloseTo(1)
    expect(end.rotation.slice(0, 3).every((value) => Math.abs(value) < 0.00001)).toBe(true)
    let previous = start.rotation
    let travel = 0
    for (let frame = 1; frame <= 412; frame++) {
      const current = getHomeReferenceIntroPose(frame / 412).rotation
      const dot = current.reduce((sum, value, index) => sum + value * previous[index]!, 0)
      const angle = 2 * Math.acos(Math.min(1, Math.abs(dot)))
      expect(angle).toBeLessThan(0.3)
      travel += angle
      previous = current
    }
    expect(travel).toBeGreaterThan(6)
    expect(travel).toBeLessThan(8)
  })

  it.each([
    [1280, 800, 232],
    [390, 844, 112],
    [2560, 1080, 310]
  ])('keeps the fourth-shot logo larger than the scene until the flight begins at %i × %i', (width, height, sceneSize) => {
    const size = getHomeLoadingLogoSize(width)
    expect(size).toBeGreaterThanOrEqual(sceneSize * 1.25)
    expect(size).toBeLessThan(Math.min(width, height))
    const target = getHomeLogoFlightTarget(width, height, size, { left: 0, top: 0, width: sceneSize, height: sceneSize })
    expect(getHomeLogoFlightPose(0, target).scale).toBe(1)
    expect(target.scale).toBeLessThanOrEqual(0.8)
    expect(getHomeLogoFlightPose(0.03, target).scale).toBeGreaterThan(target.scale)
  })

  it('finishes on elapsed time even when a background or overloaded browser skips animation frames', () => {
    expect(getHomeRevealTime(1000, 1016, 1.22)).toBeCloseTo(0.016)
    expect(getHomeRevealTime(1000, 1610, 1.22)).toBeCloseTo(0.61)
    expect(getHomeRevealTime(1000, 3500, 1.22)).toBe(1.22)
    expect(getHomeRevealTime(1000, 500, 1.22)).toBe(0)
  })
  it.each([
    [390, 844],
    [1440, 900],
    [2560, 1080],
    [1080, 2560],
    [3840, 2160]
  ])('centres the 2D logo before aiming its flight above the horizon at %i × %i', (width, height) => {
    const bounds = { left: width * 0.45, top: height * 0.3, width: width * 0.1, height: height * 0.08 }
    const target = getHomeLogoFlightTarget(width, height, Math.min(220, Math.max(164, width * 0.22)), bounds)

    expect(target.x).toBeCloseTo(0)
    expect(target.y).toBeLessThan(0)
    expect(target.scale).toBeGreaterThan(0)
  })
})

describe('loading scroll ownership', () => {
  it.each(['', 'auto', 'thin', 'none'])(
    'hides the homepage scrollbar without locking scroll and restores the previous %j setting on navigation',
    (scrollbarWidth) => {
      const style = { scrollbarWidth, overflow: 'auto', scrollbarGutter: '' }
      const restore = hideHomeScrollbar(style)

      expect(style).toEqual({ scrollbarWidth: 'none', overflow: 'auto', scrollbarGutter: '' })
      restore()
      expect(style).toEqual({ scrollbarWidth, overflow: 'auto', scrollbarGutter: '' })
    }
  )

  it('stops the scroll engine even if loading mounts before Lenis, and restarts after the last lock', () => {
    const locks = createScrollLock()
    const releaseHome = locks.acquire()
    const events: string[] = []
    const disconnect = locks.connect({ stop: () => events.push('stop'), start: () => events.push('start') })
    const releaseAnother = locks.acquire()
    expect(events).toEqual(['stop'])
    releaseHome()
    expect(events).toEqual(['stop'])
    releaseAnother()
    expect(events).toEqual(['stop', 'start'])
    releaseAnother()
    expect(events).toEqual(['stop', 'start'])
    disconnect()
  })

  it('drops an old engine cleanly while preserving a loading lock across provider remounts', () => {
    const locks = createScrollLock()
    const oldStart = vi.fn()
    const disconnect = locks.connect({ stop: vi.fn(), start: oldStart })
    const release = locks.acquire()
    disconnect()
    const nextStop = vi.fn()
    const nextStart = vi.fn()
    locks.connect({ stop: nextStop, start: nextStart })
    expect(nextStop).toHaveBeenCalledOnce()
    release()
    expect(oldStart).not.toHaveBeenCalled()
    expect(nextStart).toHaveBeenCalledOnce()
  })
})
