import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { TemplateShowcaseCard } from '../components/home/TemplateShowcaseCard'
import { KTR_TEMPLATE_ROUTES, SHOWCASE_ITEMS } from '../lib/home-data'
import { getHomeTemplateComposedOffset, getHomeTemplateFocusOffset, getHomeTemplateFocusView } from '../lib/home-template-focus'

// Raster loading is independent of the card's copy/sticky layout contract.
vi.mock('../components/home/KtrTemplatePreview', () => ({ KtrTemplatePreview: () => null }))

const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../core/ktr/template')

describe('docs homepage KTR showcase', () => {
  it('covers every checked-in KTR route exactly once', () => {
    const routes = KTR_TEMPLATE_ROUTES.map(({ route }) => route)

    const registry = readFileSync(new URL('../../core/.ktr/template-registry.ts', import.meta.url), 'utf8')
    const registeredRoutes = [...registry.matchAll(/^\s+'([^']+)': template_\w+,?$/gm)].map((match) => match[1])

    expect(routes).toHaveLength(registeredRoutes.length)
    expect([...routes].sort()).toEqual(registeredRoutes.sort())
    expect(new Set(routes).size).toBe(routes.length)
    expect(routes).toContain('douyin/video-work')
    expect(KTR_TEMPLATE_ROUTES.find(({ route }) => route === 'other/help')?.label).toBe('命令帮助')
    expect(routes).toContain('statistics/global')
    expect(routes).toContain('bilibili/dynamic/DYNAMIC_TYPE_DRAW')
  })

  it('routes each featured case to a real template component and has no source-photo field', () => {
    const knownRoutes = new Set(KTR_TEMPLATE_ROUTES.map(({ route }) => route))

    expect(SHOWCASE_ITEMS.length).toBeGreaterThanOrEqual(5)
    for (const item of SHOWCASE_ITEMS) {
      expect(knownRoutes.has(item.templateRoute), item.id).toBe(true)
      expect(existsSync(path.join(TEMPLATE_ROOT, item.templateRoute, 'index.tsx')), item.id).toBe(true)
      expect('src' in item).toBe(false)
    }
  })

  it('shows only one distinctive multi-level comment template instead of one for every platform', () => {
    const routes = SHOWCASE_ITEMS.flatMap((item) => item.panels.map((panel) => panel.templateRoute))

    expect(routes.filter((route) => /\/comment$/.test(route))).toEqual(['douyin/comment'])
  })

  it('labels the Douyin subscription screen by what it actually shows', () => {
    const item = SHOWCASE_ITEMS.find(({ templateRoute }) => templateRoute === 'douyin/userlist')
    const route = KTR_TEMPLATE_ROUTES.find(({ route }) => route === 'douyin/userlist')

    expect(item?.label).toBe('推送订阅')
    expect(item?.phrase).toBe('订阅对象和推送类型，一页看全')
    expect(route?.label).toBe('推送订阅')
  })

  it('presents more distinct templates with an emphasis on Douyin and Bilibili', () => {
    const routes = SHOWCASE_ITEMS.flatMap((item) => item.panels.map((panel) => panel.templateRoute))

    expect(routes.length).toBeGreaterThanOrEqual(Math.floor(KTR_TEMPLATE_ROUTES.length / 2))
    expect(new Set(routes).size).toBe(routes.length)
    expect(routes.filter((route) => route.startsWith('douyin/')).length).toBeGreaterThanOrEqual(8)
    expect(routes.filter((route) => route.startsWith('bilibili/')).length).toBeGreaterThanOrEqual(7)
    expect(routes).toContain('other/live-photo-tip')
    expect(routes).toContain('douyin/live')
    expect(routes).toContain('douyin/recommend-list')
    expect(routes).toContain('bilibili/dynamic/DYNAMIC_TYPE_FORWARD')
    expect(routes).toContain('bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD')
    expect(routes).toContain('bilibili/dynamic/DYNAMIC_TYPE_WORD')
    expect(SHOWCASE_ITEMS.every((item) => item.panels.length === 1)).toBe(true)
    expect(SHOWCASE_ITEMS.every((item) => item.templateHeight >= 1200)).toBe(true)
    expect(new Set(SHOWCASE_ITEMS.map((item) => item.colClass.match(/md:col-start-(\d+)/)?.[1])).size).toBeGreaterThan(3)
  })

  it('pairs each desktop template with one distinctive short phrase instead of a paragraph', () => {
    const phrases = SHOWCASE_ITEMS.map(({ phrase }) => phrase.trim())
    expect(phrases.every((phrase) => phrase.length >= 5 && phrase.length <= 16)).toBe(true)
    expect(new Set(phrases).size).toBe(phrases.length)

    for (const [index, item] of SHOWCASE_ITEMS.entries()) {
      const template = KTR_TEMPLATE_ROUTES.find(({ route }) => route === item.templateRoute)!
      const html = renderToStaticMarkup(createElement(TemplateShowcaseCard, { item, template, index }))
      expect(html.split(item.phrase), item.id).toHaveLength(2)
      expect(html, item.id).toMatch(/<figure[^>]*><div data-home-gallery-sticky[^>]*><p[^>]*data-home-gallery-scroll-copy/)
      expect(html, item.id).toContain('data-home-reveal="lines"')
    }
  })

  it('starts loading homepage copy motion while the four-shot loader is still drawing', () => {
    const orchestratedHome = readFileSync(new URL('../components/home/OrchestratedHome.tsx', import.meta.url), 'utf8')
    const preload = orchestratedHome.indexOf("const homeContentMotion = import('@/lib/home-content-motion')")
    const drawingGate = orchestratedHome.indexOf('waitForHomeDrawing(loadProgress, controller.signal)')

    expect(preload).toBeGreaterThanOrEqual(0)
    expect(preload).toBeLessThan(drawingGate)
  })

  it('keeps measured native heights for short templates so they never reserve phantom scroll distance', () => {
    const byRoute = new Map(SHOWCASE_ITEMS.map((item) => [item.templateRoute, item.templateHeight]))

    expect(byRoute.get('bilibili/qrcodeImg')).toBe(2502)
    expect(byRoute.get('douyin/userlist')).toBe(1284)
    expect(byRoute.get('other/live-photo-tip')).toBe(1748)
    expect(byRoute.get('douyin/live')).toBe(3779)
    expect(byRoute.get('douyin/recommend-list')).toBe(1364)
    expect(byRoute.get('bilibili/dynamic/DYNAMIC_TYPE_FORWARD')).toBe(5369)
    expect(byRoute.get('bilibili/dynamic/DYNAMIC_TYPE_LIVE_RCMD')).toBe(2056)
    expect(byRoute.get('bilibili/dynamic/DYNAMIC_TYPE_WORD')).toBe(2010)

    const preview = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')
    expect(preview).toContain('const readingTravel = measuredTravel')
    expect(preview).not.toContain('Math.max(reservedTravel, measuredTravel)')
  })

  it('places a small number of working documentation links between templates rather than on each card', () => {
    const withLinks = SHOWCASE_ITEMS.map((item, index) => ({
      index,
      link: (item as { docLink?: { href: string; label: string } }).docLink
    })).filter((item) => item.link)

    expect(withLinks.length).toBeGreaterThanOrEqual(2)
    expect(withLinks.length).toBeLessThanOrEqual(Math.floor(SHOWCASE_ITEMS.length / 3))
    for (const [index, entry] of withLinks.entries()) {
      expect(entry.link?.label).toBeTruthy()
      expect(existsSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), `../content${entry.link?.href}.mdx`))).toBe(true)
      if (index > 0) expect(entry.index - withLinks[index - 1]!.index).toBeGreaterThanOrEqual(3)
    }
  })

  it('uses portrait viewports without duplicating the same template as a second crop', () => {
    const knownRoutes = new Set(KTR_TEMPLATE_ROUTES.map(({ route }) => route))
    const items = SHOWCASE_ITEMS as Array<
      (typeof SHOWCASE_ITEMS)[number] & {
        panels?: Array<{
          templateRoute: string
          role: string
          aspectRatio: number
          webgl: boolean
          focusText?: string
        }>
      }
    >

    for (const item of items) {
      expect(item.panels?.length, item.id).toBeGreaterThan(0)
      for (const panel of item.panels ?? []) {
        expect(knownRoutes.has(panel.templateRoute), `${item.id}:${panel.templateRoute}`).toBe(true)
        expect(panel.aspectRatio).toBeGreaterThan(0)
        expect(panel.aspectRatio).toBeLessThan(1)
      }
    }

    const comments = items.find(({ templateRoute }) => templateRoute === 'douyin/comment')
    expect(comments?.panels).toEqual([expect.objectContaining({ templateRoute: 'douyin/comment', role: 'primary', webgl: true })])
  })

  it('keeps the focused KTR window inside the template and places the selected content in the requested viewport position', () => {
    expect(getHomeTemplateFocusOffset({ rootHeight: 4200, targetTop: 3000, viewportHeight: 900, targetPosition: 0.4 })).toBe(2640)
    expect(getHomeTemplateFocusOffset({ rootHeight: 1400, targetTop: 1390, viewportHeight: 900, targetPosition: 0.4 })).toBe(500)
    expect(getHomeTemplateFocusOffset({ rootHeight: 800, targetTop: 400, viewportHeight: 900 })).toBe(0)
  })

  it('returns the showcase to top on a full homepage document load before browser restoration', async () => {
    const homeLoading = (await import('../lib/home-loading')) as typeof import('../lib/home-loading') & {
      HOME_SCROLL_RESET_SCRIPT?: string
      resetHomeScrollOnEntry?: (
        pathname: string,
        history: { scrollRestoration: string },
        scrollTo: (x: number, y: number) => void
      ) => () => void
    }
    const { HOME_SCROLL_RESET_SCRIPT, resetHomeScrollOnEntry } = homeLoading
    expect(HOME_SCROLL_RESET_SCRIPT).toBeTypeOf('string')
    expect(resetHomeScrollOnEntry).toBeTypeOf('function')
    if (!HOME_SCROLL_RESET_SCRIPT || !resetHomeScrollOnEntry) return

    const { runInNewContext } = await import('node:vm')
    const homeHistory = { scrollRestoration: 'auto' }
    const homeCalls: unknown[][] = []
    runInNewContext(HOME_SCROLL_RESET_SCRIPT, {
      window: { location: { pathname: '/' }, scrollTo: (...args: unknown[]) => homeCalls.push(args) },
      history: homeHistory
    })
    expect(homeHistory.scrollRestoration).toBe('manual')
    expect(homeCalls).toEqual([[0, 0]])

    const docsHistory = { scrollRestoration: 'auto' }
    const docsCalls: unknown[][] = []
    runInNewContext(HOME_SCROLL_RESET_SCRIPT, {
      window: { location: { pathname: '/docs/guide/usage' }, scrollTo: (...args: unknown[]) => docsCalls.push(args) },
      history: docsHistory
    })
    expect(docsHistory.scrollRestoration).toBe('auto')
    expect(docsCalls).toEqual([])
    resetHomeScrollOnEntry('/', homeHistory, (...args) => homeCalls.push(args))()
    expect(homeHistory.scrollRestoration).toBe('auto')
  })

  it('magnifies a deep reply without rescaling or rearranging the original template layout', () => {
    expect(
      getHomeTemplateFocusView({
        rootWidth: 1440,
        rootHeight: 6540,
        viewportWidth: 360,
        viewportHeight: 600,
        targetX: 900,
        targetY: 4200,
        targetPosition: 0.4,
        zoom: 2
      })
    ).toEqual({ scale: 0.5, x: 540, y: 3720, visibleHeight: 1200 })
  })

  it('clamps magnified crops at either edge so no blank area can enter the viewport', () => {
    const viewport = { rootWidth: 1440, rootHeight: 6540, viewportWidth: 360, viewportHeight: 600, zoom: 2 }

    expect(getHomeTemplateFocusView({ ...viewport, targetX: 10, targetY: 20 })).toEqual({
      scale: 0.5,
      x: 0,
      y: 0,
      visibleHeight: 1200
    })
    expect(getHomeTemplateFocusView({ ...viewport, targetX: 1430, targetY: 6530 })).toEqual({
      scale: 0.5,
      x: 720,
      y: 5340,
      visibleHeight: 1200
    })
  })

  it('turns the footer command poster into a landscape scroll-through canvas without removing its shared gallery frame', () => {
    const footer = readFileSync(new URL('../components/home/BottomSpacerSection.tsx', import.meta.url), 'utf8')
    const preview = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')
    const canvas = readFileSync(new URL('../components/home/HomeGalleryCanvas.tsx', import.meta.url), 'utf8')

    expect(footer).toContain('data-home-case-card="command-help"')
    expect(footer).toContain('data-home-gallery-sticky className="sticky top-[10svh] w-full"')
    expect(footer).toContain('data-home-gallery-frame')
    expect(footer).toContain('data-home-gallery-media')
    expect(footer).toContain('data-ratio={16 / 9}')
    expect(footer).toContain('aspect-video')
    expect(footer).toContain('w-[min(100%,120svh,1120px)]')
    expect(footer).toContain('scrollWithPage')
    expect(footer).toContain('scrubOnHover')
    expect(footer).not.toContain('data-home-gallery-scrubber')
    expect(footer).not.toContain('data-home-gallery-progress')
    expect(footer).not.toContain('阅读进度')
    expect(footer).toContain('aria-describedby="home-command-help-description"')
    expect(footer).toContain('id="home-command-help-description"')
    expect(preview).not.toContain('data-home-gallery-scrubber')
    expect(preview).not.toContain('data-home-gallery-progress')
    expect(preview).not.toContain('syncScrubber')
    expect(preview).not.toContain('scrubberDragging')
    expect(footer).toContain('#kkk帮助')
    expect(footer).toContain('#kkk全局解析统计')
    expect(preview).toContain('dataset.homeGalleryFocusOffset')
    expect(preview).toContain('const applyDirect = () => {')
    expect(preview).toContain('applyDirect()')
    expect(preview).toContain('getHomeGalleryHoverScrollOffset(progress, motion.maxOffset, window.innerHeight, motion.scale)')
    expect(preview).toContain("window.addEventListener('home-gallery-layout-change', refreshPageWindow)")
    expect(preview).toContain("window.removeEventListener('home-gallery-layout-change', refreshPageWindow)")
    expect(canvas).toContain('combineHomeGalleryScrollOffset')
  })

  it('composes the DOM fallback page and pointer offsets without clipping the template ends', () => {
    expect(getHomeTemplateComposedOffset({ baseOffset: 80, pageOffset: 200, interactionOffset: 35, maxOffset: 900 })).toBe(315)
    expect(getHomeTemplateComposedOffset({ baseOffset: 20, pageOffset: -80, interactionOffset: -40, maxOffset: 900 })).toBe(0)
    expect(getHomeTemplateComposedOffset({ baseOffset: 860, pageOffset: 120, interactionOffset: 40, maxOffset: 900 })).toBe(900)
  })

  it('presents installation docs and GitHub as clear pill actions while leaving the changelog secondary', () => {
    const footer = readFileSync(new URL('../components/home/BottomSpacerSection.tsx', import.meta.url), 'utf8')

    expect(footer).toContain('href="/docs/guide/quick-start"')
    expect(footer).toContain('href="https://github.com/ikenxuan/karin-plugin-kkk"')
    expect(footer).toContain('rounded-full bg-[#f4f2ed]')
    expect(footer).toContain('rounded-full border border-white/28')
    expect(footer.match(/transition-\[translate,[^\]]+\]/g)).toHaveLength(2)
    expect(footer.match(/[@]media\(hover:hover\)_and_\(pointer:fine\)\]:group-hover:translate-x-0\.5/g)).toHaveLength(2)
    expect(footer.match(/hover:drop-shadow-\[0_6px_/g)).toHaveLength(2)
    expect(footer).toContain('active:scale-[0.985]')
    expect(footer.match(/motion-reduce:translate-y-0/g)).toHaveLength(2)
    expect(footer).toContain('href="/changelog"')
  })

  it('displays templates directly without an extra detail dialog or case button', () => {
    const gallery = readFileSync(new URL('../components/home/CasesGallerySection.tsx', import.meta.url), 'utf8')
    const card = readFileSync(new URL('../components/home/TemplateShowcaseCard.tsx', import.meta.url), 'utf8')

    expect(gallery).not.toContain('HomeDialog')
    expect(gallery).not.toContain('onSelect=')
    expect(card).not.toContain('aria-haspopup="dialog"')
    expect(card).not.toContain('查看案例')
  })

  it('keeps the original KTR media layout classes and uses CSS-only media replacements', () => {
    const template = readFileSync(path.join(TEMPLATE_ROOT, 'douyin/video-work/components/VideoWork.tsx'), 'utf8')
    const preview = readFileSync(new URL('../lib/home-template-preview.ts', import.meta.url), 'utf8')

    expect(template).toContain('className="relative -mx-20 mt-12 overflow-visible"')
    expect(template).toContain('className="relative z-10 block h-auto w-full drop-shadow-xl"')
    expect(preview).toContain('data-ktr-media-placeholder')
    expect(preview).toContain('backgroundImage:')
    expect(preview).not.toContain('data:image/')
  })

  it('isolates original KTR markup in a frame with its shared stylesheet', () => {
    const preview = readFileSync(new URL('../lib/home-template-preview.ts', import.meta.url), 'utf8')
    const card = readFileSync(new URL('../components/home/TemplateShowcaseCard.tsx', import.meta.url), 'utf8')
    const renderer = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')

    expect(preview).toContain("const TEMPLATE_STYLE_PATH = path.join(KTR_TEMPLATE_ROOT, 'style.css')")
    expect(preview).toContain('compileHomeTemplateStyles')
    expect(card).toContain('<KtrTemplatePreview')
    expect(card).not.toContain('TemplateSkeleton')
    expect(renderer).toContain('<iframe')
    expect(renderer).toContain('srcDoc={documentMarkup}')
    const sharedDocument = readFileSync(new URL('../lib/home-ktr-document.ts', import.meta.url), 'utf8')
    expect(sharedDocument).toContain("'/home-template-previews/style.css'")
    expect(sharedDocument).toContain("'/api/home-template/styles'")
    expect(renderer).not.toContain('background:#0d0e12')
    expect(renderer).toContain('data-home-gallery-template-height')
    expect(renderer).not.toContain('dangerouslySetInnerHTML')
    expect(readFileSync(new URL('../lib/home-ktr-texture.ts', import.meta.url), 'utf8')).toContain('createKtrTemplateCanvas')
  })

  it('keeps gallery previews free of added borders and opaque backplates', () => {
    const card = readFileSync(new URL('../components/home/TemplateShowcaseCard.tsx', import.meta.url), 'utf8')
    const preview = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')
    const texture = readFileSync(new URL('../lib/home-ktr-texture.ts', import.meta.url), 'utf8')

    expect(card).not.toContain('border border-white/[0.14]')
    expect(preview).not.toContain('bg-[radial-gradient')
    expect(preview).not.toContain('background:#0d0e12')
    expect(texture).not.toContain('background:#0d0e12')
    const shaders = readFileSync(new URL('../lib/home-gallery-shaders.ts', import.meta.url), 'utf8')
    expect(shaders).toContain('vec4 sampleImage(vec2 q, vec2 gx, vec2 gy)')
    expect(shaders).toContain('float alpha = uAlpha * media.a')
    expect(shaders).toContain('fragColor = vec4(color * alpha, alpha)')
  })

  it('scales the rounded KTR viewport and its WebGL frame together without mobile case-switch controls', () => {
    const renderer = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')
    const card = readFileSync(new URL('../components/home/TemplateShowcaseCard.tsx', import.meta.url), 'utf8')

    expect(renderer).toContain('getHomeGalleryFrameCornerRadius(previewWidth)')
    expect(renderer).toContain('viewport.style.borderRadius = cornerRadius')
    expect(renderer).toContain('galleryFrame.style.borderRadius = cornerRadius')
    expect(card).toContain('data-home-gallery-frame')
    expect(card).toContain('aspect-[var(--panel-ratio)]')
    expect(card).not.toContain('mobilePanelActive')
    expect(card).not.toContain('取景切换')
  })

  it('sizes each sticky journey to its measured content overflow and refreshes page geometry', () => {
    const renderer = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')
    const card = readFileSync(new URL('../components/home/TemplateShowcaseCard.tsx', import.meta.url), 'utf8')
    const canvas = readFileSync(new URL('../components/home/HomeGalleryCanvas.tsx', import.meta.url), 'utf8')
    const home = readFileSync(new URL('../components/home/OrchestratedHome.tsx', import.meta.url), 'utf8')
    const gallerySection = readFileSync(new URL('../components/home/CasesGallerySection.tsx', import.meta.url), 'utf8')

    expect(renderer).toContain('getHomeGalleryReadingTravel(height, visibleHeight, scale)')
    expect(renderer).toContain("track.style.setProperty('--home-sticky-height', nextStickyHeight)")
    expect(card).toContain('var(--home-read-travel,0px)')
    expect(card).toContain('var(--home-sticky-height,75svh)')
    expect(canvas).toContain("window.addEventListener('home-gallery-layout-change', requestMeasure)")
    expect(home).toContain("window.addEventListener('home-gallery-layout-change', refreshLayout)")
    expect(home).toContain('createHomeLayoutRefreshScheduler')
    expect(home).toContain('layoutRefresh.noteScroll()')
    expect(home).toContain('worldJourneyAnchor')
    expect(gallerySection).toContain('useLayoutEffect')
    expect(card).toContain('data-home-template-height-estimate={item.templateHeight}')
    expect(gallerySection).toContain('getHomeGalleryReadingTravel')
  })

  it('hands the preview to WebGL atomically instead of compositing two translucent copies', () => {
    const canvas = readFileSync(new URL('../components/home/HomeGalleryCanvas.tsx', import.meta.url), 'utf8')

    expect(canvas).toContain('uniforms.uAlpha.value = 1')
    expect(canvas).toContain("frame.media.style.visibility = 'hidden'")
    expect(canvas).toContain("frame.media.style.removeProperty('visibility')")
    expect(canvas).not.toContain('readyAt')
    expect(canvas).not.toContain('p * p * (3 - 2 * p)')
  })

  it('finishes selected KTR raster work behind the loader instead of doing it on first scroll', () => {
    const canvas = readFileSync(new URL('../components/home/HomeGalleryCanvas.tsx', import.meta.url), 'utf8')
    const preview = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')
    const raster = readFileSync(new URL('../lib/home-ktr-texture.ts', import.meta.url), 'utf8')
    const experience = readFileSync(new URL('../components/home/HomeExperience.tsx', import.meta.url), 'utf8')

    const home = readFileSync(new URL('../components/home/OrchestratedHome.tsx', import.meta.url), 'utf8')
    expect(home).toContain('<HomeGalleryCanvas rootRef={mainRef} />')
    expect(home).not.toContain('!loading && <HomeGalleryCanvas')
    expect(canvas).toContain('renderer.compileAsync(scene, camera)')
    expect(canvas).toContain('loadProgress?.galleryPrepared(count / targetFrames.size)')
    expect(canvas).toContain(
      "const targetFrames = new Set(frames.filter((frame) => frame.node.hasAttribute('data-home-gallery-critical')))"
    )
    expect(canvas).toContain("getComputedStyle(frame.node).display !== 'none'")
    expect(canvas).toContain("attributeFilter: ['data-mobile-active']")
    expect(canvas).toContain('canPrepareHomeGallery(loadProgress)')
    expect(canvas).toContain('watchGalleryTargets()')
    expect(canvas).toContain('createHomeGalleryPreparationQueue(controller.signal)')
    expect(canvas).toContain('createKtrTemplateCanvas(\n          frame.route')
    expect(preview).toContain('getHomeTemplatePreloadRootMargin(window.innerHeight)')
    expect(preview).toContain("viewport.dispatchEvent(new CustomEvent('home-ktr-ready', { bubbles: true }))")
    expect(preview).toContain('getHomeGalleryPanelWidth({')
    expect(preview).toContain('if (!templateRoot || disposed) return')
    expect(raster).not.toContain('for (const tile of tiles)')
    expect(raster).toContain('await image.decode()')
    expect(raster).toContain('context.getImageData(0, 0, 1, 1)')
    expect(raster).not.toContain('html2canvas')
    expect(raster).not.toContain('window.requestIdleCallback(() => resolve(), { timeout: 250 })')
    expect(experience).toContain('preloadHomeWorldAssets(progress, controller.signal)')
    expect(experience).toContain('clearHomeAssetRequestCache()')
  })

  it('captures the focus animation ref for effect cleanup', () => {
    const renderer = readFileSync(new URL('../components/home/KtrTemplatePreview.tsx', import.meta.url), 'utf8')

    expect(renderer).toContain('const focusMotion = focusMotionRef.current')
    expect(renderer).toContain('cancelAnimationFrame(focusMotion.frame)')
  })
})
