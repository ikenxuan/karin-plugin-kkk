import { describe, expect, it, vi } from 'vitest'

import * as presentation from '../lib/home-gallery-presentation'
import * as document from '../lib/home-ktr-document'
import * as texture from '../lib/home-ktr-texture'
import * as preparation from '../lib/home-preparation'

type PriorityQueue = {
  enqueue<T>(key: string, priority: () => number, task: () => Promise<T> | T): Promise<T>
}

const cacheRequestUrl = (request: RequestInfo | URL) =>
  typeof request === 'string' ? request : request instanceof URL ? request.href : request.url

const makeQueue = (signal: AbortSignal, yieldTask: () => Promise<void>) =>
  (
    preparation as typeof preparation & {
      createHomeGalleryPreparationQueue?: (signal: AbortSignal, yieldTask: () => Promise<void>) => PriorityQueue
    }
  ).createHomeGalleryPreparationQueue?.(signal, yieldTask)

describe('gallery preparation while scrolling quickly', () => {
  it('starts each stylesheet request before waiting for its serial raster turn', async () => {
    const requested: string[] = []
    const release: Array<(canvas: HTMLCanvasElement) => void> = []
    vi.stubGlobal('window', { devicePixelRatio: 1 })
    vi.stubGlobal(
      'XMLSerializer',
      class {
        serializeToString() {
          return '<div>原始模板</div>'
        }
      }
    )
    vi.stubGlobal('fetch', async (url: string) => {
      requested.push(url)
      return new Response('.poster { color: white }')
    })
    const root = { ownerDocument: { fonts: [] } } as unknown as HTMLElement
    const schedule = () => new Promise<HTMLCanvasElement>((resolve) => release.push(resolve))
    const first = texture.createKtrTemplateCanvas(
      'douyin/video-work',
      0.7,
      600,
      new AbortController().signal,
      root,
      '/style-a.css',
      'dark',
      4000,
      schedule
    )
    const second = texture.createKtrTemplateCanvas(
      'bilibili/videoInfo',
      0.7,
      600,
      new AbortController().signal,
      root,
      '/style-b.css',
      'dark',
      4000,
      schedule
    )
    try {
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(requested).toEqual(['/style-a.css', '/style-b.css'])
    } finally {
      for (const finish of release) finish({ width: 600, height: 1667 } as HTMLCanvasElement)
      await Promise.all([first, second])
      vi.unstubAllGlobals()
    }
  })

  it('gives generated preview styles and fonts a short dev cache and a reusable production cache', () => {
    const getCacheControl = (document as typeof document & { getHomeTemplateCacheControl?: (isDevelopment: boolean) => string })
      .getHomeTemplateCacheControl
    expect(getCacheControl).toBeTypeOf('function')
    if (!getCacheControl) return
    expect(getCacheControl(true)).toBe('public, max-age=60, stale-while-revalidate=300')
    expect(getCacheControl(false)).toBe('public, max-age=3600, stale-while-revalidate=86400')
  })

  it('starts loading sandboxes far enough ahead for both desktop and tall mobile viewports', () => {
    const margin = (document as typeof document & { getHomeTemplatePreloadRootMargin?: (height: number) => string })
      .getHomeTemplatePreloadRootMargin
    expect(margin).toBeTypeOf('function')
    if (!margin) return
    expect(margin(800)).toBe('2400px')
    expect(margin(1295)).toBe('2590px')
    expect(margin(Number.NaN)).toBe('2400px')
  })

  it('reorders pending work using the latest viewport priority without interrupting the active raster', async () => {
    const events: string[] = []
    let release!: () => void
    let started!: () => void
    const active = new Promise<void>((resolve) => (release = resolve))
    const firstStarted = new Promise<void>((resolve) => (started = resolve))
    const queue = makeQueue(new AbortController().signal, async () => {})
    expect(queue).toBeDefined()
    if (!queue) return

    const first = queue.enqueue(
      'first',
      () => 0,
      async () => {
        events.push('first')
        started()
        await active
      }
    )
    await firstStarted
    let oldPriority = 1
    let visiblePriority = 4
    const old = queue.enqueue(
      'old',
      () => oldPriority,
      () => events.push('old')
    )
    const visible = queue.enqueue(
      'visible',
      () => visiblePriority,
      () => events.push('visible')
    )
    oldPriority = 10
    visiblePriority = 0
    release()
    await Promise.all([first, old, visible])
    expect(events).toEqual(['first', 'visible', 'old'])
  })

  it('rechecks the viewport priority after yielding before starting a raster task', async () => {
    let releaseYield!: () => void
    let yielded!: () => void
    const yieldGate = new Promise<void>((resolve) => (releaseYield = resolve))
    const yieldStarted = new Promise<void>((resolve) => (yielded = resolve))
    const events: string[] = []
    const queue = makeQueue(new AbortController().signal, async () => {
      yielded()
      await yieldGate
    })
    expect(queue).toBeDefined()
    if (!queue) return

    let distantPriority = 0
    const distant = queue.enqueue(
      'distant-before-yield',
      () => distantPriority,
      () => events.push('distant')
    )
    await yieldStarted
    const visible = queue.enqueue(
      'visible-during-yield',
      () => -1,
      () => events.push('visible')
    )
    distantPriority = 100
    releaseYield()
    await Promise.all([distant, visible])

    expect(events).toEqual(['visible', 'distant'])
  })

  it('deduplicates the same pending card, and an error does not block the next card', async () => {
    const queue = makeQueue(new AbortController().signal, async () => {})
    expect(queue).toBeDefined()
    if (!queue) return
    const first = queue.enqueue(
      'same',
      () => 0,
      () => 'first'
    )
    const duplicate = queue.enqueue(
      'same',
      () => 0,
      () => 'duplicate'
    )
    expect(duplicate).toBe(first)
    const failed = queue.enqueue(
      'bad',
      () => 1,
      () => {
        throw new Error('decode failed')
      }
    )
    const next = queue.enqueue(
      'next',
      () => 2,
      () => 'ready'
    )
    expect(await first).toBe('first')
    await expect(failed).rejects.toThrow('decode failed')
    expect(await next).toBe('ready')
  })

  it('rejects waiting work on unmount without starting it', async () => {
    const lifetime = new AbortController()
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const queue = makeQueue(lifetime.signal, () => gate)
    expect(queue).toBeDefined()
    if (!queue) return
    let ran = false
    const task = queue.enqueue(
      'card',
      () => 0,
      () => (ran = true)
    )
    const rejected = expect(task).rejects.toThrow('unmounted')
    lifetime.abort(new Error('unmounted'))
    release()
    await rejected
    expect(ran).toBe(false)
  })

  it('prioritises visible cards and favours the current travel direction without starving nearer cards', () => {
    const priority = (
      presentation as typeof presentation & {
        getHomeGalleryPreparationPriority?: (top: number, height: number, viewportHeight: number, direction: number) => number
      }
    ).getHomeGalleryPreparationPriority
    expect(priority).toBeTypeOf('function')
    if (!priority) return
    expect(priority(300, 500, 1000, 1)).toBe(0)
    expect(priority(1100, 500, 1000, 1)).toBeLessThan(priority(-600, 500, 1000, 1))
    expect(priority(-600, 500, 1000, -1)).toBeLessThan(priority(1100, 500, 1000, -1))
    expect(priority(1100, 500, 1000, 1)).toBeLessThan(priority(4000, 500, 1000, 1))
  })

  it('changes the reusable canvas cache key whenever the KTR route or output dimensions change', async () => {
    const keyFor = (
      texture as typeof texture & {
        getHomeTemplateRasterCacheKey?: (route: string, width: number, height: number, revision?: string) => Promise<string | undefined>
      }
    ).getHomeTemplateRasterCacheKey
    expect(keyFor).toBeTypeOf('function')
    if (!keyFor) return
    const key = await keyFor('douyin/video-work', 800, 1600)
    expect(key).toMatch(/^[a-f0-9]{64}$/)
    expect(await keyFor('douyin/video-work', 800, 1600)).toBe(key)
    expect(await keyFor('douyin/comment', 800, 1600)).not.toBe(key)
    expect(await keyFor('douyin/video-work', 801, 1600)).not.toBe(key)
    expect(await keyFor('douyin/video-work', 800, 1601)).not.toBe(key)
    expect(await keyFor('douyin/video-work', 800, 1600, 'updated template styles')).not.toBe(key)
  })

  it('uses a self-contained data URL so the original KTR layout can become an origin-clean WebGL texture', () => {
    const sourceFor = (
      texture as typeof texture & {
        createKtrTemplateSvgSource?: (markup: string, css: string, height: number, pixelWidth: number, pixelHeight: number) => string
      }
    ).createKtrTemplateSvgSource
    expect(sourceFor).toBeTypeOf('function')
    if (!sourceFor) return
    const source = sourceFor('<div class="poster">原始 &amp; 模板</div>', '.poster{color:oklch(.8 0 0)}', 1440, 4000, 720, 2000)
    expect(source.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    const svg = decodeURIComponent(source.slice(source.indexOf(',') + 1))
    expect(svg).toContain('viewBox="0 0 1440 4000"')
    expect(svg).toContain('width="720" height="2000"')
    expect(svg).toContain('<body class="dark" data-theme="dark"')
    expect(svg).toContain('<div class="poster">原始 &amp; 模板</div>')
    expect(svg).toContain('.poster{color:oklch(.8 0 0)}')
  })

  it('retries a transient texture failure without permanently losing a card, then returns its ready result', async () => {
    const retry = (
      preparation as typeof preparation & {
        prepareHomeGalleryWithRetry?: <T>(signal: AbortSignal, task: () => Promise<T>, yieldTask?: () => Promise<void>) => Promise<T>
      }
    ).prepareHomeGalleryWithRetry
    expect(retry).toBeTypeOf('function')
    if (!retry) return
    let attempts = 0
    const result = await retry(
      new AbortController().signal,
      async () => {
        if (++attempts < 3) throw new Error('temporary upload failure')
        return 'interactive texture'
      },
      async () => {}
    )
    expect(result).toBe('interactive texture')
    expect(attempts).toBe(3)
    let failures = 0
    await expect(
      retry(
        new AbortController().signal,
        async () => {
          failures++
          throw new Error('unavailable')
        },
        async () => {}
      )
    ).rejects.toThrow('unavailable')
    expect(failures).toBe(3)
  })

  it('does not retry an aborted gallery or touch disposed GPU resources', async () => {
    const retry = (
      preparation as typeof preparation & {
        prepareHomeGalleryWithRetry?: <T>(signal: AbortSignal, task: () => Promise<T>, yieldTask?: () => Promise<void>) => Promise<T>
      }
    ).prepareHomeGalleryWithRetry
    expect(retry).toBeTypeOf('function')
    if (!retry) return
    const lifetime = new AbortController()
    let attempts = 0
    await expect(
      retry(lifetime.signal, async () => {
        attempts++
        lifetime.abort(new Error('unmounted'))
        throw new Error('upload interrupted')
      })
    ).rejects.toThrow('unmounted')
    expect(attempts).toBe(1)
  })

  it('round-trips a persisted preview blob through the cache storage boundary', async () => {
    const createCache = (
      texture as typeof texture & {
        createHomeKtrRasterCache?: (cache: Pick<Cache, 'keys' | 'match' | 'put' | 'delete'>) => {
          load: (key: string) => Promise<Blob | undefined>
          store: (key: string, blob: Blob) => Promise<void>
        }
      }
    ).createHomeKtrRasterCache
    expect(createCache).toBeTypeOf('function')
    if (!createCache) return
    const records = new Map<string, Response>()
    const backend: Pick<Cache, 'keys' | 'match' | 'put' | 'delete'> = {
      async keys() {
        return [...records.keys()].map((url) => new Request(url))
      },
      async match(request) {
        return records.get(cacheRequestUrl(request))?.clone()
      },
      async put(request, response) {
        records.set(cacheRequestUrl(request), response.clone())
      },
      async delete(request) {
        return records.delete(cacheRequestUrl(request))
      }
    }
    const cache = createCache(backend)
    await cache.store('card', new Blob(['transparent KTR pixels'], { type: 'image/png' }))
    expect(await (await cache.load('card'))?.text()).toBe('transparent KTR pixels')
  })

  it('reuses persisted PNGs and removes the oldest entry when its bounded cache is full', async () => {
    const createCache = (
      texture as typeof texture & {
        createHomeKtrRasterCache?: (
          cache: Pick<Cache, 'keys' | 'match' | 'put' | 'delete'>,
          now?: () => number
        ) => {
          load: (key: string) => Promise<Blob | undefined>
          store: (key: string, blob: Blob) => Promise<void>
        }
      }
    ).createHomeKtrRasterCache
    expect(createCache).toBeTypeOf('function')
    if (!createCache) return

    const records = new Map<string, Response>()
    const backend: Pick<Cache, 'keys' | 'match' | 'put' | 'delete'> = {
      async keys() {
        return [...records.keys()].map((url) => new Request(url))
      },
      async match(request) {
        return records.get(cacheRequestUrl(request))?.clone()
      },
      async put(request, response) {
        records.set(cacheRequestUrl(request), response.clone())
      },
      async delete(request) {
        return records.delete(cacheRequestUrl(request))
      }
    }
    let now = 0
    const cache = createCache(backend, () => now++)
    await cache.store('first', new Blob(['first']))
    expect(await cache.load('first')).toBeInstanceOf(Blob)
    for (let index = 0; index < 32; index++) await cache.store(`next-${index}`, new Blob([String(index)]))
    expect(records.size).toBe(32)
    expect(await cache.load('first')).toBeUndefined()
    expect(await cache.load('next-31')).toBeInstanceOf(Blob)
  })
})
