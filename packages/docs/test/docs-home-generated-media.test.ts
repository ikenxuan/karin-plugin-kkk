import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  createHomeDitherCellsMarkup,
  createHomeMediaPageSeed,
  createHomeMeshGradientMarkup,
  createHomeQrCodeMarkup,
  isHomeAvatarMedia,
  randomizeHomeTemplateMediaMarkup
} from '../lib/home-generated-media'
import {
  getHomeTemplateFontUrls,
  getHomeTemplateCacheControl,
  getHomeTemplatePreloadDelay,
  getHomeTemplateStylesheet,
  preloadKtrTemplateStylesheet
} from '../lib/home-ktr-document'
import { getHomeTemplateRasterCacheKey } from '../lib/home-ktr-texture'
import { renderHomeTemplatePreview } from '../lib/home-template-preview'

describe('generated KTR homepage media', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  const avatarMarkup = createHomeDitherCellsMarkup('creator-avatar', 96)
  const coverMarkup = createHomeMeshGradientMarkup('video-cover')
  const sample = `<section class="rounded-3xl"><h2>原始模板</h2><svg width="128" height="128" viewBox="0 0 128 128" data-ktr-media-placeholder="" data-ktr-media-generator="ordered-dither" data-ktr-avatar-dither=""><svg width="128" height="128" viewBox="0 0 256 256" preserveAspectRatio="xMidYMid slice">${avatarMarkup}</svg></svg><svg width="720" height="1280" viewBox="0 0 720 1280" data-ktr-media-placeholder="" data-ktr-media-generator="mesh-gradient"><svg width="720" height="1280" viewBox="0 0 256 256" preserveAspectRatio="xMidYMid slice">${coverMarkup}</svg></svg></section>`

  it('chooses a fresh seed without repeating the previous page or limiting media to a small preset pool', () => {
    const firstPage = createHomeMediaPageSeed(null, () => 0.25)
    const nextPage = createHomeMediaPageSeed(firstPage, () => 0.25)

    expect(nextPage).not.toBe(firstPage)
    const seeds = Array.from({ length: 64 }, (_, index) => createHomeMediaPageSeed(null, () => index / 64))
    expect(new Set(seeds).size).toBe(64)
  })

  it('randomizes avatars and covers before rendering while preserving original sizing, text and rounded containers', () => {
    const first = randomizeHomeTemplateMediaMarkup(sample, 'page-one')
    const second = randomizeHomeTemplateMediaMarkup(sample, 'page-two')

    expect(first).not.toContain(avatarMarkup)
    expect(first).not.toContain(coverMarkup)
    expect(second).not.toBe(first)
    expect(first).toContain('<section class="rounded-3xl"><h2>原始模板</h2>')
    expect(first).toContain('width="128" height="128" viewBox="0 0 128 128"')
    expect(first).toContain('width="720" height="1280" viewBox="0 0 720 1280"')
    expect(first.match(/preserveAspectRatio="xMidYMid slice"/g)).toHaveLength(2)
    expect(first).not.toMatch(/<(?:image|canvas)\b|data:image\//i)
  })

  it('keeps the same identity stable across repeated previews and harmless re-initialization within a page', () => {
    const first = randomizeHomeTemplateMediaMarkup(sample, 'page-one')
    expect(randomizeHomeTemplateMediaMarkup(sample, 'page-one')).toBe(first)
    expect(randomizeHomeTemplateMediaMarkup(first, 'page-one')).toBe(first)
    expect(randomizeHomeTemplateMediaMarkup('<p>没有媒体的模板</p>', 'page-one')).toBe('<p>没有媒体的模板</p>')
  })

  it('never serves stale pictures from the raster cache after a refresh, and reuses identical per-page content', async () => {
    const first = randomizeHomeTemplateMediaMarkup(sample, 'page-one')
    const second = randomizeHomeTemplateMediaMarkup(sample, 'page-two')
    const firstKey = await getHomeTemplateRasterCacheKey('douyin/video-work', 800, 1600, first)
    expect(await getHomeTemplateRasterCacheKey('douyin/video-work', 800, 1600, second)).not.toBe(firstKey)
    expect(await getHomeTemplateRasterCacheKey('douyin/video-work', 800, 1600, first)).toBe(firstKey)
  })

  it('shares randomized markup between previews and refreshes the seed when a new document loads', async () => {
    const records = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => records.get(key) ?? null,
      setItem: (key: string, value: string) => records.set(key, value)
    })
    vi.stubGlobal('fetch', async () => new Response(sample))
    vi.spyOn(Math, 'random').mockReturnValue(0.25)
    vi.resetModules()

    const pageOne = await import('../lib/home-ktr-document')
    const first = await pageOne.loadKtrTemplateMarkup('douyin/video-work', 'dark')
    expect(first).not.toBe(sample)
    expect(await pageOne.loadKtrTemplateMarkup('douyin/video-work', 'dark')).toBe(first)
    expect(await pageOne.loadKtrTemplateMarkup('bilibili/videoInfo', 'dark')).toBe(first)
    pageOne.evictKtrTemplateMarkup('douyin/video-work', 'dark')
    expect(await pageOne.loadKtrTemplateMarkup('douyin/video-work', 'dark')).toBe(first)

    vi.resetModules()
    const pageTwo = await import('../lib/home-ktr-document')
    expect(await pageTwo.loadKtrTemplateMarkup('douyin/video-work', 'dark')).not.toBe(first)
  })

  it('still randomizes previews when browser storage is denied', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem() {
        throw new Error('storage disabled')
      },
      setItem() {
        throw new Error('storage disabled')
      }
    })
    vi.stubGlobal('fetch', async () => new Response(sample))
    vi.resetModules()

    const page = await import('../lib/home-ktr-document')
    const markup = await page.loadKtrTemplateMarkup('douyin/video-work', 'dark')
    expect(markup).not.toBe(sample)
    expect(await page.loadKtrTemplateMarkup('douyin/video-work', 'dark')).toBe(markup)
  })

  it('only downloads markup during the opening drawings and postpones generation until the preview is needed', async () => {
    const requested: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      requested.push(url)
      return new Response(sample)
    })
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('The opening drawings are still playing')
    })
    vi.resetModules()

    const page = await import('../lib/home-ktr-document')
    expect(await page.preloadKtrTemplateMarkup('douyin/video-work', 'dark')).toBe(sample)
    random.mockReturnValue(0.5)
    expect(await page.loadKtrTemplateMarkup('douyin/video-work', 'dark')).not.toBe(sample)
    expect(requested).toContain('/home-template-previews/douyin--video-work.dark.html')
    expect(requested).toContain(getHomeTemplateStylesheet('douyin/video-work'))
  })

  it('loads current KTR markup from the dev renderer before stale generated preview files', async () => {
    const requested: Array<{ url: string; cache: RequestCache | undefined }> = []
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      requested.push({ url, cache: init?.cache })
      return new Response(url.startsWith('/api/home-template?') ? '<main>current source</main>' : '<main>stale preview</main>')
    })
    vi.resetModules()

    const page = await import('../lib/home-ktr-document')
    const markup = await page.preloadKtrTemplateMarkup('douyin/video-work', 'dark')

    expect(markup).toContain('current source')
    expect(markup).not.toContain('stale preview')
    expect(requested).toContainEqual({
      url: '/api/home-template?route=douyin%2Fvideo-work&theme=dark',
      cache: 'no-store'
    })
    expect(requested.some(({ url }) => url === '/home-template-previews/douyin--video-work.dark.html')).toBe(false)
  })

  it('preloads each preview stylesheet and its font files without mounting a template iframe', async () => {
    const stylesheet = `@font-face { src: url('/home-template-fonts/harmony-regular.woff2') format('woff2') }\n@font-face { src: url("/home-template-fonts/geist-mono.woff2") format('woff2') }`
    const requested: string[] = []
    const links: Array<Record<string, string>> = []
    vi.stubGlobal('fetch', async (url: string) => {
      requested.push(url)
      return new Response(stylesheet, { headers: { 'content-type': 'text/css' } })
    })
    vi.stubGlobal('window', { location: { href: 'http://localhost:5175/', origin: 'http://localhost:5175' } })
    vi.stubGlobal('document', {
      head: { appendChild: (link: Record<string, string>) => links.push(link) },
      createElement: () => ({})
    })

    expect(getHomeTemplateFontUrls(stylesheet)).toEqual([
      '/home-template-fonts/harmony-regular.woff2',
      '/home-template-fonts/geist-mono.woff2'
    ])
    await preloadKtrTemplateStylesheet('douyin/video-work')

    expect(requested).toEqual([getHomeTemplateStylesheet('douyin/video-work')])
    expect(links).toEqual([
      {
        rel: 'prefetch',
        as: 'font',
        href: 'http://localhost:5175/home-template-fonts/harmony-regular.woff2',
        crossOrigin: 'anonymous'
      },
      {
        rel: 'prefetch',
        as: 'font',
        href: 'http://localhost:5175/home-template-fonts/geist-mono.woff2',
        crossOrigin: 'anonymous'
      }
    ])
  })

  it('spreads showcase preload requests across the loading sequence in page order', () => {
    expect(getHomeTemplatePreloadDelay('douyin/video-work')).toBe(0)
    expect(getHomeTemplatePreloadDelay('douyin/comment')).toBeGreaterThan(0)
    expect(getHomeTemplatePreloadDelay('other/help')).toBeGreaterThan(getHomeTemplatePreloadDelay('other/live-photo-tip'))
    expect(getHomeTemplatePreloadDelay('unlisted/template')).toBe(0)
  })

  it('disables browser caching for generated KTR resources during development', () => {
    expect(getHomeTemplateCacheControl(true)).toBe('no-store')
    expect(getHomeTemplateCacheControl(false)).toBe('public, max-age=3600, stale-while-revalidate=86400')
  })

  it('limits stylesheet preloads so a large preview catalog cannot monopolize the connection pool', async () => {
    let active = 0
    let peak = 0
    const releases: Array<() => void> = []
    vi.stubGlobal(
      'fetch',
      async () =>
        new Promise<Response>((resolve) => {
          active++
          peak = Math.max(peak, active)
          releases.push(() => {
            active--
            resolve(new Response(''))
          })
        })
    )

    const jobs = ['bilibili/bangumi', 'bilibili/comment', 'bilibili/dynamic/DYNAMIC_TYPE_ARTICLE', 'bilibili/dynamic/DYNAMIC_TYPE_AV'].map(
      preloadKtrTemplateStylesheet
    )
    await vi.waitFor(() => expect(releases).toHaveLength(2))
    expect(peak).toBe(2)

    for (let index = 0; index < jobs.length; index++) {
      releases[index]!()
      if (index + 1 < jobs.length) await vi.waitFor(() => expect(releases).toHaveLength(Math.min(index + 3, jobs.length)))
    }
    await Promise.all(jobs)
    expect(active).toBe(0)
    expect(peak).toBe(2)
  })

  it('uses the avatars package ordered-dither renderer for deterministic avatar vectors', () => {
    const first = createHomeDitherCellsMarkup('douyin-creator-avatar', 72)
    const second = createHomeDitherCellsMarkup('douyin-creator-avatar', 72)
    const colors = [...new Set(first.match(/#[\da-f]{6}/gi) ?? [])].map((color) => color.toLowerCase())
    const calmPalettes = new Set([
      '#17252a',
      '#34535a',
      '#66837e',
      '#a69b7c',
      '#d2c3a3',
      '#1f2633',
      '#425a70',
      '#7895a3',
      '#c29c7a',
      '#dec8a2',
      '#28232a',
      '#5e4750',
      '#91736f',
      '#bd9a77',
      '#ded0b5'
    ])

    expect(first).toBe(second)
    expect(Number(/data-dither-cells="(\d+)"/.exec(first)?.[1])).toBeGreaterThan(64)
    expect((first.match(/M-?\d/g) ?? []).length).toBeGreaterThan(64)
    expect(colors.length).toBeGreaterThan(1)
    expect(colors.every((color) => calmPalettes.has(color))).toBe(true)
    expect(first).not.toMatch(/<(?:image|canvas)\b|data:image\//i)
  })

  it('uses the avatars package mesh-gradient renderer for media placeholders', () => {
    const first = createHomeMeshGradientMarkup('douyin-video-cover')
    const second = createHomeMeshGradientMarkup('douyin-video-cover')
    const colors = [...new Set(first.match(/#[\da-f]{6}/gi) ?? [])].map((color) => color.toLowerCase())
    const calmPalettes = new Set([
      '#17252a',
      '#34535a',
      '#66837e',
      '#a69b7c',
      '#d2c3a3',
      '#1f2633',
      '#425a70',
      '#7895a3',
      '#c29c7a',
      '#dec8a2',
      '#28232a',
      '#5e4750',
      '#91736f',
      '#bd9a77',
      '#ded0b5',
      '#090a10'
    ])

    expect(first).toBe(second)
    expect(first).toContain('<radialGradient')
    expect(first).toContain('gradientUnits="userSpaceOnUse"')
    expect(first).toContain('data-home-scene-artwork="true"')
    expect(first).toMatch(/<path\b/)
    expect(colors.length).toBeGreaterThan(1)
    expect(colors.every((color) => calmPalettes.has(color))).toBe(true)
    expect(first).not.toMatch(/<(?:image|canvas)\b|data:image\//i)
  })

  it('draws a crisp QR-style vector placeholder with finder patterns instead of a cover gradient', () => {
    const markup = createHomeQrCodeMarkup('bilibili-login')

    expect(markup).toContain('data-home-qr-illustration="true"')
    expect(markup.match(/data-qr-finder-pattern/g)).toHaveLength(3)
    expect(markup).toContain('shape-rendering="crispEdges"')
    expect(markup).toContain('fill="#ffffff"')
    expect(markup).toContain('fill="#111827"')
    expect(markup).not.toContain('data-home-scene-artwork')
  })

  it('randomizes the QR illustration on page refresh without turning it into a scannable login code', () => {
    const qr = `<svg width="1024" height="1024" viewBox="0 0 1024 1024" data-ktr-media-placeholder="" data-ktr-media-generator="qr-matrix" data-ktr-qr-placeholder="" data-ktr-media-seed="120"><g data-home-qr-illustration="true"><path d="M0 0h24v24z"/></g></svg>`
    const firstPage = randomizeHomeTemplateMediaMarkup(qr, 'page-one')
    const refreshedPage = randomizeHomeTemplateMediaMarkup(qr, 'page-two')

    expect(firstPage).not.toBe(refreshedPage)
    expect(randomizeHomeTemplateMediaMarkup(qr, 'page-one')).toBe(firstPage)
    expect(firstPage).toContain('data-ktr-qr-placeholder=""')
    expect(firstPage).toContain('data-qr-finder-pattern="top-left"')
    expect(firstPage.match(/data-qr-finder-pattern/g)).toHaveLength(3)
    expect(firstPage).not.toMatch(/<(?:image|canvas)\b|data:image\//i)
  })

  it('distinguishes avatar slots from QR codes and ordinary cover art', () => {
    expect(isHomeAvatarMedia('https://skeleton.invalid/128/128/douyin-creator-avatar', '', 'h-20 w-20 rounded-full')).toBe(true)
    expect(isHomeAvatarMedia('https://skeleton.invalid/1024/1024/qr-code', '分享二维码', 'rounded-full')).toBe(false)
    expect(isHomeAvatarMedia('https://skeleton.invalid/720/1280/douyin-video-cover', '视频封面', 'rounded-2xl')).toBe(false)
  })

  it('applies dither avatars and generated gradients to the real KTR component output', async () => {
    const html = await renderHomeTemplatePreview('douyin/comment', 'dark')
    const randomized = randomizeHomeTemplateMediaMarkup(html, 'page-one')

    expect(html).toContain('data-ktr-avatar-dither')
    expect(html).toContain('data-ktr-media-generator="mesh-gradient"')
    expect(html).not.toMatch(/<(?:img|video)\b|data:image\//i)
    expect(randomized).not.toBe(html)
    expect(randomized.match(/data-ktr-media-placeholder/g)).toHaveLength(html.match(/data-ktr-media-placeholder/g)!.length)
    expect(randomized.match(/data-ktr-media-seed="\d+"/g)).toHaveLength(html.match(/data-ktr-media-placeholder/g)!.length)
    expect(randomizeHomeTemplateMediaMarkup(randomized, 'page-one')).toBe(randomized)
  }, 60_000)

  it.each(['douyin/video-work', 'bilibili/videoInfo'])(
    'fills every original media viewport in %s without stretching the generated artwork',
    async (route) => {
      const html = await renderHomeTemplatePreview(route, 'dark')
      const media = [...html.matchAll(/<svg\b([^>]*\bdata-ktr-media-placeholder\b[^>]*)>([\s\S]*?)<\/svg>/g)]

      expect(media.length).toBeGreaterThan(0)
      expect(media.some(([, attributes]) => !/viewBox="0 0 (\d+) \1"/.test(attributes!))).toBe(true)
      expect(media.some(([, attributes]) => attributes!.includes('data-ktr-avatar-dither'))).toBe(true)

      for (const [, attributes, markup] of media) {
        if (attributes!.includes('data-ktr-qr-placeholder')) {
          expect(attributes).toContain('data-ktr-media-generator="qr-matrix"')
          expect(markup).toContain('data-home-qr-illustration="true"')
          continue
        }

        const dimensions = /viewBox="0 0 (\d+) (\d+)"/.exec(attributes!)!
        const viewport = /^<svg\b([^>]*)>/.exec(markup!)?.[1]

        // A nested SVG maps the 256px algorithm onto the original media dimensions.
        // Centered slice fills portrait/landscape slots while keeping dither cells square.
        expect(viewport).toBeDefined()
        expect(viewport).toContain(`width="${dimensions[1]}"`)
        expect(viewport).toContain(`height="${dimensions[2]}"`)
        expect(viewport).toContain('viewBox="0 0 256 256"')
        expect(viewport).toContain('preserveAspectRatio="xMidYMid slice"')
      }

      expect(html).not.toMatch(
        /data-ktr-media-placeholder[^>]*viewBox="0 0 (?:[1-9]\d*) (?:[1-9]\d*)"[^>]*>[\s\S]{0,80}<rect x="(?:-)?(?:1\d{2,}|2\d{2,})/
      )
    },
    60_000
  )

  it('renders the Bilibili login QR slot with an illustrative matrix instead of a landscape media placeholder', async () => {
    const html = await renderHomeTemplatePreview('bilibili/qrcodeImg', 'dark')

    expect(html).toContain('data-ktr-qr-placeholder=""')
    expect(html).toContain('data-home-qr-illustration="true"')
    expect(html).toContain('data-qr-finder-pattern')
    expect(html).toContain('二维码样式示意')
    expect(html).not.toContain('此二维码 120 秒内有效')
  }, 60_000)
})
