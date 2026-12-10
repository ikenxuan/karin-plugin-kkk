import { afterEach, describe, expect, it, vi } from 'vitest'

import * as galleryPresentation from '../lib/home-gallery-presentation'
import {
  getHomeGalleryReadingTravel,
  getHomeGalleryPanelWidth,
  getHomeGalleryFrameCornerRadius,
  combineHomeGalleryScrollOffset,
  getHomeGalleryHoverScrollOffset,
  getHomeGalleryScrollView,
  getHomeGalleryStickyOffset,
  getHomeGalleryStickyTextTop,
  getHomeCopyCharacterScreenPosition,
  crossedHomeGalleryStickyTextRevealRange
} from '../lib/home-gallery-presentation'
import { homeGalleryFragmentShader } from '../lib/home-gallery-shaders'
import { getKtrTemplateRasterSize, selectKtrTemplateFontFaces } from '../lib/home-ktr-texture'
import * as templateFocus from '../lib/home-template-focus'
import { shouldResumeHomeTemplatePageReading } from '../lib/home-template-focus'

describe('home gallery scroll presentation', () => {
  afterEach(() => vi.useRealTimers())

  it('defers gallery geometry refresh until scrolling has genuinely settled', () => {
    const createScheduler = (
      galleryPresentation as typeof galleryPresentation & {
        createHomeLayoutRefreshScheduler?: (
          refresh: () => void,
          delay?: number
        ) => {
          request: () => void
          noteScroll: () => void
          cancel: () => void
        }
      }
    ).createHomeLayoutRefreshScheduler
    expect(createScheduler).toBeTypeOf('function')
    if (!createScheduler) return

    vi.useFakeTimers()
    const refresh = vi.fn()
    const scheduler = createScheduler(refresh, 180)
    scheduler.request()
    vi.advanceTimersByTime(120)
    scheduler.noteScroll()
    vi.advanceTimersByTime(179)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)

    scheduler.request()
    scheduler.cancel()
    vi.advanceTimersByTime(180)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps a visible deceleration tail so the final scroll distance is not compressed into a few frames', () => {
    const ease = (galleryPresentation as typeof galleryPresentation & { easeHomeScroll?: (progress: number) => number }).easeHomeScroll
    expect(ease).toBeTypeOf('function')
    if (!ease) return

    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
    expect(ease(0.8)).toBeCloseTo(0.96, 8)
    expect(ease(-1)).toBe(0)
    expect(ease(2)).toBe(1)
  })

  it('only reserves page travel for the scaled content below the template viewport', () => {
    const getTravel = (
      galleryPresentation as typeof galleryPresentation & {
        getHomeGalleryReadingTravel?: (rootHeight: number, visibleHeight: number, scale: number) => number
      }
    ).getHomeGalleryReadingTravel

    expect(getTravel).toBeTypeOf('function')
    if (!getTravel) return

    // The real live-photo tip: 1748 native pixels at 659/1440 scale fits in 915px.
    expect(getTravel(1748, 1748, 659 / 1440)).toBe(0)
    // The tall comment template must expose every remaining row at a readable 1:1 page pace.
    expect(getTravel(6547, 915 / (622 / 1440), 622 / 1440)).toBe(1913)
    expect(getTravel(1000, 1200, 0.4)).toBe(0)
    expect(getTravel(Number.NaN, 500, 0.4)).toBe(0)
    expect(getTravel(3000, 500, 0)).toBe(0)
  })

  it('reserves the same responsive KTR frame width for mobile-only hidden panels before they are selected', () => {
    expect(
      getHomeGalleryPanelWidth({
        stageWidth: 698,
        viewportHeight: 1307,
        ratio: 0.64,
        role: 'secondary',
        panelCount: 2,
        desktop: false
      })
    ).toBeCloseTo(552.06, 1)
    expect(
      getHomeGalleryPanelWidth({
        stageWidth: 800,
        viewportHeight: 900,
        ratio: 0.64,
        role: 'secondary',
        panelCount: 2,
        desktop: true
      })
    ).toBe(272)
    expect(
      getHomeGalleryPanelWidth({
        stageWidth: 600,
        viewportHeight: 1307,
        ratio: 0.68,
        role: 'primary',
        panelCount: 1,
        desktop: false
      })
    ).toBe(600)
  })

  it('uses measured overflow travel for real short and long showcase templates', () => {
    const scale = 586 / 1440
    const visibleHeight = 915 / scale

    expect(getHomeGalleryReadingTravel(2502, visibleHeight, scale)).toBe(104)
    expect(getHomeGalleryReadingTravel(1284, visibleHeight, scale)).toBe(0)
    expect(getHomeGalleryReadingTravel(3175, 915 / (622 / 1440), 622 / 1440)).toBe(457)
  })

  it('scales the KTR 80px corner radius with the 1440px template width', () => {
    expect(getHomeGalleryFrameCornerRadius(1440)).toBe(80)
    expect(getHomeGalleryFrameCornerRadius(720)).toBe(40)
    expect(getHomeGalleryFrameCornerRadius(0)).toBe(0)
  })

  it('clips the WebGL preview to the same anti-aliased rounded frame without constraining modal morphs', () => {
    expect(homeGalleryFragmentShader).toContain('float frameRadius = uFrame.x * (80.0 / 1440.0);')
    expect(homeGalleryFragmentShader).toContain('float frameCoverage = 1.0 - smoothstep(-frameAa, frameAa, frameDistance);')
    expect(homeGalleryFragmentShader).toContain('alpha *= frameCoverage;')
    expect(homeGalleryFragmentShader).toContain('if (uMorph > 0.5) {')
  })

  it('scrolls the original template from its top to its bottom as its frame crosses the page viewport', () => {
    const frame = { frameTop: 1200, frameHeight: 760, viewportHeight: 800, scrollRange: 0.52 }

    expect(getHomeGalleryScrollView({ ...frame, scrollY: 400 })).toEqual({ progress: 0, offsetY: 0.26 })
    const middle = getHomeGalleryScrollView({ ...frame, scrollY: 1200 })
    expect(middle.progress).toBeCloseTo(0.5128205128205128)
    expect(middle.offsetY).toBeCloseTo(-0.006666666666666654)
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 1960 })).toEqual({ progress: 1, offsetY: -0.26 })
  })

  it('keeps short templates centred and clamps overscroll outside the frame journey', () => {
    const frame = { frameTop: 1200, frameHeight: 760, viewportHeight: 800, scrollRange: 0 }

    expect(getHomeGalleryScrollView({ ...frame, scrollY: 0 })).toEqual({ progress: 0, offsetY: 0 })
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 5000 })).toEqual({ progress: 1, offsetY: 0 })
  })

  it('pans the whole tall template from its first line to its last over the complete viewport crossing', () => {
    const frame = { frameTop: 1200, frameHeight: 600, viewportHeight: 800, scrollRange: 0.6 }

    expect(getHomeGalleryScrollView({ ...frame, scrollY: 400 })).toEqual({ progress: 0, offsetY: 0.3 })
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 1100 })).toEqual({ progress: 0.5, offsetY: 0 })
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 1800 })).toEqual({ progress: 1, offsetY: -0.3 })
  })

  it('holds the first line until a sticky reading window arrives and reaches the final line before leaving', () => {
    const frame = { frameTop: 1200, frameHeight: 600, viewportHeight: 800, scrollRange: 0.6, scrollTravel: 1600 }

    expect(getHomeGalleryScrollView({ ...frame, scrollY: 800 })).toEqual({ progress: 0, offsetY: 0.3 })
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 1120 })).toEqual({ progress: 0, offsetY: 0.3 })
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 1920 })).toEqual({ progress: 0.5, offsetY: 0 })
    expect(getHomeGalleryScrollView({ ...frame, scrollY: 2720 })).toEqual({ progress: 1, offsetY: -0.3 })
    expect(getHomeGalleryStickyOffset({ ...frame, scrollY: 1920 })).toBe(800)
    expect(getHomeGalleryStickyOffset({ ...frame, scrollY: 4000 })).toBe(1600)
    expect(getHomeGalleryStickyOffset({ ...frame, scrollY: 800 })).toBe(0)
  })

  it('uses the same sticky reading offset for copy hit-testing as for the template canvas', () => {
    const reading = { frameTop: 1200, viewportHeight: 800, scrollTravel: 1600, textOffset: 224 }

    expect(getHomeGalleryStickyTextTop({ ...reading, scrollY: 800 })).toBe(624)
    expect(getHomeGalleryStickyTextTop({ ...reading, scrollY: 1120 })).toBe(304)
    expect(getHomeGalleryStickyTextTop({ ...reading, scrollY: 1920 })).toBe(304)
    expect(getHomeGalleryStickyTextTop({ ...reading, scrollY: 2720 })).toBe(304)
    expect(getHomeGalleryStickyTextTop({ ...reading, scrollY: 4000 })).toBe(-976)
    expect(getHomeGalleryStickyTextTop({ ...reading, scrollY: 1200, scrollTravel: 0 })).toBe(224)
  })

  it('keeps character hover coordinates aligned with sticky scroll and live line/word transforms', () => {
    const position = getHomeCopyCharacterScreenPosition({
      blockLeft: 43.2,
      blockTop: 342,
      characterX: 201.2,
      characterY: 27,
      lineOffsetY: 51.3,
      wordOffsetX: 12.4
    })
    expect(position.x).toBeCloseTo(256.8, 8)
    expect(position.y).toBeCloseTo(420.3, 8)
  })

  it('starts sticky caption motion only when its displayed box enters the viewport', () => {
    const position = { frameTop: 1200, scrollTravel: 1600, textOffset: 224, textHeight: 100 }
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: 0, currentScroll: 300, viewportHeight: 800 })).toBe(false)
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: 0, currentScroll: 700, viewportHeight: 800 })).toBe(true)
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: 0, currentScroll: 4000, viewportHeight: 800 })).toBe(true)
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: 3900, currentScroll: 4200, viewportHeight: 800 })).toBe(
      false
    )
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: 4000, currentScroll: 700, viewportHeight: 800 })).toBe(true)
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: 0, currentScroll: 300, viewportHeight: 800 })).toBe(false)
  })

  it('reveals already-crossed sticky copy on the first tick after mounting or a layout refresh', () => {
    const position = { frameTop: 1200, scrollTravel: 1600, textOffset: 224, textHeight: 100 }

    expect(
      crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: Number.NaN, currentScroll: 4000, viewportHeight: 800 })
    ).toBe(true)
    expect(crossedHomeGalleryStickyTextRevealRange({ position, previousScroll: Number.NaN, currentScroll: 300, viewportHeight: 800 })).toBe(
      false
    )
  })

  it('adds bounded hover browsing on top of page progress and returns cleanly to the scroll position', () => {
    expect(getHomeGalleryHoverScrollOffset(undefined, 3000, 800)).toBe(0)
    expect(getHomeGalleryHoverScrollOffset(0.5, 3000, 800)).toBe(0)
    expect(getHomeGalleryHoverScrollOffset(0, 3000, 800)).toBe(64)
    expect(getHomeGalleryHoverScrollOffset(1, 3000, 800)).toBe(-64)
    expect(getHomeGalleryHoverScrollOffset(-1, 3000, 800)).toBe(64)
    expect(getHomeGalleryHoverScrollOffset(0, 3000, 800, 0.5)).toBe(128)
    expect(getHomeGalleryHoverScrollOffset(0, 200, 800)).toBe(36)
    expect(getHomeGalleryHoverScrollOffset(0, 3000, 0)).toBe(0)

    expect(combineHomeGalleryScrollOffset(0.12, -0.05, 0.6)).toBeCloseTo(0.07)
    expect(combineHomeGalleryScrollOffset(0.24, 0.108, 0.6)).toBe(0.3)
    expect(combineHomeGalleryScrollOffset(-0.24, -0.108, 0.6)).toBe(-0.3)
  })

  it('maps a selected reading position to the combined page and interaction position', () => {
    const getProgress = (
      templateFocus as typeof templateFocus & {
        getHomeTemplateReadingProgress?: (state: {
          baseOffset: number
          pageOffset: number
          interactionOffset: number
          maxOffset: number
        }) => number
      }
    ).getHomeTemplateReadingProgress
    const getInteraction = (
      templateFocus as typeof templateFocus & {
        getHomeTemplateSelectionOffset?: (state: { progress: number; baseOffset: number; pageOffset: number; maxOffset: number }) => number
      }
    ).getHomeTemplateSelectionOffset

    expect(getProgress).toBeTypeOf('function')
    expect(getInteraction).toBeTypeOf('function')
    if (!getProgress || !getInteraction) return

    expect(getProgress({ baseOffset: 0, pageOffset: 240, interactionOffset: 120, maxOffset: 1200 })).toBe(0.3)
    expect(getInteraction({ progress: 0.75, baseOffset: 0, pageOffset: 240, maxOffset: 1200 })).toBe(660)
    expect(getInteraction({ progress: 0, baseOffset: 0, pageOffset: 400, maxOffset: 1200 })).toBe(-400)
    expect(getProgress({ baseOffset: 100, pageOffset: 900, interactionOffset: 400, maxOffset: 1200 })).toBe(1)
    expect(getProgress({ baseOffset: 0, pageOffset: 300, interactionOffset: 100, maxOffset: 0 })).toBe(0)
  })

  it('keeps a manually selected command view as the anchor for pointer nudges and pointer leave', () => {
    const getTarget = (
      templateFocus as typeof templateFocus & {
        getHomeTemplateInteractionTarget?: (state: {
          baseOffset: number
          pageOffset: number
          maxOffset: number
          manualProgress?: number
          hoverOffset?: number
        }) => number
      }
    ).getHomeTemplateInteractionTarget
    expect(getTarget).toBeTypeOf('function')
    if (!getTarget) return

    const state = { baseOffset: 0, pageOffset: 400, maxOffset: 1200, manualProgress: 0.75 }
    expect(getTarget({ ...state, hoverOffset: 0 })).toBe(500)
    expect(getTarget({ ...state, hoverOffset: 40 })).toBe(540)
    expect(getTarget({ ...state, hoverOffset: -40 })).toBe(460)
    expect(getTarget({ ...state, manualProgress: 1, hoverOffset: 80 })).toBe(800)
    expect(getTarget({ ...state, manualProgress: undefined, hoverOffset: 0 })).toBe(0)
  })

  it('keeps a manually selected reading position through Lenis settling and resumes on new scroll intent', () => {
    expect(
      shouldResumeHomeTemplatePageReading({
        manualProgress: 0.72,
        selectionIntent: 4,
        currentIntent: 4
      })
    ).toBe(false)
    expect(
      shouldResumeHomeTemplatePageReading({
        manualProgress: 0.72,
        selectionIntent: 4,
        currentIntent: 5
      })
    ).toBe(true)
    expect(
      shouldResumeHomeTemplatePageReading({
        manualProgress: undefined,
        selectionIntent: 4,
        currentIntent: 5
      })
    ).toBe(false)
  })

  it('recomputes stationary pointer progress from the current sticky frame geometry', () => {
    const getProgress = (
      templateFocus as typeof templateFocus & {
        getHomeTemplatePointerProgress?: (pointerY: number, frameTop: number, frameHeight: number) => number | undefined
      }
    ).getHomeTemplatePointerProgress
    expect(getProgress).toBeTypeOf('function')
    if (!getProgress) return

    expect(getProgress(150, 130, 400)).toBe(0.05)
    expect(getProgress(150, 90, 400)).toBe(0.15)
    expect(getProgress(150, 151, 400)).toBeUndefined()
    expect(getProgress(501, 90, 400)).toBeUndefined()
    expect(getProgress(100, 100, 0)).toBeUndefined()
    expect(getProgress(Number.NaN, 90, 400)).toBeUndefined()
  })

  it('rasterises every row of a tall KTR document at the same pixel density instead of letterboxing it', () => {
    expect(getKtrTemplateRasterSize({ frameRatio: 0.6, displayWidth: 400, devicePixelRatio: 2, templateHeight: 7200 })).toEqual({
      naturalWidth: 1440,
      naturalHeight: 7200,
      pixelWidth: 800,
      pixelHeight: 4000
    })
  })

  it('leaves transparent space below a short original template without stretching its layout', () => {
    expect(getKtrTemplateRasterSize({ frameRatio: 0.6, displayWidth: 400, devicePixelRatio: 1, templateHeight: 1200 })).toEqual({
      naturalWidth: 1440,
      naturalHeight: 2400,
      pixelWidth: 400,
      pixelHeight: 667
    })
  })

  it('embeds only the exact font faces used by the original document, including icon unicode subsets', () => {
    const css = `
      @font-face {font-family:'HarmonyOS Sans SC';font-weight:normal;src:url(regular.woff2)}
      @font-face {font-family:'HarmonyOS Sans SC';font-weight:bold;src:url(bold.woff2)}
      @font-face {font-family:bilifont;font-weight:100;unicode-range:U+4e;src:url(icon-a.woff2)}
      @font-face {font-family:bilifont;font-weight:100;unicode-range:U+30-39;src:url(icon-b.woff2)}
      .body{font-family:'HarmonyOS Sans SC';border-radius:40px}
    `
    const selected = selectKtrTemplateFontFaces(css, [
      { family: '"HarmonyOS Sans SC"', weight: '400', style: 'normal', unicodeRange: 'U+0-10FFFF' },
      { family: 'bilifont', weight: '100', style: 'normal', unicodeRange: 'U+4E' }
    ])

    expect(selected).toContain('regular.woff2')
    expect(selected).toContain('icon-a.woff2')
    expect(selected).not.toContain('bold.woff2')
    expect(selected).not.toContain('icon-b.woff2')
    expect(selected).toContain('.body{font-family:')
    expect(selectKtrTemplateFontFaces(css)).toBe(css)
  })
})
